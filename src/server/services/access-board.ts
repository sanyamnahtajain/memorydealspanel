import type { Prisma } from "@prisma/client";

import { prisma } from "@/server/db";
import {
  ACCESS_PAGE_SIZE,
  CONTACTED_WITHIN_DAYS,
  WEEK_DAYS,
  WHATSAPP_REPEAT_MINUTES,
  istDayStart,
  viewWindow,
  type AccessBoardEntry,
  type AccessView,
  type ContactFilter,
  type FollowUpSummary,
} from "@/lib/access-board";
import { normaliseWhatsAppNumber } from "@/lib/whatsapp-link";

/**
 * Shop access board — data for Admin → Shop access.
 *
 * SCALE: every list is ONE MongoDB aggregation that starts from AccessGrant,
 * folds each shop's grants into a single "access end", and only then joins
 * customers, orders and paginates — Node never loads the whole grant or order
 * history. Per-page extras (follow-ups, renewal requests) are batched queries
 * over the ≤ page-size ids on screen.
 *
 * A shop's ACCESS END is the latest expiry among its NON-revoked grants
 * (never-expiring = far future). Grants only get `revokedAt` when the team
 * removes access or blocks a shop (the expiry sweep leaves them alone), so a
 * shop with no non-revoked grant left was removed on purpose and is never
 * listed; blocked and rejected shops never are either.
 */

const FAR_FUTURE = new Date("9999-12-31T00:00:00.000Z");
const DAY_MS = 86_400_000;

/* ------------------------------------------------------------------ */
/* Extended-JSON helpers (aggregateRaw speaks EJSON both ways)         */
/* ------------------------------------------------------------------ */

const ejDate = (d: Date) => ({ $date: d.toISOString() });

function fromEj(value: unknown): unknown {
  if (value && typeof value === "object") {
    const v = value as Record<string, unknown>;
    if ("$date" in v) {
      const d = v.$date;
      if (typeof d === "string") return new Date(d);
      if (d && typeof d === "object" && "$numberLong" in (d as object)) {
        return new Date(Number((d as { $numberLong: string }).$numberLong));
      }
    }
    if ("$oid" in v) return v.$oid;
    if ("$numberLong" in v) return Number(v.$numberLong);
    if ("$numberInt" in v) return Number(v.$numberInt);
    if ("$numberDouble" in v) return Number(v.$numberDouble);
  }
  return value;
}

/** Escape user text for a Mongo regex. */
function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/* ------------------------------------------------------------------ */
/* Query                                                               */
/* ------------------------------------------------------------------ */

export interface AccessBoardQuery {
  view: AccessView;
  contact?: ContactFilter;
  /** Free text: shop, contact name, city or phone digits. */
  search?: string;
  page?: number;
  pageSize?: number;
}

export interface AccessBoardPage {
  rows: AccessBoardEntry[];
  total: number;
  page: number;
  pageCount: number;
  pageSize: number;
}

/** Stages shared by the list and the counts: one row per listable shop. */
function baseStages(): Prisma.InputJsonValue[] {
  return [
    {
      $group: {
        _id: "$customerId",
        accessEnd: {
          $max: {
            $cond: [
              { $eq: [{ $ifNull: ["$revokedAt", null] }, null] },
              { $ifNull: ["$expiresAt", ejDate(FAR_FUTURE)] },
              null,
            ],
          },
        },
      },
    },
    // No non-revoked grant left → access was removed on purpose.
    { $match: { accessEnd: { $ne: null } } },
    { $lookup: { from: "Customer", localField: "_id", foreignField: "_id", as: "c" } },
    { $unwind: "$c" },
    { $match: { "c.status": { $nin: ["BLOCKED", "REJECTED"] } } },
  ];
}

/** `$match` on the access end for a view's expiry window. */
function windowMatch(view: Exclude<AccessView, "due">, now: Date): Prisma.InputJsonObject {
  const w = viewWindow(view, now);
  const cond: Record<string, Prisma.InputJsonValue> = {};
  if (w.from) cond.$gt = ejDate(w.from);
  if (w.to) cond.$lte = ejDate(w.to);
  if (!w.includeNever && !w.to) cond.$lt = ejDate(FAR_FUTURE);
  return { accessEnd: cond };
}

