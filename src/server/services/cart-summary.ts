import { prisma } from "@/server/db";
import { variantLabel } from "@/server/services/orders";
import type { CartLineInfo, CartSummary } from "@/lib/access-board";
import { ensureShopSummaries } from "./shop-summary";

/**
 * Carts as the team sees them. The totals come from the shop summary, so a cart
 * shows the same number on every screen; the lines are read live.
 */

/** The stored cart of a shop, or null when there is nothing to buy in it. */
export function toCartSummary(c: {
  cartValuePaise: number | null;
  cartLines: number | null;
  cartUpdatedAt: Date | null;
}): CartSummary | null {
  if (!c.cartValuePaise || !c.cartLines || !c.cartUpdatedAt) return null;
  return { valuePaise: c.cartValuePaise, lines: c.cartLines, updatedAt: c.cartUpdatedAt.toISOString() };
}

export async function cartSummaries(customerIds: readonly string[]): Promise<Map<string, CartSummary>> {
  if (customerIds.length === 0) return new Map();
  await ensureShopSummaries();
  const rows = await prisma.customer.findMany({
    where: { id: { in: [...new Set(customerIds)] }, cartValuePaise: { gt: 0 } },
    select: { id: true, cartValuePaise: true, cartLines: true, cartUpdatedAt: true },
  });
  return new Map(rows.flatMap((r) => {
    const cart = toCartSummary(r);
    return cart ? [[r.id, cart] as const] : [];
  }));
}

/** Every line in a shop's cart, biggest value first, for the customer profile. */
export async function listCartLines(customerId: string): Promise<CartLineInfo[]> {
  const rows = await prisma.cartItem.findMany({
    where: { customerId },
    select: {
      id: true,
      quantity: true,
      variantId: true,
      product: { select: { name: true, price: true, status: true, deletedAt: true, stockStatus: true } },
    },
  });
  // CartItem stores a plain variantId (no relation), so variants are one more query.
  const variantIds = rows.flatMap((r) => (r.variantId ? [r.variantId] : []));
  const variants = new Map(
    (variantIds.length === 0
      ? []
      : await prisma.productVariant.findMany({
          where: { id: { in: variantIds } },
          select: { id: true, price: true, status: true, optionValues: true, stockStatus: true },
        })
    ).map((v) => [v.id, v]),
  );
  return rows
    .map((r): CartLineInfo => {
      const variant = r.variantId ? variants.get(r.variantId) : undefined;
      const buyable =
        r.product.status === "ACTIVE" && r.product.deletedAt === null && (!r.variantId || variant?.status === "ACTIVE");
      const stock = variant?.stockStatus ?? r.product.stockStatus;
      return {
        id: r.id,
        name: r.product.name,
        variant: variantLabel(variant?.optionValues),
        quantity: r.quantity,
        valuePaise: r.quantity * (variant?.price ?? r.product.price),
        problem: !buyable ? "No longer sold" : stock === "OUT_OF_STOCK" ? "Out of stock" : null,
      };
    })
    .sort((a, b) => b.valuePaise - a.valuePaise);
}
