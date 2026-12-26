import type { Prisma } from "@prisma/client";

import { gatewayBadgeSources, listGatewaysCached } from "@/server/services/gateways";
import { gatewayBadgeFor } from "@/lib/gateway/config";
import { prisma } from "@/server/db";
import { ejDate, ejDateOrNull, ejIds, ejNumber, fromEj } from "@/server/lib/ejson";
import {
  ACCESS_PAGE_SIZE,
  ACCESS_VIEWS,
  CONTACTED_WITHIN_DAYS,
  WEEK_DAYS,
  WHATSAPP_REPEAT_MINUTES,
  isOutgoing,
  istDayStart,
  viewWindow,
  type AccessBoardEntry,
  type AccessView,
  type ContactFilter,
  type FollowUpChannelKey,
  type FollowUpSummary,
} from "@/lib/access-board";
import { normaliseWhatsAppNumber } from "@/lib/whatsapp-link";
import { UserFacingError } from "@/lib/user-facing-error";
import { toCartSummary } from "./cart-summary";
import { NEVER_EXPIRES, ensureShopSummaries } from "./shop-summary";

/**
 * Shop access board — data for Admin → Shop access, and the shared "list of
 * shops" reader other screens (dashboard, price offers) build on.
 *
 * SCALE: lists read the SHOP SUMMARY on Customer (shop-summary.ts), so each is
 * an indexed query however many shops, grants and orders exist. Per-page extras
 * (follow-ups, requests) are batched over the shops on screen.
 *
 * ONE RULE PER LIST: `shopFilter` decides who belongs in a view. The list, its
 * tab count, the dashboard and offers all use it, so they cannot disagree.
 *
 * A shop with no standing access left was removed on purpose and is never
 * listed; blocked and rejected shops never are either.
 */

const DAY_MS = 86_400_000;

type Filter = Prisma.InputJsonObject;

/* ------------------------------------------------------------------ */
/* Who belongs where                                                   */
/* ------------------------------------------------------------------ */

/** What a view asks for besides its access window. */
const VIEW_EXTRA: Partial<Record<AccessView, Filter>> = {
  winback: { ordersTotal: { $gt: 0 } },
  carts: { cartValuePaise: { $gt: 0 } },
};

/** The Mongo filter on Customer for one view. */
export function shopFilter(view: AccessView, now: Date): Filter {
  const listable = { status: { $nin: ["BLOCKED", "REJECTED"] } };
  if (view === "due") {
    return {
      ...listable,
      accessEndsAt: { $ne: null },
      nextFollowUpAt: { $lt: ejDate(istDayStart(now, 1)) },
      // An order placed after the last contact already answered the call-back.
      $expr: {
        $lte: [
          { $ifNull: ["$lastOrderAt", ejDate(new Date(0))] },
          { $ifNull: ["$lastFollowUpAt", ejDate(new Date(0))] },
        ],
      },
    };
  }
  const w = viewWindow(view, now);
  const end: Record<string, Prisma.InputJsonValue> = {};
  if (w.from) end.$gt = ejDate(w.from);
  if (w.to) end.$lte = ejDate(w.to);
  if (!w.includeNever && !w.to) end.$lt = ejDate(NEVER_EXPIRES);
  return { ...listable, accessEndsAt: end, ...VIEW_EXTRA[view] };
}

function contactFilter(contact: ContactFilter | undefined, now: Date): Filter[] {
  if (contact !== "not-contacted") return [];
  const since = new Date(now.getTime() - CONTACTED_WITHIN_DAYS * DAY_MS);
  return [{ $or: [{ lastFollowUpAt: null }, { lastFollowUpAt: { $lt: ejDate(since) } }] }];
}

function searchFilter(search: string | undefined): Filter[] {
  const text = search?.trim().slice(0, 80);
  if (!text) return [];
  const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = { $regex: escape(text), $options: "i" };
  const digits = text.replace(/\D/g, "");
  return [
    {
      $or: [
        { businessName: re },
        { contactName: re },
        { city: re },
        ...(digits.length >= 4 ? [{ phone: { $regex: escape(digits) } }] : []),
      ],
    },
  ];
}

function sortFor(view: AccessView): Record<string, 1 | -1> {
  switch (view) {
    case "winback":
      return { ordersValuePaise: -1, _id: 1 };
    case "carts":
      return { cartValuePaise: -1, _id: 1 };
    case "lapsed":
      return { accessEndsAt: -1, _id: 1 };
    case "due":
      return { nextFollowUpAt: 1, _id: 1 };
    default:
      return { accessEndsAt: 1, _id: 1 };
  }
}

/* ------------------------------------------------------------------ */
/* Reading shops                                                       */
/* ------------------------------------------------------------------ */