/** `$match` stages for a view (window, follow-ups due, contact, search). */
function viewMatches(q: AccessBoardQuery, now: Date): Prisma.InputJsonValue[] {
  const stages: Prisma.InputJsonValue[] = [];
  if (q.view === "due") {
    stages.push(
      { $match: { "c.nextFollowUpAt": { $lt: ejDate(istDayStart(now, 1)) } } },
      // A shop that placed an order after the team's last contact needs no
      // call-back — the order answered it. (Small set: only due shops.)
      {
        $lookup: {
          from: "Order",
          let: { cid: "$_id", since: "$c.lastFollowUpAt" },
          pipeline: [
            {
              $match: {
                $expr: {
                  $and: [
                    { $eq: ["$customerId", "$$cid"] },
                    { $ne: ["$status", "CANCELLED"] },
                    { $gt: ["$placedAt", { $ifNull: ["$$since", ejDate(new Date(0))] }] },
                  ],
                },
              },
            },
            { $limit: 1 },
            { $project: { _id: 1 } },
          ],
          as: "orderedSince",
        },
      },
      { $match: { "orderedSince.0": { $exists: false } } },
    );
  } else {
    stages.push({ $match: windowMatch(q.view, now) });
  }
  if (q.contact === "not-contacted") {
    const since = new Date(now.getTime() - CONTACTED_WITHIN_DAYS * DAY_MS);
    stages.push({
      $match: { $or: [{ "c.lastFollowUpAt": null }, { "c.lastFollowUpAt": { $lt: ejDate(since) } }] },
    });
  }
  const text = q.search?.trim().slice(0, 80);
  if (text) {
    const re = { $regex: escapeRegex(text), $options: "i" };
    const or: Prisma.InputJsonObject[] = [{ "c.businessName": re }, { "c.contactName": re }, { "c.city": re }];
    const digits = text.replace(/\D/g, "");
    if (digits.length >= 4) or.push({ "c.phone": { $regex: escapeRegex(digits) } });
    stages.push({ $match: { $or: or } });
  }
  return stages;
}

/** Order stats per shop (non-cancelled; payable = goods + delivery). */
function orderStatsLookup(now: Date): Prisma.InputJsonValue {
  const since30 = new Date(now.getTime() - 30 * DAY_MS);
  return {
    $lookup: {
      from: "Order",
      localField: "_id",
      foreignField: "customerId",
      pipeline: [
        { $match: { status: { $ne: "CANCELLED" } } },
        {
          $group: {
            _id: null,
            n: { $sum: 1 },
            value: {
              $sum: {
                $add: [
                  { $ifNull: ["$grandTotalPaise", "$subtotalPaise"] },
                  { $cond: [{ $gt: [{ $ifNull: ["$deliveryChargePaise", 0] }, 0] }, "$deliveryChargePaise", 0] },
                ],
              },
            },
            last: { $max: "$placedAt" },
            recent: { $sum: { $cond: [{ $gte: ["$placedAt", ejDate(since30)] }, 1, 0] } },
          },
        },
      ],
      as: "o",
    },
  };
}

function sortFor(view: AccessView): Record<string, 1 | -1> {
  switch (view) {
    case "winback":
      return { "o.value": -1, "c.businessName": 1 };
    case "lapsed":
      return { accessEnd: -1, "c.businessName": 1 };
    case "due":
      return { "c.nextFollowUpAt": 1, "c.businessName": 1 };
    default:
      return { accessEnd: 1, "c.businessName": 1 };
  }
}

interface RawRow {
  _id: unknown;
  accessEnd: unknown;
  c: Record<string, unknown>;
  o: { n: unknown; value: unknown; last: unknown; recent: unknown }[];
}

