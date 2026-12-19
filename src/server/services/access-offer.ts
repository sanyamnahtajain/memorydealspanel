import { Prisma } from "@prisma/client";

import { getEntryGate } from "@/server/auth/entry-gate";
import { prisma } from "@/server/db";
import { ejDate, ejNumber, fromEj } from "@/server/lib/ejson";
import { UserFacingError } from "@/lib/user-facing-error";
import { QUICK_NOTES, istDayStart } from "@/lib/access-board";
import {
  OFFER_STEPS,
  offerClosesAt,
  offerGrantTag,
  type OfferAudience,
  type OfferStep,
  type OfferTab,
  type StoreFacts,
} from "@/lib/access-offer";
import { countShops, getShopEntries, shopFilter, type ShopPage } from "./access-board";
import { getMinOrderValuePaise } from "./store-settings";
import { PAYABLE_EXPR, ensureShopSummaries, refreshShopSummaries } from "./shop-summary";

/**
 * Price offers: each day, open prices for the next few shops of an audience;
 * each gets its own days. Then track steps, orders and what shops say.
 *
 * Access stays the ordinary AccessGrant model — opening a shop only ADDS one
 * tagged grant. So the price gate, the "prices stop in N days" banner, the
 * expiry sweep and "+30 days on order" all work unchanged; nobody's access can
 * get shorter; and ending early touches only grants the offer opened that
 * nothing has extended since.
 *
 * SCALE: no list of members is built up front. "Still waiting" is a filter on
 * the shop summary (access ended before the offer started); opening a shop
 * moves its access end past that point, which takes it out of the filter.
 */

export class OfferError extends UserFacingError {}

const LIVE_KEY = "live";

export interface OfferInfo {
  id: string;
  name: string;
  audience: OfferAudience;
  /** The WhatsApp text, with blanks. */
  message: string;
  /** ISO. */
  startsAt: string;
  /** ISO — when the latest opened shops close. */
  endsAt: string;
  /** ISO — set when the team ended it by hand. */
  endedAt: string | null;
  /** Shops opened per day, and how many days each one gets. */
  dailyTarget: number;
  daysEach: number;
  /** Today's shops were already opened. */
  openedToday: boolean;
  live: boolean;
}

type OfferRow = Prisma.AccessOfferGetPayload<object>;

const dayKey = (now: Date) => istDayStart(now).toISOString();