/** Only what a row shows — never the password hash or private notes. */
const SHOP_FIELDS = {
  businessName: 1,
  contactName: 1,
  city: 1,
  phone: 1,
  accessEndsAt: 1,
  ordersTotal: 1,
  ordersValuePaise: 1,
  lastOrderAt: 1,
  nextFollowUpAt: 1,
  cartValuePaise: 1,
  cartLines: 1,
  cartUpdatedAt: 1,
  gatewayId: 1,
};

type RawShop = Record<keyof typeof SHOP_FIELDS | "_id", unknown>;

async function findShops(
  match: Filter,
  opts: { sort?: Record<string, 1 | -1>; skip?: number; limit: number },
): Promise<RawShop[]> {
  return (await prisma.customer.aggregateRaw({
    pipeline: [
      { $match: match },
      ...(opts.sort ? [{ $sort: opts.sort }] : []),
      ...(opts.skip ? [{ $skip: opts.skip }] : []),
      { $limit: opts.limit },
      { $project: SHOP_FIELDS },
    ],
  })) as unknown as RawShop[];
}

export async function countShops(match: Filter): Promise<number> {
  const raw = (await prisma.customer.aggregateRaw({
    pipeline: [{ $match: match }, { $count: "n" }],
  })) as unknown as { n: unknown }[];
  return ejNumber(raw[0]?.n);
}

/** Full rows for these shops, in the order given. */
export async function getShopEntries(ids: readonly string[], now: Date = new Date()): Promise<AccessBoardEntry[]> {
  const oids = ejIds(ids);
  if (oids.length === 0) return [];
  const rows = await toEntries(await findShops({ _id: { $in: oids } }, { limit: oids.length }), now);
  const at = new Map(ids.map((id, i) => [id, i]));
  return rows.sort((a, b) => at.get(a.customerId)! - at.get(b.customerId)!);
}

export interface AccessBoardQuery {
  view: AccessView;
  contact?: ContactFilter;
  /** Free text: shop, contact name, city or phone digits. */
  search?: string;
  page?: number;
  pageSize?: number;
  /** Gateway scope of the admin asking (src/server/auth/gateway-scope.ts customerScopeMatch). */
  scope?: Filter;
}

/** One page of any list of shops. */
export interface ShopPage {
  rows: AccessBoardEntry[];
  total: number;
  page: number;
  pageCount: number;
  pageSize: number;
}

/** One page of a view, plus the total for the pager. */
export async function getAccessBoardPage(q: AccessBoardQuery, now: Date = new Date()): Promise<ShopPage> {
  await ensureShopSummaries();
  const pageSize = Math.min(Math.max(q.pageSize ?? ACCESS_PAGE_SIZE, 1), 1000);
  const page = Math.max(1, Math.trunc(q.page ?? 1));
  const match: Filter = {
    $and: [
      shopFilter(q.view, now),
      ...contactFilter(q.contact, now),
      ...searchFilter(q.search),
      ...(q.scope && Object.keys(q.scope).length ? [q.scope] : []),
    ],
  };
  const [raw, total] = await Promise.all([
    findShops(match, { sort: sortFor(q.view), skip: (page - 1) * pageSize, limit: pageSize }),
    countShops(match),
  ]);
  return { rows: await toEntries(raw, now), total, page, pageSize, pageCount: Math.max(1, Math.ceil(total / pageSize)) };
}

