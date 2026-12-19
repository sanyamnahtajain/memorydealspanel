import { after } from "next/server";
import type { Prisma } from "@prisma/client";

import { prisma } from "@/server/db";
import { ejDate, ejIds, fromEj } from "@/server/lib/ejson";

/**
 * Shop summary — per customer: when price access ends, how many orders, how
 * much they were worth, the last one, and what waits in the cart. Stored on the Customer row so every
 * "list of shops" screen is an indexed read instead of re-adding all grants
 * and orders (with 100,000 shops that took 20 seconds a page).
 *
 * THE RULE: whatever writes an AccessGrant, an Order's status or totals, or a
 * CartItem calls `refreshShopSummaries([customerId])` afterwards (customer
 * taps use `refreshShopSummaryAfterResponse`, so nobody waits for it)
 * (shop-summary.guard.test.ts fails otherwise). It always recomputes from the
 * real rows — never "+1" — so running it twice, late, or for everyone is
 * harmless. The nightly cron recomputes every shop, which repairs a missed one
 * and brings cart values in line with changed product prices.
 *
 * NOT an access check: the price gate reads AccessGrant directly.
 */

/** Stored end date of access that never expires. */
export const NEVER_EXPIRES = new Date("9999-12-31T00:00:00.000Z");

const BATCH = 2000;

/** Raise when summaryStages() gains or changes a field: every stored summary
 *  is then redone the next time a list is read, with no migration to run. */
const SUMMARY_VERSION = 2;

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
    {
      $lookup: {
        from: "CartItem",
        localField: "_id",
        foreignField: "customerId",
        // Only what the shop could still buy: active, not deleted, and for a
        // variant line an active variant. Same rule as listCartLines().
        pipeline: [
          { $lookup: { from: "Product", localField: "productId", foreignField: "_id", as: "p" } },
          { $set: { p: { $first: "$p" } } },
          { $match: { "p.status": "ACTIVE", "p.deletedAt": null } },
          { $lookup: { from: "ProductVariant", localField: "variantId", foreignField: "_id", as: "v" } },
          { $set: { v: { $first: "$v" } } },
          { $match: { $or: [{ variantId: null }, { "v.status": "ACTIVE" }] } },
          {
            $group: {
              _id: null,
              n: { $sum: 1 },
              value: { $sum: { $multiply: ["$quantity", { $ifNull: ["$v.price", "$p.price"] }] } },
              at: { $max: "$updatedAt" },
            },
          },
        ],
        as: "cart",
      },
    },
    { $set: { g: { $first: "$g" }, o: { $first: "$o" }, cart: { $first: "$cart" } } },
    {
      $project: {
        accessEndsAt: { $ifNull: ["$g.end", null] },
        ordersTotal: { $toInt: { $ifNull: ["$o.n", 0] } },
        ordersValuePaise: { $toDouble: { $ifNull: ["$o.value", 0] } },
        lastOrderAt: { $ifNull: ["$o.last", null] },
        cartValuePaise: { $toDouble: { $ifNull: ["$cart.value", 0] } },
        cartLines: { $toInt: { $ifNull: ["$cart.n", 0] } },
        cartUpdatedAt: { $ifNull: ["$cart.at", null] },
        summaryVersion: { $literal: SUMMARY_VERSION },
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

/**
 * Refresh one shop once the response has been sent, for things customers do
 * (cart taps): they never wait for a number only the team looks at.
 */
export async function refreshShopSummaryAfterResponse(customerId: string): Promise<void> {
  try {
    after(() => refreshShopSummaries([customerId]));
  } catch {
    // Outside a request (tests, scripts) there is no response to wait for.
    await refreshShopSummaries([customerId]);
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
 * Bring missing or older-shaped summaries up to date: new sign-ups, and every
 * shop the first time this runs after a deploy that changed the summary. One cheap indexed look when
 * there is nothing to do. Lists call this before reading.
 */
export async function ensureShopSummaries(): Promise<void> {
  for (let round = 0; round < 100; round++) {
    const raw = (await prisma.customer.aggregateRaw({
      pipeline: [{ $match: { summaryVersion: { $ne: SUMMARY_VERSION } } }, { $limit: BATCH }, { $project: { _id: 1 } }],
    })) as unknown as { _id: unknown }[];
    if (raw.length === 0) return;
    await recompute({ _id: { $in: ejIds(raw.map((r) => String(fromEj(r._id)))) } });
  }
}