/** One page of a view, plus the total for the pager. */
export async function getAccessBoardPage(q: AccessBoardQuery, now: Date = new Date()): Promise<AccessBoardPage> {
  const pageSize = Math.min(Math.max(q.pageSize ?? ACCESS_PAGE_SIZE, 1), 1000);
  const page = Math.max(1, Math.trunc(q.page ?? 1));
  const winback = q.view === "winback";

  // Win-back needs order stats to filter (bought before) and sort (by value)
  // BEFORE paginating; every other view joins orders for the page only.
  const pre: Prisma.InputJsonValue[] = winback
    ? [orderStatsLookup(now), { $match: { "o.0": { $exists: true } } }]
    : [];
  const pageStages: Prisma.InputJsonValue[] = [
    { $sort: sortFor(q.view) },
    { $skip: (page - 1) * pageSize },
    { $limit: pageSize },
    ...(winback ? [] : [orderStatsLookup(now)]),
  ];

  const raw = (await prisma.accessGrant.aggregateRaw({
    pipeline: [
      ...baseStages(),
      ...viewMatches(q, now),
      ...pre,
      { $facet: { rows: pageStages, total: [{ $count: "n" }] } },
    ] as Prisma.InputJsonValue[],
  })) as unknown as { rows: RawRow[]; total: { n: unknown }[] }[];

  const facet = raw[0] ?? { rows: [], total: [] };
  const total = Number(fromEj(facet.total[0]?.n) ?? 0);
  const rows = await decorate(facet.rows);
  return { rows, total, page, pageSize, pageCount: Math.max(1, Math.ceil(total / pageSize)) };
}

/** Tab counts: one aggregation, one `$facet` branch per view. */
export async function getAccessBoardCounts(now: Date = new Date()): Promise<Record<AccessView, number> & { neverExpires: number }> {
  const count = (view: AccessView): Prisma.InputJsonValue[] => [
    ...viewMatches({ view }, now),
    ...(view === "winback"
      ? [
          {
            $lookup: {
              from: "Order",
              localField: "_id",
              foreignField: "customerId",
              pipeline: [{ $match: { status: { $ne: "CANCELLED" } } }, { $limit: 1 }, { $project: { _id: 1 } }],
              as: "o",
            },
          },
          { $match: { "o.0": { $exists: true } } },
        ]
      : []),
    { $count: "n" },
  ];
  const raw = (await prisma.accessGrant.aggregateRaw({
    pipeline: [
      ...baseStages(),
      {
        $facet: {
          today: count("today"),
          tomorrow: count("tomorrow"),
          week: count("week"),
          due: count("due"),
          winback: count("winback"),
          lapsed: count("lapsed"),
          active: count("active"),
          neverExpires: [{ $match: { accessEnd: { $gte: ejDate(FAR_FUTURE) } } }, { $count: "n" }],
        },
      },
    ] as Prisma.InputJsonValue[],
  })) as unknown as Record<string, { n: unknown }[]>[];
  const f = raw[0] ?? {};
  const n = (k: string) => Number(fromEj(f[k]?.[0]?.n) ?? 0);
  return {
    today: n("today"),
    tomorrow: n("tomorrow"),
    week: n("week"),
    due: n("due"),
    winback: n("winback"),
    lapsed: n("lapsed"),
    active: n("active"),
    neverExpires: n("neverExpires"),
  };
}

interface RawFollowUpGroup {
  _id: unknown;
  n: unknown;
  last: { channel: unknown; outcome: unknown; adminName: unknown; note: unknown; nextAt: unknown; createdAt: unknown };
}

/**
 * Latest follow-up and follow-up count for each given shop — ONE aggregation
 * over the (customerId, createdAt) index. Exact however long any shop's
 * history grows (a "take N newest overall" shortcut would miss quiet shops
 * that sit next to a chatty one).
 */
export async function latestFollowUps(
  customerIds: readonly string[],
): Promise<Map<string, { latest: FollowUpSummary; count: number }>> {
  const out = new Map<string, { latest: FollowUpSummary; count: number }>();
  // Only well-formed ObjectIds reach the raw query: a malformed id must never
  // throw here, because Requests and Customers load this for every row.
  const ids = [...new Set(customerIds)].filter((id) => /^[0-9a-f]{24}$/i.test(id));
  if (ids.length === 0) return out;
  const raw = (await prisma.customerFollowUp.aggregateRaw({
    pipeline: [
      { $match: { customerId: { $in: ids.map((id) => ({ $oid: id })) } } },
      { $sort: { customerId: 1, createdAt: -1 } },
      {
        $group: {
          _id: "$customerId",
          n: { $sum: 1 },
          last: {
            $first: {
              channel: "$channel",
              outcome: "$outcome",
              adminName: "$adminName",
              note: "$note",
              nextAt: "$nextAt",
              createdAt: "$createdAt",
            },
          },
        },
      },
    ],
  })) as unknown as RawFollowUpGroup[];
  for (const g of raw) {
    const at = fromEj(g.last.createdAt) as Date;
    const next = fromEj(g.last.nextAt) as Date | null | undefined;
    out.set(String(fromEj(g._id)), {
      count: Number(fromEj(g.n)),
      latest: {
        channel: g.last.channel as FollowUpSummary["channel"],
        outcome: g.last.outcome as FollowUpSummary["outcome"],
        adminName: String(g.last.adminName ?? ""),
        note: typeof g.last.note === "string" ? g.last.note : null,
        at: at.toISOString(),
        nextAt: next instanceof Date ? next.toISOString() : null,
      },
    });
  }
  return out;
}