/** Tab counts — the same filters as the lists, so a count always matches. */
export async function getAccessBoardCounts(
  now: Date = new Date(),
  scope: Filter = {},
): Promise<Record<AccessView, number>> {
  await ensureShopSummaries();
  const scoped = Object.keys(scope).length > 0;
  const counts = await Promise.all(
    ACCESS_VIEWS.map((v) => countShops(scoped ? { $and: [shopFilter(v, now), scope] } : shopFilter(v, now))),
  );
  return Object.fromEntries(ACCESS_VIEWS.map((v, i) => [v, counts[i]])) as Record<AccessView, number>;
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
  const ids = ejIds(customerIds);
  if (ids.length === 0) return out;
  const raw = (await prisma.customerFollowUp.aggregateRaw({
    pipeline: [
      { $match: { customerId: { $in: ids } } },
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

/** Dashboard: carts of shops that can order right now ("Carts waiting"). */
export async function getCartsWaiting(now: Date = new Date()): Promise<{ shops: number; valuePaise: number }> {
  await ensureShopSummaries();
  const raw = (await prisma.customer.aggregateRaw({
    pipeline: [
      { $match: shopFilter("carts", now) },
      { $group: { _id: null, shops: { $sum: 1 }, value: { $sum: "$cartValuePaise" } } },
    ],
  })) as unknown as { shops: unknown; value: unknown }[];
  return { shops: ejNumber(raw[0]?.shops), valuePaise: ejNumber(raw[0]?.value) };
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
 * Dashboard summary: shops whose access ends within the next 7 IST days
 * (= Ends today + Ends tomorrow + This week), the soonest few, and how many
 * follow-ups are due.
 */
export async function getEndingSoonSummary(
  now: Date = new Date(),
  limit = 8,
): Promise<{ total: number; due: number; rows: EndingSoonShop[] }> {
  await ensureShopSummaries();
  const soon: Filter = {
    ...shopFilter("week", now),
    accessEndsAt: { $gt: ejDate(now), $lte: ejDate(istDayStart(now, WEEK_DAYS + 1)) },
  };
  const [rows, total, due] = await Promise.all([
    findShops(soon, { sort: sortFor("week"), limit: Math.max(1, Math.min(limit, 50)) }),
    countShops(soon),
    countShops(shopFilter("due", now)),
  ]);
  return {
    total,
    due,
    rows: rows.map((r) => ({
      customerId: String(fromEj(r._id)),
      businessName: text(r.businessName) ?? "",
      contactName: text(r.contactName) ?? "",
      city: text(r.city),
      expiresAt: ejDateOrNull(r.accessEndsAt)!.toISOString(),
    })),
  };
}

const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);

/** Raw shops → rows, adding follow-ups and requests (batched). */
async function toEntries(raw: RawShop[], now: Date): Promise<AccessBoardEntry[]> {
  if (raw.length === 0) return [];
  const ids = raw.map((r) => String(fromEj(r._id)));
  const [followUps, requests, recent, badges, gateways] = await Promise.all([
    latestFollowUps(ids),
    prisma.accessRequest.findMany({
      where: { customerId: { in: ids }, status: { in: ["PENDING", "SNOOZED"] } },
      select: { customerId: true },
    }),
    // "In the last 30 days" moves with the clock, so it is never stored.
    prisma.order.groupBy({
      by: ["customerId"],
      where: {
        customerId: { in: ids },
        status: { not: "CANCELLED" },
        placedAt: { gte: new Date(now.getTime() - 30 * DAY_MS) },
      },
      _count: { _all: true },
    }),
    gatewayBadgeSources(),
    listGatewaysCached(),
  ]);
  const requested = new Set(requests.map((r) => r.customerId));
  const siteOf = new Map(gateways.map((g) => [g.id, `https://${g.host}`]));
  const recentCount = new Map(recent.map((r) => [r.customerId, r._count._all]));

  return raw.map((r, i): AccessBoardEntry => {
    const id = ids[i];
    const end = ejDateOrNull(r.accessEndsAt);
    const phone = text(r.phone);
    return {
      customerId: id,
      businessName: text(r.businessName) ?? "",
      contactName: text(r.contactName) ?? "",
      city: text(r.city),
      badge: gatewayBadgeFor(badges, {
        gatewayId: r.gatewayId == null ? null : String(fromEj(r.gatewayId)),
        city: text(r.city),
      }),
      site: r.gatewayId == null ? null : (siteOf.get(String(fromEj(r.gatewayId))) ?? null),
      phone: phone && normaliseWhatsAppNumber(phone).length >= 10 ? phone : null,
      expiresAt: end && end.getTime() < NEVER_EXPIRES.getTime() ? end.toISOString() : null,
      ordersTotal: ejNumber(r.ordersTotal),
      orders30: recentCount.get(id) ?? 0,
      valueTotalPaise: ejNumber(r.ordersValuePaise),
      lastOrderAt: ejDateOrNull(r.lastOrderAt)?.toISOString() ?? null,
      cart: toCartSummary({
        cartValuePaise: ejNumber(r.cartValuePaise),
        cartLines: ejNumber(r.cartLines),
        cartUpdatedAt: ejDateOrNull(r.cartUpdatedAt),
      }),
      renewalRequested: requested.has(id),
      lastFollowUp: followUps.get(id)?.latest ?? null,
      followUpCount: followUps.get(id)?.count ?? 0,
      nextFollowUpAt: ejDateOrNull(r.nextFollowUpAt)?.toISOString() ?? null,
    };
  });
}

/* ------------------------------------------------------------------ */
/* Follow-ups                                                          */
/* ------------------------------------------------------------------ */

export interface LogFollowUpInput {
  customerId: string;
  channel: FollowUpChannelKey;
  outcome: "MESSAGED" | "NO_ANSWER" | "WILL_ORDER" | "CALL_BACK" | "NOT_INTERESTED" | "OTHER";
  note?: string | null;
  nextAt?: Date | null;
}

export class FollowUpError extends UserFacingError {}

/**
 * Record one contact with a shop and roll the shop's follow-up state forward:
 * `lastFollowUpAt` = now; `nextFollowUpAt` = the planned next contact, or
 * cleared once the team logs an outcome without one (a message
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
  // same person's message to the same shop within a few minutes is reused.
  if (isOutgoing(input.channel) && !input.nextAt && !input.note?.trim()) {
    const recent = await prisma.customerFollowUp.findFirst({
      where: {
        customerId: input.customerId,
        adminId: admin.adminId,
        channel: input.channel,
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
        ...(isOutgoing(input.channel) && !nextAt ? {} : { nextFollowUpAt: nextAt }),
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
