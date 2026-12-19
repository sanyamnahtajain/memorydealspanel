import { randomBytes } from "node:crypto";
import { Prisma } from "@prisma/client";

import { prisma } from "@/server/db";
import { ejDate, ejNumber, fromEj } from "@/server/lib/ejson";
import { UserFacingError } from "@/lib/user-facing-error";
import { QUICK_NOTES, istDayStart } from "@/lib/access-board";
import {
  OFFER_MAX_SHOPS,
  OFFER_STEPS,
  offerGrantTag,
  type OfferAudience,
  type OfferStep,
  type OfferTab,
} from "@/lib/access-offer";
import { countShops, getShopEntries, shopFilter, type ShopPage } from "./access-board";
import { cartSummaries } from "./cart-summary";
import { PAYABLE_EXPR, ensureShopSummaries, refreshShopSummaries } from "./shop-summary";

/**
 * Price offers: open prices for every shop in an audience until a set day,
 * then track who was messaged and who ordered.
 *
 * Access stays the ordinary AccessGrant model — an offer only ADDS one tagged
 * grant per shop. So the price gate, the "prices stop in N days" banner, the
 * expiry sweep and "+30 days on order" all work unchanged; nobody's access can
 * get shorter; and ending early touches only grants the offer opened that
 * nothing has extended since.
 */

export class OfferError extends UserFacingError {}

const LIVE_KEY = "live";

export interface OfferInfo {
  id: string;
  name: string;
  audience: OfferAudience;
  /** ISO. */
  startsAt: string;
  /** ISO — the planned end (last moment of an IST day). */
  endsAt: string;
  /** ISO — set when the team ended it before `endsAt`. */
  endedAt: string | null;
  /** New shops the team takes up per day. */
  dailyTarget: number;
  shopCount: number;
  live: boolean;
}

type OfferRow = Prisma.AccessOfferGetPayload<object>;

function toInfo(o: OfferRow, now: Date): OfferInfo {
  return {
    id: o.id,
    name: o.name,
    audience: o.audience,
    startsAt: o.startsAt.toISOString(),
    endsAt: o.endsAt.toISOString(),
    endedAt: o.endedAt?.toISOString() ?? null,
    dailyTarget: o.dailyTarget,
    shopCount: o.shopCount,
    live: !o.endedAt && o.endsAt.getTime() > now.getTime(),
  };
}

export async function getLiveOffer(now: Date = new Date()): Promise<OfferInfo | null> {
  const o = await prisma.accessOffer.findUnique({ where: { openKey: LIVE_KEY } });
  return o && o.endsAt.getTime() > now.getTime() ? toInfo(o, now) : null;
}

export async function getOffer(id: string, now: Date = new Date()): Promise<OfferInfo | null> {
  if (!/^[0-9a-f]{24}$/i.test(id)) return null;
  const o = await prisma.accessOffer.findUnique({ where: { id } });
  return o ? toInfo(o, now) : null;
}

export async function listOffers(now: Date = new Date(), take = 12): Promise<OfferInfo[]> {
  const rows = await prisma.accessOffer.findMany({ orderBy: { createdAt: "desc" }, take });
  return rows.map((o) => toInfo(o, now));
}

/* ------------------------------------------------------------------ */
/* Audience                                                            */
/* ------------------------------------------------------------------ */

export interface OfferAudiencePreview {
  /** Shops the offer would open (never more than OFFER_MAX_SHOPS). */
  shops: number;
  /** Everyone in the group, including any beyond the limit. */
  groupSize: number;
  /** What these shops bought before, all time. */
  pastValuePaise: number;
  carts: number;
  cartValuePaise: number;
  /** The first few names in message order. */
  sample: string[];
}

const ORDERED: Record<OfferAudience, Prisma.InputJsonObject> = {
  PAST_BUYERS: { ordersTotal: { $gt: 0 } },
  NEVER_ORDERED: { ordersTotal: 0 },
  EVERYONE: { ordersTotal: { $gte: 0 } },
};

/** Shops whose access ended ("Win back"), by whether they ever ordered. */
function audienceFilter(audience: OfferAudience, now: Date): Prisma.InputJsonObject {
  return {
    ...shopFilter("winback", now),
    status: { $in: ["APPROVED", "EXPIRED"] },
    ...ORDERED[audience],
  };
}

/** Shops in an audience, in message order: biggest past business first, then
 *  (never ordered) whoever lost access most recently. */
