import { prisma } from "@/server/db";
import { ejIds } from "@/server/lib/ejson";
import type { CartSummary } from "@/lib/access-board";

/**
 * What each shop has waiting in its cart, at TODAY's list price (before any
 * quantity discount or coupon). One aggregation for a whole page of shops.
 *
 * Only lines a shop could still buy count: the product is active and not
 * deleted and, for a variant line, the variant is active.
 */
export async function cartSummaries(customerIds: readonly string[]): Promise<Map<string, CartSummary>> {
  const out = new Map<string, CartSummary>();
  const ids = ejIds(customerIds);
  if (ids.length === 0) return out;
  const raw = (await prisma.cartItem.aggregateRaw({
    pipeline: [
      { $match: { customerId: { $in: ids } } },
      { $lookup: { from: "Product", localField: "productId", foreignField: "_id", as: "p" } },
      { $unwind: "$p" },
      { $match: { "p.status": "ACTIVE", "p.deletedAt": null } },
      { $lookup: { from: "ProductVariant", localField: "variantId", foreignField: "_id", as: "v" } },
      { $set: { v: { $first: "$v" } } },
      { $match: { $or: [{ variantId: null }, { "v.status": "ACTIVE" }] } },
      {
        $group: {
          _id: "$customerId",
          lines: { $sum: 1 },
          // Doubles on the wire: plain JSON numbers, whatever the size.
          value: { $sum: { $toDouble: { $multiply: ["$quantity", { $ifNull: ["$v.price", "$p.price"] }] } } },
          at: { $max: "$updatedAt" },
        },
      },
      { $project: { _id: { $toString: "$_id" }, lines: 1, value: 1, at: { $toString: "$at" } } },
    ],
  })) as unknown as { _id: string; lines: number; value: number; at: string }[];
  for (const r of raw) {
    out.set(r._id, { lines: Number(r.lines), valuePaise: Math.round(Number(r.value)), updatedAt: new Date(r.at).toISOString() });
  }
  return out;
}
