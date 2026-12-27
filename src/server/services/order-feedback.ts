import type { Prisma } from "@prisma/client";

import { prisma } from "@/server/db";
import { orderScopeWhere, type ScopeSubject } from "@/server/auth/gateway-scope";
import { gatewayBadgeSources, listGatewaysCached } from "@/server/services/gateways";
import { refreshShopSummaries } from "@/server/services/shop-summary";
import { gatewayBadgeFor } from "@/lib/gateway/config";
import { normaliseWhatsAppNumber } from "@/lib/whatsapp-link";
import {
  dueWindow,
  parseFeedbackSettings,
  parseOrderFeedback,
  wentOutAt,
  type FeedbackChannel,
  type FeedbackSettings,
  type OrderFeedback,
} from "@/lib/feedback";

/**
 * Order feedback list (src/lib/feedback.ts has the rules).
 *
 * One row per SHOP: all of its orders that are due go into one message, so a
 * shop with two parcels is asked once. Asking marks every one of those orders,
 * and the shop drops off "Due". "Asked" shows the last few weeks with what the
 * shop said.
 *
 * Reads are bounded: only orders placed within lookback + 30 days are loaded
 * (an order can go out a while after it is placed), then filtered in memory —
 * a few hundred rows at most at today's volume.
 */

const SETTINGS_KEY = "default";
const WENT_OUT = ["DISPATCHED", "FULFILLED"] as const;
const PLACED_MARGIN_DAYS = 30;
const ASKED_DAYS = 30;
const DAY = 86_400_000;

export async function getFeedbackSettings(): Promise<FeedbackSettings> {
  const row = await prisma.storeSettings.findUnique({ where: { key: SETTINGS_KEY }, select: { feedback: true } });
  return parseFeedbackSettings(row?.feedback);
}

export async function updateFeedbackSettings(input: FeedbackSettings): Promise<{ id: string }> {
  return prisma.storeSettings.upsert({
    where: { key: SETTINGS_KEY },
    create: { key: SETTINGS_KEY, feedback: { ...input } },
    update: { feedback: { ...input } },
    select: { id: true },
  });
}

export interface FeedbackOrder {
  id: string;
  orderNumber: string;
  itemCount: number;
  wentOutAt: string;
  feedback: OrderFeedback | null;
}

export interface FeedbackShop {
  customerId: string;
  businessName: string;
  contactName: string;
  city: string | null;
  phone: string | null;
  badge: string | null;
  /** The shop's own site when it is not the main site (message links there). */
  site: string | null;
  orders: FeedbackOrder[];
  /** Latest "went out" among the orders (used in the message and for sorting). */
  latestWentOutAt: string;
}

const ORDER_SELECT = {
  id: true,
  orderNumber: true,
  itemCount: true,
  placedAt: true,
  dispatchedAt: true,
  fulfilledAt: true,
  feedbackAskedAt: true,
  feedback: true,
  customer: {
    select: { id: true, businessName: true, contactName: true, city: true, phone: true, gatewayId: true },
  },
} satisfies Prisma.OrderSelect;

type Row = Prisma.OrderGetPayload<{ select: typeof ORDER_SELECT }>;

async function group(rows: Row[], view: "due" | "asked"): Promise<FeedbackShop[]> {
  const [badges, gateways] = await Promise.all([gatewayBadgeSources(), listGatewaysCached()]);
  const siteOf = new Map(gateways.map((g) => [g.id, `https://${g.host}`]));
  const byShop = new Map<string, FeedbackShop>();
  for (const r of rows) {
    if (!r.customer) continue;
    const c = r.customer;
    const out = wentOutAt(r);
    let shop = byShop.get(c.id);
    if (!shop) {
      const phone = c.phone && normaliseWhatsAppNumber(c.phone).length >= 10 ? c.phone : null;
      shop = {
        customerId: c.id,
        businessName: c.businessName,
        contactName: c.contactName,
        city: c.city ?? null,
        phone,
        badge: gatewayBadgeFor(badges, { gatewayId: c.gatewayId ?? null, city: c.city ?? null }),
        site: c.gatewayId ? (siteOf.get(c.gatewayId) ?? null) : null,
        orders: [],
        latestWentOutAt: out.toISOString(),
      };
      byShop.set(c.id, shop);
    }
    shop.orders.push({
      id: r.id,
      orderNumber: r.orderNumber,
      itemCount: r.itemCount,
      wentOutAt: out.toISOString(),
      feedback: parseOrderFeedback(r.feedback),
    });
    if (out.toISOString() > shop.latestWentOutAt) shop.latestWentOutAt = out.toISOString();
  }
  const list = [...byShop.values()];
  for (const s of list) s.orders.sort((a, b) => b.wentOutAt.localeCompare(a.wentOutAt));
  // Due: the longest-waiting shop first. Asked: the latest asked first.
  if (view === "due") list.sort((a, b) => a.latestWentOutAt.localeCompare(b.latestWentOutAt));
  else {
    const askedAt = (s: FeedbackShop) => s.orders.map((o) => o.feedback?.askedAt ?? "").sort().at(-1) ?? "";
    list.sort((a, b) => askedAt(b).localeCompare(askedAt(a)));
  }
  return list;
}