async function audienceShops(audience: OfferAudience, now: Date): Promise<{ id: string; name: string; value: number }[]> {
  await ensureShopSummaries();
  const raw = (await prisma.customer.aggregateRaw({
    pipeline: [
      { $match: audienceFilter(audience, now) },
      { $sort: { ordersValuePaise: -1, accessEndsAt: -1, _id: 1 } },
      { $limit: OFFER_MAX_SHOPS },
      { $project: { businessName: 1, ordersValuePaise: 1 } },
    ],
  })) as unknown as { _id: unknown; businessName?: unknown; ordersValuePaise?: unknown }[];
  return raw.map((r) => ({ id: String(fromEj(r._id)), name: String(r.businessName ?? ""), value: ejNumber(r.ordersValuePaise) }));
}

export async function previewAudience(audience: OfferAudience, now: Date = new Date()): Promise<OfferAudiencePreview> {
  const shops = await audienceShops(audience, now);
  const [carts, groupSize] = await Promise.all([
    cartSummaries(shops.map((s) => s.id)),
    shops.length < OFFER_MAX_SHOPS ? shops.length : countShops(audienceFilter(audience, now)),
  ]);
  return {
    shops: shops.length,
    groupSize,
    pastValuePaise: shops.reduce((n, s) => n + s.value, 0),
    carts: carts.size,
    cartValuePaise: [...carts.values()].reduce((n, c) => n + c.valuePaise, 0),
    sample: shops.slice(0, 5).map((s) => s.name.trim()).filter(Boolean),
  };
}

/* ------------------------------------------------------------------ */
/* Open / end                                                          */
/* ------------------------------------------------------------------ */

export interface OpenOfferInput {
  name: string;
  audience: OfferAudience;
  endsAt: Date;
  dailyTarget: number;
}

/**
 * Open prices for the audience — all its shops or none (one transaction).
 * The audience is worked out here, at this moment, never taken from the page.
 */
export async function openOffer(
  admin: { adminId: string; name: string },
  input: OpenOfferInput,
  now: Date = new Date(),
): Promise<OfferInfo> {
  if (input.endsAt.getTime() <= now.getTime()) throw new OfferError("Pick an end date in the future.");

  // An offer that ran its course still holds the "live" slot: hand it back.
  const held = await prisma.accessOffer.findUnique({ where: { openKey: LIVE_KEY } });
  if (held) {
    if (held.endsAt.getTime() > now.getTime()) {
      throw new OfferError(`“${held.name}” is still running. End it before starting another.`);
    }
    await prisma.accessOffer.update({ where: { id: held.id }, data: { openKey: held.id } });
  }

  const shops = await audienceShops(input.audience, now);
  if (shops.length === 0) throw new OfferError("No shop is in this group right now.");

  const id = randomBytes(12).toString("hex");
  const ids = shops.map((s) => s.id);
  try {
    const [offer] = await prisma.$transaction([
      prisma.accessOffer.create({
        data: {
          id,
          name: input.name,
          audience: input.audience,
          startsAt: now,
          endsAt: input.endsAt,
          dailyTarget: input.dailyTarget,
          shopCount: ids.length,
          openKey: LIVE_KEY,
          createdById: admin.adminId,
          createdByName: admin.name.trim() || "Admin",
          endedAt: null,
          createdAt: now,
        },
      }),
      prisma.accessOfferShop.createMany({ data: ids.map((customerId, rank) => ({ offerId: id, customerId, rank })) }),
      prisma.accessGrant.createMany({
        data: ids.map((customerId) => ({
          customerId,
          approvedAt: now,
          expiresAt: input.endsAt,
          // Explicit null: the price gate matches `revokedAt: null`, and Mongo
          // does not match a field that is missing.
          revokedAt: null,
          grantedBy: offerGrantTag(id),
        })),
      }),
      // Only lapsed shops are flipped — one blocked a second ago stays blocked.
      prisma.customer.updateMany({ where: { id: { in: ids }, status: "EXPIRED" }, data: { status: "APPROVED" } }),
    ]);
    await refreshShopSummaries(ids);
    return toInfo(offer, now);
  } catch (error) {
    // Two people tapped at once: the unique "live" slot let one through.
    if (error instanceof Prisma.PrismaClientKnownRequestError && (error.code === "P2002" || error.code === "P2034")) {
      throw new OfferError("Another offer was just started. Refresh to see it.");
    }
    throw error;
  }
}

/**
 * End a running offer now. Closes prices only where they are open BECAUSE of
 * this offer: a shop that ordered (+30 days) or that the team extended has a
 * different end date by now, and keeps its access.
 */