function toInfo(o: OfferRow, now: Date): OfferInfo {
  return {
    id: o.id,
    name: o.name,
    audience: o.audience,
    message: o.message,
    startsAt: o.startsAt.toISOString(),
    endsAt: o.endsAt.toISOString(),
    endedAt: o.endedAt?.toISOString() ?? null,
    dailyTarget: o.dailyTarget,
    daysEach: o.daysEach,
    openedToday: o.lastOpenedDay === dayKey(now),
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
  shops: number;
  /** What these shops bought before, all time. */
  pastValuePaise: number;
  /** The first few names in opening order. */
  sample: string[];
}

const ORDERED: Record<OfferAudience, Prisma.InputJsonObject> = {
  PAST_BUYERS: { ordersTotal: { $gt: 0 } },
  NEVER_ORDERED: { ordersTotal: 0 },
  EVERYONE: { ordersTotal: { $gte: 0 } },
};

/** Shops whose access ended ("Win back") by `at`, by whether they ever ordered. */
function audienceFilter(audience: OfferAudience, at: Date): Prisma.InputJsonObject {
  return { ...shopFilter("winback", at), status: { $in: ["APPROVED", "EXPIRED"] }, ...ORDERED[audience] };
}

/** Opening order: biggest past business first, then whoever lost access last. */
const OPENING_ORDER = { ordersValuePaise: -1, accessEndsAt: -1, _id: 1 };

async function nextShops(match: Prisma.InputJsonObject, skip: number, limit: number): Promise<{ id: string; name: string }[]> {
  if (limit <= 0) return [];
  const raw = (await prisma.customer.aggregateRaw({
    pipeline: [
      { $match: match },
      { $sort: OPENING_ORDER },
      { $skip: skip },
      { $limit: limit },
      { $project: { businessName: 1 } },
    ],
  })) as unknown as { _id: unknown; businessName?: unknown }[];
  return raw.map((r) => ({ id: String(fromEj(r._id)), name: String(r.businessName ?? "") }));
}

export async function previewAudience(audience: OfferAudience, now: Date = new Date()): Promise<OfferAudiencePreview> {
  await ensureShopSummaries();
  const match = audienceFilter(audience, now);
  const [first, sums] = await Promise.all([
    nextShops(match, 0, 5),
    prisma.customer.aggregateRaw({
      pipeline: [{ $match: match }, { $group: { _id: null, shops: { $sum: 1 }, value: { $sum: "$ordersValuePaise" } } }],
    }) as unknown as Promise<{ shops: unknown; value: unknown }[]>,
  ]);
  return {
    shops: ejNumber(sums[0]?.shops),
    pastValuePaise: ejNumber(sums[0]?.value),
    sample: first.map((s) => s.name.trim()).filter(Boolean),
  };
}

/* ------------------------------------------------------------------ */
/* Start / open a day / end                                            */
/* ------------------------------------------------------------------ */

export interface StartOfferInput {
  name: string;
  audience: OfferAudience;
  message: string;
  dailyTarget: number;
  daysEach: number;
}

/** Start an offer and open its first day's shops. */
export async function startOffer(
  admin: { adminId: string; name: string },
  input: StartOfferInput,
  now: Date = new Date(),
): Promise<{ offer: OfferInfo; opened: number }> {
  // An offer that ran its course still holds the "live" slot: hand it back.
  const held = await prisma.accessOffer.findUnique({ where: { openKey: LIVE_KEY } });
  if (held) {
    if (held.endsAt.getTime() > now.getTime()) {
      throw new OfferError(`“${held.name}” is still running. End it before starting another.`);
    }
    await prisma.accessOffer.update({ where: { id: held.id }, data: { openKey: held.id } });
  }
  await ensureShopSummaries();
  if ((await countShops(audienceFilter(input.audience, now))) === 0) {
    throw new OfferError("No shop is in this group right now.");
  }

  let id: string;
  try {
    const created = await prisma.accessOffer.create({
      data: {
        name: input.name,
        audience: input.audience,
        message: input.message,
        startsAt: now,
        endsAt: offerClosesAt(now, input.daysEach),
        dailyTarget: input.dailyTarget,
        daysEach: input.daysEach,
        lastOpenedDay: "",
        openKey: LIVE_KEY,
        createdById: admin.adminId,
        createdByName: admin.name.trim() || "Admin",
        endedAt: null,
        createdAt: now,
      },
      select: { id: true },
    });
    id = created.id;
  } catch (error) {
    // Two people tapped at once: the unique "live" slot let one through.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new OfferError("Another offer was just started. Refresh to see it.");
    }
    throw error;
  }
  return openNextShops(id, now);
}

/**
 * Open prices for today's shops: the next `dailyTarget` in line, each for its
 * own `daysEach` days. Once per India-time day. A day nobody presses the button
 * is simply skipped, and no shop loses days for it.
 */
