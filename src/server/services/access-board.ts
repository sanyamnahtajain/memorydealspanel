import { prisma } from "@/server/db";
import { orderPayablePaise } from "@/server/services/orders";
import {
  LAPSED_LOOKBACK_DAYS,
  accessSlice,
  type AccessBoardEntry,
  type AccessView,
} from "@/lib/access-board";

/**
 * Data for the admin Access board (/admin/access): every shop that can see
 * prices right now, plus the shops whose access lapsed in the last week
 * without a renewal — each with its last order, so the team knows who to
 * call first. One pass: grants → customers → an orders aggregate.
 */

const DAY_MS = 86_400_000;

export interface AccessBoard {
  /** Everyone with live access, soonest expiry first (never-expiring last). */
  active: AccessBoardEntry[];
  /** Per time slice, for the tabs. */
  slices: Record<Exclude<AccessView, "active" | "winback">, AccessBoardEntry[]>;
  /**
   * Win-back: shops that ordered before but can't see prices now (lapsed at
   * any time, not removed on purpose), biggest past business first.
   */
  winback: AccessBoardEntry[];
  counts: Record<AccessView, number> & { neverExpires: number };
}

export async function getAccessBoard(now: Date = new Date()): Promise<AccessBoard> {
  const since = new Date(now.getTime() - (LAPSED_LOOKBACK_DAYS + 1) * DAY_MS);
  const grants = await prisma.accessGrant.findMany({
    where: {
      revokedAt: null,
      OR: [{ expiresAt: null }, { expiresAt: { gt: since } }],
      customer: { status: { notIn: ["BLOCKED", "REJECTED"] } },
    },
    select: {
      customerId: true,
      expiresAt: true,
      customer: { select: { businessName: true, contactName: true, city: true, phone: true } },
    },
  });

  // The latest grant per shop decides its state (null = never expires wins).
  const best = new Map<string, (typeof grants)[number]>();
  for (const g of grants) {
    const prev = best.get(g.customerId);
    if (!prev || (prev.expiresAt && (!g.expiresAt || g.expiresAt > prev.expiresAt))) {
      best.set(g.customerId, g);
    }
  }

  const ids = [...best.keys()];
  const since30 = new Date(now.getTime() - 30 * DAY_MS);
  const [lastOrders, recent] = ids.length
    ? await Promise.all([
        prisma.order.groupBy({
          by: ["customerId"],
          where: { customerId: { in: ids }, status: { not: "CANCELLED" } },
          _max: { placedAt: true },
        }),
        prisma.order.groupBy({
          by: ["customerId"],
          where: { customerId: { in: ids }, status: { not: "CANCELLED" }, placedAt: { gte: since30 } },
          _count: { _all: true },
        }),
      ])
    : [[], []];
  const lastBy = new Map(lastOrders.map((o) => [o.customerId, o._max.placedAt]));
  const recentBy = new Map(recent.map((o) => [o.customerId, o._count._all]));

  const active: AccessBoardEntry[] = [];
  const slices: AccessBoard["slices"] = { today: [], tomorrow: [], week: [], lapsed: [] };

  for (const [customerId, g] of best) {
    const entry: AccessBoardEntry = {
      customerId,
      businessName: g.customer.businessName,
      contactName: g.customer.contactName,
      city: g.customer.city,
      phone: g.customer.phone,
      expiresAt: g.expiresAt ? g.expiresAt.toISOString() : null,
      lastOrderAt: lastBy.get(customerId)?.toISOString() ?? null,
      orders30: recentBy.get(customerId) ?? 0,
    };
    const live = !g.expiresAt || g.expiresAt.getTime() > now.getTime();
    if (live) active.push(entry);
    const slice = accessSlice(g.expiresAt, now);
    if (slice) slices[slice].push(entry);
  }

  const byExpiry = (a: AccessBoardEntry, b: AccessBoardEntry) =>
    (a.expiresAt ?? "9999").localeCompare(b.expiresAt ?? "9999") || a.businessName.localeCompare(b.businessName);
  active.sort(byExpiry);
  slices.today.sort(byExpiry);
  slices.tomorrow.sort(byExpiry);
  slices.week.sort(byExpiry);
  slices.lapsed.sort((a, b) => byExpiry(b, a));

  const winback = await winbackEntries(new Set(active.map((e) => e.customerId)), now);

  const neverExpires = active.filter((e) => !e.expiresAt).length;
  return {
    active,
    slices,
    winback,
    counts: {
      winback: winback.length,
      active: active.length,
      neverExpires,
      today: slices.today.length,
      tomorrow: slices.tomorrow.length,
      week: slices.week.length,
      lapsed: slices.lapsed.length,
    },
  };
}

/**
 * Shops with at least one real order whose access is no longer live. Their
 * latest grant must have simply run out — a shop whose access the team
 * REMOVED (revoked) stays out, and so do blocked / rejected shops.
 */
async function winbackEntries(liveIds: ReadonlySet<string>, now: Date): Promise<AccessBoardEntry[]> {
  const orders = await prisma.order.findMany({
    where: { status: { not: "CANCELLED" } },
    select: { customerId: true, placedAt: true, subtotalPaise: true, grandTotalPaise: true, deliveryChargePaise: true },
  });
  const since30 = now.getTime() - 30 * DAY_MS;
  const stats = new Map<string, { count: number; value: number; last: Date; recent: number }>();
  for (const o of orders) {
    if (liveIds.has(o.customerId)) continue;
    const s = stats.get(o.customerId) ?? { count: 0, value: 0, last: o.placedAt, recent: 0 };
    s.count += 1;
    s.value += orderPayablePaise(o);
    if (o.placedAt > s.last) s.last = o.placedAt;
    if (o.placedAt.getTime() >= since30) s.recent += 1;
    stats.set(o.customerId, s);
  }
  if (stats.size === 0) return [];

  const customers = await prisma.customer.findMany({
    where: { id: { in: [...stats.keys()] }, status: { notIn: ["BLOCKED", "REJECTED"] } },
    select: {
      id: true,
      businessName: true,
      contactName: true,
      city: true,
      phone: true,
      accessGrants: { select: { approvedAt: true, expiresAt: true, revokedAt: true } },
    },
  });

  const out: AccessBoardEntry[] = [];
  for (const c of customers) {
    const latest = [...c.accessGrants].sort((a, b) => b.approvedAt.getTime() - a.approvedAt.getTime())[0];
    if (!latest || latest.revokedAt) continue; // never had access, or removed on purpose
    if (!latest.expiresAt || latest.expiresAt.getTime() > now.getTime()) continue; // still live
    const s = stats.get(c.id)!;
    out.push({
      customerId: c.id,
      businessName: c.businessName,
      contactName: c.contactName,
      city: c.city,
      phone: c.phone,
      expiresAt: latest.expiresAt.toISOString(),
      lastOrderAt: s.last.toISOString(),
      orders30: s.recent,
      ordersTotal: s.count,
      valueTotalPaise: s.value,
    });
  }
  return out.sort((a, b) => (b.valueTotalPaise ?? 0) - (a.valueTotalPaise ?? 0) || a.businessName.localeCompare(b.businessName));
}