export interface EndingSoonShop {
  customerId: string;
  businessName: string;
  contactName: string;
  city: string | null;
  /** ISO — when this shop's access ends (latest live grant). */
  expiresAt: string;
}

/**
 * Dashboard summary, counted the same way as Shop access (per SHOP, after
 * renewals, never blocked/removed shops): shops whose access ends within the
 * next 7 IST days (= Ends today + Ends tomorrow + This week), the soonest few,
 * and how many follow-ups are due. One aggregation.
 */
export async function getEndingSoonSummary(
  now: Date = new Date(),
  limit = 8,
): Promise<{ total: number; due: number; rows: EndingSoonShop[] }> {
  const window = { $match: { accessEnd: { $gt: ejDate(now), $lte: ejDate(istDayStart(now, WEEK_DAYS + 1)) } } };
  const raw = (await prisma.accessGrant.aggregateRaw({
    pipeline: [
      ...baseStages(),
      {
        $facet: {
          rows: [
            window,
            { $sort: { accessEnd: 1, "c.businessName": 1 } },
            { $limit: Math.max(0, Math.min(limit, 50)) },
            { $project: { accessEnd: 1, "c.businessName": 1, "c.contactName": 1, "c.city": 1 } },
          ],
          total: [window, { $count: "n" }],
          due: [...viewMatches({ view: "due" }, now), { $count: "n" }],
        },
      },
    ] as Prisma.InputJsonValue[],
  })) as unknown as { rows: RawRow[]; total: { n: unknown }[]; due: { n: unknown }[] }[];
  const f = raw[0] ?? { rows: [], total: [], due: [] };
  return {
    total: Number(fromEj(f.total[0]?.n) ?? 0),
    due: Number(fromEj(f.due[0]?.n) ?? 0),
    rows: f.rows.map((r) => ({
      customerId: String(fromEj(r._id)),
      businessName: String(r.c.businessName ?? ""),
      contactName: String(r.c.contactName ?? ""),
      city: typeof r.c.city === "string" && r.c.city.trim() ? r.c.city : null,
      expiresAt: (fromEj(r.accessEnd) as Date).toISOString(),
    })),
  };
}

/** Turn raw rows into entries, with follow-ups and renewal requests (batched). */
async function decorate(raw: RawRow[]): Promise<AccessBoardEntry[]> {
  if (raw.length === 0) return [];
  const ids = raw.map((r) => String(fromEj(r._id)));
  const [followUps, requests] = await Promise.all([
    latestFollowUps(ids),
    prisma.accessRequest.findMany({
      where: { customerId: { in: ids }, status: { in: ["PENDING", "SNOOZED"] } },
      select: { customerId: true },
    }),
  ]);
  const requested = new Set(requests.map((r) => r.customerId));

  return raw.map((r): AccessBoardEntry => {
    const id = String(fromEj(r._id));
    const c = r.c;
    const end = fromEj(r.accessEnd) as Date | null;
    const stats = r.o[0];
    const last = stats ? (fromEj(stats.last) as Date | null) : null;
    const phoneRaw = typeof c.phone === "string" ? c.phone : "";
    const phone = normaliseWhatsAppNumber(phoneRaw).length >= 10 ? phoneRaw : null;
    const next = fromEj(c.nextFollowUpAt) as Date | null | undefined;
    return {
      customerId: id,
      businessName: String(c.businessName ?? ""),
      contactName: String(c.contactName ?? ""),
      city: typeof c.city === "string" && c.city.trim() ? c.city : null,
      phone,
      expiresAt: end && end.getTime() < FAR_FUTURE.getTime() ? end.toISOString() : null,
      ordersTotal: stats ? Number(fromEj(stats.n)) : 0,
      orders30: stats ? Number(fromEj(stats.recent)) : 0,
      valueTotalPaise: stats ? Number(fromEj(stats.value)) : 0,
      lastOrderAt: last ? last.toISOString() : null,
      renewalRequested: requested.has(id),
      lastFollowUp: followUps.get(id)?.latest ?? null,
      followUpCount: followUps.get(id)?.count ?? 0,
      nextFollowUpAt: next instanceof Date ? next.toISOString() : null,
    };
  });
}

