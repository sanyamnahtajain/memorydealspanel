import { prisma } from "@/server/db";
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
  slices: Record<Exclude<AccessView, "active">, AccessBoardEntry[]>;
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

  const neverExpires = active.filter((e) => !e.expiresAt).length;
  return {
    active,
    slices,
    counts: {
      active: active.length,
      neverExpires,
      today: slices.today.length,
      tomorrow: slices.tomorrow.length,
      week: slices.week.length,
      lapsed: slices.lapsed.length,
    },
  };
}