/** Shops whose orders are due for a feedback message, for this admin's scope. */
export async function listFeedbackDue(viewer: ScopeSubject, now = new Date()): Promise<FeedbackShop[]> {
  const settings = await getFeedbackSettings();
  if (!settings.enabled) return [];
  const { from, to } = dueWindow(settings, now);
  const rows = await prisma.order.findMany({
    where: {
      AND: [
        orderScopeWhere(viewer),
        { status: { in: [...WENT_OUT] } },
        { placedAt: { gte: new Date(from.getTime() - PLACED_MARGIN_DAYS * DAY) } },
        // Not asked yet (absent on every order from before this feature).
        { OR: [{ feedbackAskedAt: null }, { feedbackAskedAt: { isSet: false } }] },
      ],
    },
    select: ORDER_SELECT,
    orderBy: { placedAt: "asc" },
    take: 2000,
  });
  const due = rows.filter((r) => {
    const t = wentOutAt(r).getTime();
    return t <= to.getTime() && t >= from.getTime();
  });
  return group(due, "due");
}

export async function countFeedbackDue(viewer: ScopeSubject, now = new Date()): Promise<number> {
  return (await listFeedbackDue(viewer, now)).length;
}

/** Shops asked in the last 30 days, with what they said. */
export async function listFeedbackAsked(viewer: ScopeSubject, now = new Date()): Promise<FeedbackShop[]> {
  const rows = await prisma.order.findMany({
    where: {
      AND: [orderScopeWhere(viewer), { feedbackAskedAt: { gte: new Date(now.getTime() - ASKED_DAYS * DAY) } }],
    },
    select: ORDER_SELECT,
    orderBy: { feedbackAskedAt: "desc" },
    take: 1000,
  });
  return group(rows, "asked");
}

/**
 * Mark a shop's due orders as asked. Only orders that belong to this shop and
 * have not been asked are touched (a stale tab can't overwrite an answer).
 */
export async function markFeedbackAsked(
  admin: { adminName: string },
  customerId: string,
  orderIds: string[],
  channel: FeedbackChannel,
  now = new Date(),
): Promise<number> {
  const record: OrderFeedback = {
    askedAt: now.toISOString(),
    askedByName: admin.adminName,
    channel,
    rating: null,
    note: null,
    answeredAt: null,
  };
  const res = await prisma.order.updateMany({
    where: {
      id: { in: orderIds },
      customerId,
      OR: [{ feedbackAskedAt: null }, { feedbackAskedAt: { isSet: false } }],
    },
    data: { feedbackAskedAt: now, feedback: record as unknown as Prisma.InputJsonValue },
  });
  // Feedback doesn't change the stored shop summary today, but every order
  // write refreshes it (shop-summary.guard.test.ts) so it never drifts.
  if (res.count > 0) await refreshShopSummaries([customerId]);
  return res.count;
}

/** Save what the shop said (rating and/or note) on an asked order. */
export async function saveFeedbackAnswer(
  orderId: string,
  answer: { rating: number | null; note: string | null },
  now = new Date(),
): Promise<OrderFeedback | null> {
  const row = await prisma.order.findUnique({ where: { id: orderId }, select: { feedback: true } });
  const current = parseOrderFeedback(row?.feedback);
  if (!current) return null; // not asked yet
  const next: OrderFeedback = {
    ...current,
    rating: answer.rating,
    note: answer.note ? answer.note : null,
    answeredAt: answer.rating || answer.note ? now.toISOString() : null,
  };
  const row2 = await prisma.order.update({
    where: { id: orderId },
    data: { feedback: next as unknown as Prisma.InputJsonValue },
    select: { customerId: true },
  });
  await refreshShopSummaries([row2.customerId]);
  return next;
}

/** Customer ids of orders, for scope checks in the action layer. */
export async function customerOfOrder(orderId: string): Promise<string | null> {
  const row = await prisma.order.findUnique({ where: { id: orderId }, select: { customerId: true } });
  return row?.customerId ?? null;
}