/* ------------------------------------------------------------------ */
/* Follow-ups                                                          */
/* ------------------------------------------------------------------ */

export interface LogFollowUpInput {
  customerId: string;
  channel: "WHATSAPP" | "CALL" | "NOTE";
  outcome: "MESSAGED" | "NO_ANSWER" | "WILL_ORDER" | "CALL_BACK" | "NOT_INTERESTED" | "OTHER";
  note?: string | null;
  nextAt?: Date | null;
}

export class FollowUpError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FollowUpError";
  }
}

/**
 * Record one contact with a shop and roll the shop's follow-up state forward:
 * `lastFollowUpAt` = now; `nextFollowUpAt` = the planned next contact, or
 * cleared once the team logs an outcome without one (a WhatsApp reminder
 * keeps an existing plan — sending a message doesn't answer a call-back).
 */
export async function logFollowUp(
  admin: { adminId: string; name: string },
  input: LogFollowUpInput,
  now: Date = new Date(),
): Promise<FollowUpSummary> {
  const customer = await prisma.customer.findUnique({ where: { id: input.customerId }, select: { id: true } });
  if (!customer) throw new FollowUpError("That shop no longer exists.");

  // A double tap (or re-opening the same chat) is one reminder, not two: the
  // same person's WhatsApp to the same shop within a few minutes is reused.
  if (input.channel === "WHATSAPP" && !input.nextAt && !input.note?.trim()) {
    const recent = await prisma.customerFollowUp.findFirst({
      where: {
        customerId: input.customerId,
        adminId: admin.adminId,
        channel: "WHATSAPP",
        createdAt: { gt: new Date(now.getTime() - WHATSAPP_REPEAT_MINUTES * 60_000) },
      },
      orderBy: { createdAt: "desc" },
    });
    if (recent) return toSummary(recent);
  }

  const note = input.note?.trim() ? input.note.trim().slice(0, 500) : null;
  const nextAt = input.nextAt ?? null;
  const [row] = await prisma.$transaction([
    prisma.customerFollowUp.create({
      data: {
        customerId: input.customerId,
        adminId: admin.adminId,
        adminName: admin.name.trim() || "Admin",
        channel: input.channel,
        outcome: input.outcome,
        note,
        nextAt,
        createdAt: now,
      },
    }),
    prisma.customer.update({
      where: { id: input.customerId },
      data: {
        lastFollowUpAt: now,
        ...(input.channel === "WHATSAPP" && !nextAt ? {} : { nextFollowUpAt: nextAt }),
      },
      select: { id: true },
    }),
  ]);
  return toSummary(row);
}

function toSummary(f: {
  channel: FollowUpSummary["channel"];
  outcome: FollowUpSummary["outcome"];
  adminName: string;
  note: string | null;
  nextAt: Date | null;
  createdAt: Date;
}): FollowUpSummary {
  return {
    channel: f.channel,
    outcome: f.outcome,
    adminName: f.adminName,
    note: f.note,
    at: f.createdAt.toISOString(),
    nextAt: f.nextAt?.toISOString() ?? null,
  };
}

/** A shop's follow-up history, newest first. */
export async function listFollowUps(customerId: string, take = 20): Promise<FollowUpSummary[]> {
  const rows = await prisma.customerFollowUp.findMany({
    where: { customerId },
    orderBy: { createdAt: "desc" },
    take,
    select: { channel: true, outcome: true, adminName: true, note: true, nextAt: true, createdAt: true },
  });
  return rows.map(toSummary);
}