export async function endOffer(
  admin: { name: string },
  id: string,
  now: Date = new Date(),
): Promise<{ offer: OfferInfo; closed: number }> {
  const offer = await prisma.accessOffer.findUnique({ where: { id } });
  if (!offer) throw new OfferError("That offer no longer exists.");
  if (offer.endedAt || offer.endsAt.getTime() <= now.getTime()) throw new OfferError("This offer has already ended.");

  const mine: Prisma.AccessGrantWhereInput = {
    grantedBy: offerGrantTag(id),
    revokedAt: null,
    expiresAt: offer.endsAt,
  };
  const members = await prisma.accessOfferShop.findMany({ where: { offerId: id }, select: { customerId: true } });
  const ids = members.map((m) => m.customerId);
  const [updated, closed] = await prisma.$transaction([
    prisma.accessOffer.update({
      where: { id },
      data: { endedAt: now, endedByName: admin.name.trim() || "Admin", openKey: id },
    }),
    prisma.accessGrant.updateMany({ where: { ...mine, customerId: { in: ids } }, data: { expiresAt: now } }),
  ]);

  // Keep status in step with the grants (the nightly sweep would also do it).
  const live = await prisma.accessGrant.findMany({
    where: { customerId: { in: ids }, revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
    select: { customerId: true },
  });
  const open = new Set(live.map((g) => g.customerId));
  await prisma.customer.updateMany({
    where: { id: { in: ids.filter((c) => !open.has(c)) }, status: "APPROVED" },
    data: { status: "EXPIRED" },
  });
  await refreshShopSummaries(ids);
  return { offer: toInfo(updated, now), closed: closed.count };
}

/* ------------------------------------------------------------------ */
/* Progress                                                            */
/* ------------------------------------------------------------------ */

export interface OfferProgress {
  shops: number;
  /** Not contacted and not ordered yet. */
  waiting: number;
  /** Today's batch still without an order: taken up today, plus the next in line. */
  today: number;
  /** Taken up on an earlier day, still without an order. */
  contacted: number;
  ordered: number;
  orderValuePaise: number;
  /** Shops first contacted today / ever, and how many of the latter ordered. */
  startedToday: number;
  reached: number;
  reachedOrdered: number;
}

/**
 * One row per shop in the offer: when the team first contacted it since the
 * offer began, which steps are done, and whether it ordered while it ran.
 */
function offerStages(offer: OfferInfo): Prisma.InputJsonValue[] {
  const from = ejDate(new Date(offer.startsAt));
  const to = ejDate(new Date(offer.endedAt ?? offer.endsAt));
  return [
    { $match: { offerId: { $oid: offer.id } } },
    { $lookup: { from: "Customer", localField: "customerId", foreignField: "_id", pipeline: [{ $project: { status: 1 } }], as: "c" } },
    { $match: { "c.0": { $exists: true }, "c.status": { $nin: ["BLOCKED", "REJECTED"] } } },
    {
      $lookup: {
        from: "Order",
        localField: "customerId",
        foreignField: "customerId",
        pipeline: [
          { $match: { status: { $ne: "CANCELLED" }, placedAt: { $gte: from, $lte: to } } },
          { $group: { _id: null, value: { $sum: PAYABLE_EXPR } } },
        ],
        as: "w",
      },
    },
    {
      $lookup: {
        from: "CustomerFollowUp",
        localField: "customerId",
        foreignField: "customerId",
        pipeline: [
          { $match: { createdAt: { $gte: from, $lte: to }, channel: { $in: [...OFFER_STEPS] } } },
          { $group: { _id: null, first: { $min: "$createdAt" }, steps: { $addToSet: "$channel" } } },
        ],
        as: "f",
      },
    },
    {
      $project: {
        _id: "$customerId",
        rank: 1,
        value: { $ifNull: [{ $first: "$w.value" }, 0] },
        ordered: { $gt: [{ $size: "$w" }, 0] },
        first: { $ifNull: [{ $first: "$f.first" }, null] },
        steps: { $ifNull: [{ $first: "$f.steps" }, []] },
      },
    },
  ];
}

export async function getOfferProgress(offer: OfferInfo, now: Date = new Date()): Promise<OfferProgress> {
  const one = (...all: Prisma.InputJsonValue[]) => ({ $sum: { $cond: [{ $and: all }, 1, 0] } });
  const day = ejDate(istDayStart(now));
  const reached = { $ne: ["$first", null] };
  // `first` is null for an untouched shop, and null sorts before every date.
  const today = { $gte: ["$first", day] };
  const open = { $not: ["$ordered"] };
  const raw = (await prisma.accessOfferShop.aggregateRaw({
    pipeline: [
      ...offerStages(offer),
      {
        $group: {
          _id: null,
          shops: { $sum: 1 },
          waiting: one(open, { $not: [reached] }),
          startedOpen: one(open, today),
          contacted: one(open, reached, { $not: [today] }),
          ordered: one("$ordered"),
          orderValuePaise: { $sum: "$value" },
          startedToday: one(today),
          reached: one(reached),
          reachedOrdered: one(reached, "$ordered"),
        },
      },
    ] as Prisma.InputJsonValue[],
  })) as unknown as Record<string, unknown>[];
  const n = (k: string) => ejNumber(raw[0]?.[k]);
  const waiting = n("waiting");
  const startedToday = n("startedToday");
  // A finished offer has no "next in line".
  const next = offer.live ? Math.min(waiting, Math.max(0, offer.dailyTarget - startedToday)) : 0;
  return {
    shops: n("shops"),
    waiting,
    today: n("startedOpen") + next,
    contacted: n("contacted"),
    ordered: n("ordered"),
    orderValuePaise: n("orderValuePaise"),
    startedToday,
    reached: n("reached"),
    reachedOrdered: n("reachedOrdered"),
  };
}

export interface OfferPage extends ShopPage {
  /** Steps already done for each shop on this page. */
  steps: Record<string, OfferStep[]>;
}

/**
 * One page of a shop tab. "Today" stays the same 25 all day (a shop does not
 * vanish after its message, because the call and the group message are still to
 * come) and starts fresh the next day.
 */
export async function getOfferPage(
  offer: OfferInfo,
  progress: OfferProgress,
  q: { tab: Exclude<OfferTab, "feedback">; page?: number; pageSize?: number },
  now: Date = new Date(),
): Promise<OfferPage> {
  const pageSize = Math.min(Math.max(q.pageSize ?? 50, 1), 200);
  const total = progress[q.tab];
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(Math.max(1, Math.trunc(q.page ?? 1)), pageCount);
  const skip = (page - 1) * pageSize;
  const limit = Math.min(pageSize, total - skip);
  if (limit <= 0) return { rows: [], steps: {}, total, page, pageCount, pageSize };

  const day = ejDate(istDayStart(now));
  const match: Record<typeof q.tab, Prisma.InputJsonObject> = {
    today: { ordered: false, $or: [{ first: { $gte: day } }, { first: null }] },
    waiting: { ordered: false, first: null },
    contacted: { ordered: false, first: { $lt: day } },
    ordered: { ordered: true },
  };
  const raw = (await prisma.accessOfferShop.aggregateRaw({
    pipeline: [
      ...offerStages(offer),
      { $match: match[q.tab] },
      // "Today": the ones already taken up, then the next in line to fill the day.
      ...(q.tab === "today" ? [{ $set: { next: { $eq: ["$first", null] } } }] : []),
      { $sort: q.tab === "today" ? { next: 1, rank: 1 } : q.tab === "ordered" ? { value: -1, rank: 1 } : { rank: 1 } },
      ...(q.tab === "today" ? [{ $limit: total }, { $sort: { rank: 1 } }] : []),
      { $skip: skip },
      { $limit: limit },
      { $project: { steps: 1 } },
    ] as Prisma.InputJsonValue[],
  })) as unknown as { _id: unknown; steps: OfferStep[] }[];
  const ids = raw.map((r) => String(fromEj(r._id)));
  return {
    rows: await getShopEntries(ids, now),
    steps: Object.fromEntries(raw.map((r, i) => [ids[i], r.steps])),
    total,
    page,
    pageCount,
    pageSize,
  };
}

/* ------------------------------------------------------------------ */
/* What shops say                                                      */
/* ------------------------------------------------------------------ */

export interface OfferFeedback {
  /** How many shops said each usual thing, most common first. */
  topics: { label: string; shops: number }[];
  /** Latest notes, newest first. */
  notes: { id: string; shop: string; note: string; by: string; at: string }[];
  total: number;
}

/** Everything noted from calls during the offer, so questions and problems are
 *  read in one place instead of shop by shop. */
export async function getOfferFeedback(offer: OfferInfo, take = 50): Promise<OfferFeedback> {
  const members = await prisma.accessOfferShop.findMany({ where: { offerId: offer.id }, select: { customerId: true } });
  const rows = await prisma.customerFollowUp.findMany({
    where: {
      customerId: { in: members.map((m) => m.customerId) },
      createdAt: { gte: new Date(offer.startsAt), lte: new Date(offer.endedAt ?? offer.endsAt) },
      note: { not: null },
    },
    orderBy: { createdAt: "desc" },
    take: 2000,
    select: { id: true, customerId: true, note: true, adminName: true, createdAt: true, customer: { select: { businessName: true } } },
  });
  const topics = QUICK_NOTES.map((label) => ({
    label,
    shops: new Set(rows.filter((r) => r.note!.includes(label)).map((r) => r.customerId)).size,
  }));
  return {
    topics: topics.filter((t) => t.shops > 0).sort((a, b) => b.shops - a.shops),
    notes: rows.slice(0, take).map((r) => ({
      id: r.id,
      shop: r.customer.businessName,
      note: r.note!,
      by: r.adminName,
      at: r.createdAt.toISOString(),
    })),
    total: rows.length,
  };
}
