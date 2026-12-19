import type { Prisma } from "@prisma/client";

import { prisma } from "@/server/db";
import { ejDate, ejIds, fromEj } from "@/server/lib/ejson";

/**
 * Shop summary — per customer: when price access ends, how many orders, how
 * much they were worth, and the last one. Stored on the Customer row so every
 * "list of shops" screen is an indexed read instead of re-adding all grants
 * and orders (with 100,000 shops that took 20 seconds a page).
 *
 * THE RULE: whatever writes an AccessGrant, or an Order's status or totals,
 * calls `refreshShopSummaries([customerId])` afterwards
 * (shop-summary.guard.test.ts fails otherwise). It always recomputes from the
 * real rows — never "+1" — so running it twice, late, or for everyone is
 * harmless. The nightly cron recomputes every shop, which repairs a missed one.
 *
 * NOT an access check: the price gate reads AccessGrant directly.
 */

/** Stored end date of access that never expires. */
export const NEVER_EXPIRES = new Date("9999-12-31T00:00:00.000Z");

const BATCH = 2000;

/** An order's payable total, in Mongo. Mirrors `orderPayablePaise` (orders.ts). */
export const PAYABLE_EXPR = {
  $add: [
    { $ifNull: ["$grandTotalPaise", "$subtotalPaise"] },
    { $max: [{ $ifNull: ["$deliveryChargePaise", 0] }, 0] },
  ],
};

/** The summary of the matching shops, worked out from their real rows. */
export function summaryStages(match: Prisma.InputJsonObject): Prisma.InputJsonValue[] {
  return [
    { $match: match },
    { $project: { _id: 1 } },
    {
      $lookup: {
        from: "AccessGrant",
        localField: "_id",
        foreignField: "customerId",
        pipeline: [
          { $match: { revokedAt: null } },
          { $group: { _id: null, end: { $max: { $ifNull: ["$expiresAt", ejDate(NEVER_EXPIRES)] } } } },
        ],
        as: "g",
      },
    },
    {
      $lookup: {
        from: "Order",
        localField: "_id",
        foreignField: "customerId",
        pipeline: [
          { $match: { status: { $ne: "CANCELLED" } } },
          { $group: { _id: null, n: { $sum: 1 }, value: { $sum: PAYABLE_EXPR }, last: { $max: "$placedAt" } } },
        ],
        as: "o",
      },
    },
    { $set: { g: { $first: "$g" }, o: { $first: "$o" } } },
    {
      $project: {
        accessEndsAt: { $ifNull: ["$g.end", null] },
        ordersTotal: { $toInt: { $ifNull: ["$o.n", 0] } },
        ordersValuePaise: { $toDouble: { $ifNull: ["$o.value", 0] } },
        lastOrderAt: { $ifNull: ["$o.last", null] },
        shopSummaryAt: "$$NOW",
      },
    },
  ] as Prisma.InputJsonValue[];
}

async function recompute(match: Prisma.InputJsonObject): Promise<void> {
  await prisma.customer.aggregateRaw({
    pipeline: [
      ...summaryStages(match),
      { $merge: { into: "Customer", on: "_id", whenMatched: "merge", whenNotMatched: "discard" } },
    ],
  });
}

/**
 * Refresh the given shops. Never throws: the access change or order that
 * called it is already saved and must not be reported as failed.
 */
export async function refreshShopSummaries(customerIds: readonly string[]): Promise<void> {
  const ids = ejIds(customerIds);
  try {
    for (let i = 0; i < ids.length; i += BATCH) await recompute({ _id: { $in: ids.slice(i, i + BATCH) } });
  } catch (error) {
    console.error("[shop-summary] refresh failed (the nightly run repairs it):", error);
  }
}

/** Recompute every shop, in id order (nightly cron). */
export async function refreshAllShopSummaries(): Promise<number> {
  let after: string | null = null;
  let done = 0;
  for (;;) {
    const ids: { id: string }[] = await prisma.customer.findMany({
      where: after ? { id: { gt: after } } : {},
      orderBy: { id: "asc" },
      take: BATCH,
      select: { id: true },
    });
    if (ids.length === 0) return done;
    await recompute({ _id: { $in: ejIds(ids.map((c) => c.id)) } });
    done += ids.length;
    after = ids[ids.length - 1].id;
  }
}

/**
 * Give shops that have no summary yet their first one: new sign-ups, and every
 * shop the first time this runs after a deploy. One cheap indexed look when
 * there is nothing to do. Lists call this before reading.
 */
export async function ensureShopSummaries(): Promise<void> {
  for (let round = 0; round < 100; round++) {
    const raw = (await prisma.customer.aggregateRaw({
      pipeline: [{ $match: { shopSummaryAt: null } }, { $limit: BATCH }, { $project: { _id: 1 } }],
    })) as unknown as { _id: unknown }[];
    if (raw.length === 0) return;
    await recompute({ _id: { $in: ejIds(raw.map((r) => String(fromEj(r._id)))) } });
  }
}