export async function openNextShops(id: string, now: Date = new Date()): Promise<{ offer: OfferInfo; opened: number }> {
  const offer = await prisma.accessOffer.findUnique({ where: { id } });
  if (!offer) throw new OfferError("That offer no longer exists.");
  if (!toInfo(offer, now).live) throw new OfferError("This offer has already ended.");
  const today = dayKey(now);
  const claimed = await prisma.accessOffer.updateMany({
    where: { id, lastOpenedDay: { not: today }, endedAt: null },
    data: { lastOpenedDay: today },
  });
  if (claimed.count === 0) throw new OfferError("Today's shops are already open.");

  try {
    await ensureShopSummaries();
    const match = audienceFilter(offer.audience, offer.startsAt);
    // A shop opened before should have left the filter. If its summary failed
    // to refresh it would still be here, so check the rows too.
    const ids: string[] = [];
    for (let skip = 0; ids.length < offer.dailyTarget; skip += offer.dailyTarget) {
      const next = (await nextShops(match, skip, offer.dailyTarget)).map((x) => x.id);
      if (next.length === 0) break;
      const had = await prisma.accessOfferShop.findMany({
        where: { offerId: id, customerId: { in: next } },
        select: { customerId: true },
      });
      const known = new Set(had.map((h) => h.customerId));
      ids.push(...next.filter((c) => !known.has(c)).slice(0, offer.dailyTarget - ids.length));
    }
    if (ids.length === 0) throw new OfferError("Every shop in this offer has been opened.");

    const closesAt = offerClosesAt(now, offer.daysEach);
    const [updated] = await prisma.$transaction([
      prisma.accessOffer.update({ where: { id }, data: { endsAt: closesAt } }),
      prisma.accessOfferShop.createMany({
        data: ids.map((customerId) => ({ offerId: id, customerId, openedAt: now, closesAt })),
      }),
      prisma.accessGrant.createMany({
        data: ids.map((customerId) => ({
          customerId,
          approvedAt: now,
          expiresAt: closesAt,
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
    return { offer: toInfo(updated, now), opened: ids.length };
  } catch (error) {
    // Nothing was opened: give the day back so the button works again.
    await prisma.accessOffer.update({ where: { id }, data: { lastOpenedDay: offer.lastOpenedDay } });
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
  if (!toInfo(offer, now).live) throw new OfferError("This offer has already ended.");

  const members = await prisma.accessOfferShop.findMany({
    where: { offerId: id },
    select: { customerId: true, closesAt: true },
  });
  const ids = members.map((m) => m.customerId);
  // One update per day's batch, so each shop is matched on ITS closing time.
  const batches = new Map<number, string[]>();
  for (const m of members) {
    if (m.closesAt.getTime() <= now.getTime()) continue;
    batches.set(m.closesAt.getTime(), [...(batches.get(m.closesAt.getTime()) ?? []), m.customerId]);
  }
  const [updated, ...closed] = await prisma.$transaction([
    prisma.accessOffer.update({
      where: { id },
      data: { endedAt: now, endedByName: admin.name.trim() || "Admin", openKey: id },
    }),
    ...[...batches].map(([closesAt, customers]) =>
      prisma.accessGrant.updateMany({
        where: { grantedBy: offerGrantTag(id), revokedAt: null, expiresAt: new Date(closesAt), customerId: { in: customers } },
        data: { expiresAt: now },
      }),
    ),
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
  return {
    offer: toInfo(updated as OfferRow, now),
    closed: (closed as { count: number }[]).reduce((n, c) => n + c.count, 0),
  };
}

export async function updateOfferMessage(id: string, message: string): Promise<void> {
  const done = await prisma.accessOffer.updateMany({ where: { id, endedAt: null }, data: { message } });
  if (done.count === 0) throw new OfferError("This offer has already ended.");
}

/** What messages may quote from the store settings, read live. */
export async function getStoreFacts(): Promise<StoreFacts> {
  const [minOrderPaise, gate] = await Promise.all([getMinOrderValuePaise(), getEntryGate()]);
  return { minOrderPaise, shopCode: gate.enabled && gate.code ? gate.code : null };
}

/* ------------------------------------------------------------------ */
/* Progress                                                            */
/* ------------------------------------------------------------------ */

export interface OfferProgress {
  /** Shops opened so far = today + earlier + ordered. */
  opened: number;
  today: number;
  earlier: number;
  ordered: number;
  orderValuePaise: number;
  /** Not opened yet. 0 once the offer ended. */
  waiting: number;
}

/**
 * One row per opened shop: the steps done since it was opened, and whether it
 * ordered before its own closing time.
 */
function openedStages(offer: OfferInfo): Prisma.InputJsonValue[] {
  return [
    { $match: { offerId: { $oid: offer.id } } },
    { $lookup: { from: "Customer", localField: "customerId", foreignField: "_id", pipeline: [{ $project: { status: 1 } }], as: "c" } },
    { $match: { "c.0": { $exists: true }, "c.status": { $nin: ["BLOCKED", "REJECTED"] } } },
    {
      $lookup: {
        from: "Order",
        localField: "customerId",
        foreignField: "customerId",
        let: { from: "$openedAt", to: "$closesAt" },
        pipeline: [
          {
            $match: {
              status: { $ne: "CANCELLED" },
              $expr: { $and: [{ $gte: ["$placedAt", "$$from"] }, { $lte: ["$placedAt", "$$to"] }] },
            },
          },
          { $group: { _id: null, value: { $sum: PAYABLE_EXPR } } },
        ],
        as: "w",
      },
    },
    {
      $project: {
        _id: "$customerId",
        openedAt: 1,
        closesAt: 1,
        value: { $ifNull: [{ $first: "$w.value" }, 0] },
        ordered: { $gt: [{ $size: "$w" }, 0] },
      },
    },
  ];
}

export async function getOfferProgress(offer: OfferInfo, now: Date = new Date()): Promise<OfferProgress> {
  await ensureShopSummaries();
  const open = { $not: ["$ordered"] };
  const today = { $gte: ["$openedAt", ejDate(istDayStart(now))] };
  const one = (...all: Prisma.InputJsonValue[]) => ({ $sum: { $cond: [{ $and: all }, 1, 0] } });
  const [raw, waiting] = await Promise.all([
    prisma.accessOfferShop.aggregateRaw({
      pipeline: [
        ...openedStages(offer),
        {
          $group: {
            _id: null,
            opened: { $sum: 1 },
            today: one(open, today),
            earlier: one(open, { $not: [today] }),
            ordered: one("$ordered"),
            orderValuePaise: { $sum: "$value" },
          },
        },
      ] as Prisma.InputJsonValue[],
    }) as unknown as Promise<Record<string, unknown>[]>,
    offer.live ? countShops(audienceFilter(offer.audience, new Date(offer.startsAt))) : 0,
  ]);
  const n = (k: string) => ejNumber(raw[0]?.[k]);
  return {
    opened: n("opened"),
    today: n("today"),
    earlier: n("earlier"),
    ordered: n("ordered"),
    orderValuePaise: n("orderValuePaise"),
    waiting,
  };
}

export interface OfferPage extends ShopPage {
  /** Steps done per opened shop; null on "Not opened" (nothing to do yet). */
  steps: Record<string, OfferStep[]> | null;
}

/** One page of a shop tab. "Today" is the shops opened today, all day long. */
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
  const pager = { total, page, pageCount, pageSize };
  if (total === 0) return { rows: [], steps: {}, ...pager };

  if (q.tab === "waiting") {
    const next = await nextShops(audienceFilter(offer.audience, new Date(offer.startsAt)), skip, pageSize);
    return { rows: await getShopEntries(next.map((x) => x.id), now), steps: null, ...pager };
  }

  const day = ejDate(istDayStart(now));
  // Rows are written in opening order, so `row` keeps the biggest buyers first.
  const view: Record<typeof q.tab, { match: Prisma.InputJsonObject; sort: Prisma.InputJsonObject }> = {
    today: { match: { ordered: false, openedAt: { $gte: day } }, sort: { row: 1 } },
    // Soonest to close first: those are the last reminders to send.
    earlier: { match: { ordered: false, openedAt: { $lt: day } }, sort: { closesAt: 1, row: 1 } },
    ordered: { match: { ordered: true }, sort: { value: -1, row: 1 } },
  };
  const stages = openedStages(offer);
  const raw = (await prisma.accessOfferShop.aggregateRaw({
    pipeline: [
      stages[0],
      { $set: { row: "$_id" } },
      ...stages.slice(1, -1),
      { $project: { ...(stages.at(-1) as { $project: Prisma.InputJsonObject }).$project, row: 1 } },
      { $match: view[q.tab].match },
      { $sort: view[q.tab].sort },
      { $skip: skip },
      { $limit: pageSize },
      {
        $lookup: {
          from: "CustomerFollowUp",
          localField: "_id",
          foreignField: "customerId",
          let: { from: "$openedAt" },
          pipeline: [
            { $match: { channel: { $in: [...OFFER_STEPS] }, $expr: { $gte: ["$createdAt", "$$from"] } } },
            { $group: { _id: "$channel" } },
          ],
          as: "f",
        },
      },
      { $project: { steps: "$f._id" } },
    ] as Prisma.InputJsonValue[],
  })) as unknown as { _id: unknown; steps: OfferStep[] }[];
  const ids = raw.map((r) => String(fromEj(r._id)));
  return {
    rows: await getShopEntries(ids, now),
    steps: Object.fromEntries(raw.map((r, i) => [ids[i], r.steps])),
    ...pager,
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
