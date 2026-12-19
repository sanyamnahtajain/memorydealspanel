import { randomBytes } from "node:crypto";
import { Prisma } from "@prisma/client";

import { prisma } from "@/server/db";
import { ejDate, ejNumber, fromEj } from "@/server/lib/ejson";
import { UserFacingError } from "@/lib/user-facing-error";
import { istDayStart } from "@/lib/access-board";
import {
  OFFER_MAX_SHOPS,
  offerGrantTag,
  type OfferAudience,
  type OfferSender,
  type OfferTab,
} from "@/lib/access-offer";
import { PERMISSIONS, hasPermission } from "@/lib/permissions";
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
  /** Who messages the shops; each has their own list. */
  senders: OfferSender[];
  /** Shops per sender per day. */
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
    senders: o.senders,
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
  senderIds: string[];
  dailyTarget: number;
}

/** Active staff who can see shops, so can be given a list to message. */
export async function listPossibleSenders(): Promise<OfferSender[]> {
  const admins = await prisma.admin.findMany({
    where: { isActive: true },
    orderBy: { name: "asc" },
    select: { id: true, name: true, role: { select: { permissions: true } } },
  });
  return admins
    .filter((a) => hasPermission(a.role?.permissions ?? [], PERMISSIONS.CUSTOMERS_VIEW))
    .map((a) => ({ adminId: a.id, name: a.name }));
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

  const staff = new Map((await listPossibleSenders()).map((x) => [x.adminId, x]));
  const senders = [...new Set(input.senderIds)].map((id) => staff.get(id)).filter((x) => x !== undefined);
  if (senders.length === 0) throw new OfferError("Pick at least one person to send the messages.");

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
          senders,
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
  waiting: number;
  messaged: number;
  ordered: number;
  orderValuePaise: number;
  /** Shops contacted since midnight IST (by anyone, so help counts too). */
  contactedToday: number;
}

/** Progress of each sender's own list, in `offer.senders` order. */
export type OfferProgressByList = OfferProgress[];

const PROGRESS_KEYS = ["shops", "waiting", "messaged", "ordered", "orderValuePaise", "contactedToday"] as const;

/** The whole offer = the lists added up. */
export function totalProgress(lists: OfferProgressByList): OfferProgress {
  const sum = (k: keyof OfferProgress) => lists.reduce((n, l) => n + l[k], 0);
  return Object.fromEntries(PROGRESS_KEYS.map((k) => [k, sum(k)])) as unknown as OfferProgress;
}

/**
 * One row per shop in the offer: whose list it is on, whether it was contacted
 * since the offer began, and whether it ordered while the offer ran.
 */
function offerStages(offer: OfferInfo): Prisma.InputJsonValue[] {
  const from = new Date(offer.startsAt);
  const to = new Date(offer.endedAt ?? offer.endsAt);
  return [
    { $match: { offerId: { $oid: offer.id } } },
    { $lookup: { from: "Customer", localField: "customerId", foreignField: "_id", as: "c" } },
    { $unwind: "$c" },
    { $match: { "c.status": { $nin: ["BLOCKED", "REJECTED"] } } },
    {
      $lookup: {
        from: "Order",
        localField: "customerId",
        foreignField: "customerId",
        pipeline: [
          { $match: { status: { $ne: "CANCELLED" }, placedAt: { $gte: ejDate(from), $lte: ejDate(to) } } },
          { $group: { _id: null, value: { $sum: PAYABLE_EXPR } } },
        ],
        as: "w",
      },
    },
    {
      $project: {
        _id: "$customerId",
        rank: 1,
        list: { $mod: ["$rank", Math.max(1, offer.senders.length)] },
        lastFollowUpAt: "$c.lastFollowUpAt",
        value: { $ifNull: [{ $first: "$w.value" }, 0] },
        ordered: { $gt: [{ $size: "$w" }, 0] },
        contacted: { $gte: [{ $ifNull: ["$c.lastFollowUpAt", ejDate(new Date(0))] }, ejDate(from)] },
      },
    },
  ];
}

export async function getOfferProgress(offer: OfferInfo, now: Date = new Date()): Promise<OfferProgressByList> {
  const start = new Date(offer.startsAt);
  const day = istDayStart(now);
  const today = day > start ? day : start;
  const one = (cond: Prisma.InputJsonValue) => ({ $sum: { $cond: [cond, 1, 0] } });
  const raw = (await prisma.accessOfferShop.aggregateRaw({
    pipeline: [
      ...offerStages(offer),
      {
        $group: {
          _id: "$list",
          shops: { $sum: 1 },
          waiting: one({ $and: [{ $not: ["$ordered"] }, { $not: ["$contacted"] }] }),
          messaged: one({ $and: [{ $not: ["$ordered"] }, "$contacted"] }),
          ordered: one("$ordered"),
          orderValuePaise: { $sum: "$value" },
          contactedToday: one({ $gte: [{ $ifNull: ["$lastFollowUpAt", ejDate(new Date(0))] }, ejDate(today)] }),
        },
      },
    ] as Prisma.InputJsonValue[],
  })) as unknown as Record<string, unknown>[];
  const lists = new Map(raw.map((r) => [ejNumber(r._id), r]));
  return Array.from({ length: Math.max(1, offer.senders.length) }, (_, i) => {
    const r = lists.get(i);
    return Object.fromEntries(PROGRESS_KEYS.map((k) => [k, ejNumber(r?.[k])])) as unknown as OfferProgress;
  });
}

/** How many shops one sender still has to message today. */
export function leftToday(offer: OfferInfo, p: OfferProgress): number {
  return offer.live ? Math.min(p.waiting, Math.max(0, offer.dailyTarget - p.contactedToday)) : 0;
}

/** One page of one sender's tab. "Today" is the next shops in line, up to the day's pace. */
export async function getOfferPage(
  offer: OfferInfo,
  lists: OfferProgressByList,
  q: { list: number; tab: OfferTab; page?: number; pageSize?: number },
  now: Date = new Date(),
): Promise<ShopPage> {
  const pageSize = Math.min(Math.max(q.pageSize ?? 50, 1), 200);
  const progress = lists[q.list];
  const total = q.tab === "today" ? leftToday(offer, progress) : progress[q.tab];
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(Math.max(1, Math.trunc(q.page ?? 1)), pageCount);
  const skip = (page - 1) * pageSize;
  const limit = Math.min(pageSize, total - skip);
  if (limit <= 0) return { rows: [], total, page, pageCount, pageSize };

  const want =
    q.tab === "ordered" ? { ordered: true } : { ordered: false, contacted: q.tab === "messaged" };
  const sort =
    q.tab === "messaged" ? { lastFollowUpAt: -1, rank: 1 } : q.tab === "ordered" ? { value: -1, rank: 1 } : { rank: 1 };
  const raw = (await prisma.accessOfferShop.aggregateRaw({
    pipeline: [
      ...offerStages(offer),
      { $match: { ...want, list: q.list } },
      { $sort: sort },
      { $skip: skip },
      { $limit: limit },
      { $project: { _id: 1 } },
    ] as Prisma.InputJsonValue[],
  })) as unknown as { _id: unknown }[];
  const rows = await getShopEntries(raw.map((r) => String(fromEj(r._id))), now);
  return { rows, total, page, pageCount, pageSize };
}
