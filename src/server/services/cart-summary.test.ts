import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { prisma } from "@/server/db";
import type { CustomerViewer } from "@/server/types/viewer";
import { getAccessBoardPage, getCartsWaiting } from "./access-board";
import { addToCart, clearCart, removeItem, updateQuantity } from "./cart";
import { cartSummaries, listCartLines } from "./cart-summary";
import { refreshShopSummaries } from "./shop-summary";

/** Carts as the team sees them, driven through the real customer cart actions. */

const TAG = `QCS${Date.now().toString(36)}`;
const DAY = 86_400_000;
const customers: string[] = [];
const products: string[] = [];
let categoryId = "";

async function shop(name: string, endsInDays: number) {
  const c = await prisma.customer.create({
    data: {
      businessName: `${name} ${TAG}`,
      contactName: name,
      phone: `+917${String(Date.now() % 1e8).padStart(8, "0")}${customers.length}`,
      passwordHash: "x",
      status: endsInDays > 0 ? "APPROVED" : "EXPIRED",
    },
  });
  customers.push(c.id);
  await prisma.accessGrant.create({
    data: { customerId: c.id, grantedBy: "test", expiresAt: new Date(Date.now() + endsInDays * DAY), revokedAt: null },
  });
  await refreshShopSummaries([c.id]);
  return c.id;
}

async function product(name: string, price: number) {
  const p = await prisma.product.create({
    data: { name: `${name} ${TAG}`, slug: `${name}-${TAG}`.toLowerCase(), sku: `${name}-${TAG}`, price, categoryId, deletedAt: null },
  });
  products.push(p.id);
  return p.id;
}

const viewer = (customerId: string) =>
  ({ kind: "customer", customerId, status: "APPROVED", priceAccess: true }) as CustomerViewer;
const cart = async (id: string) => (await cartSummaries([id])).get(id) ?? null;

let big = "", small = "", closed = "", cable = "", glass = "";

beforeAll(async () => {
  categoryId = (await prisma.category.create({ data: { name: TAG, slug: TAG.toLowerCase() } })).id;
  [cable, glass] = [await product("Cable", 10_000), await product("Glass", 2_500)];
  [big, small, closed] = [await shop("Big", 5), await shop("Small", 5), await shop("Closed", -5)];
});

afterAll(async () => {
  await prisma.cartItem.deleteMany({ where: { customerId: { in: customers } } });
  await prisma.accessGrant.deleteMany({ where: { customerId: { in: customers } } });
  await prisma.customer.deleteMany({ where: { id: { in: customers } } });
  await prisma.product.deleteMany({ where: { id: { in: products } } });
  await prisma.category.delete({ where: { id: categoryId } });
});

describe("a shop's cart on the team's screens", () => {
  it("follows every tap: add, change, remove, clear", async () => {
    expect(await cart(big)).toBeNull();
    await addToCart(viewer(big), { productId: cable, quantity: 20 });
    expect(await cart(big)).toMatchObject({ lines: 1, valuePaise: 200_000 });
    await addToCart(viewer(big), { productId: glass, quantity: 10 });
    await updateQuantity(viewer(big), { productId: cable, quantity: 30 });
    expect(await cart(big)).toMatchObject({ lines: 2, valuePaise: 325_000 });
    await removeItem(big, { productId: glass });
    expect(await cart(big)).toMatchObject({ lines: 1, valuePaise: 300_000 });
    await addToCart(viewer(small), { productId: glass, quantity: 4 });
    await clearCart(small);
    expect(await cart(small)).toBeNull();
  });

  it("Carts waiting: only shops that can order now, biggest first, and the total adds up", async () => {
    const before = await getCartsWaiting();
    await addToCart(viewer(small), { productId: glass, quantity: 4 });
    await prisma.cartItem.create({ data: { customerId: closed, productId: cable, variantId: null, quantity: 50 } });
    await refreshShopSummaries([closed]);
    const page = await getAccessBoardPage({ view: "carts", search: TAG });
    expect(page.rows.map((r) => r.customerId)).toEqual([big, small]);
    expect(page.rows[0].cart).toMatchObject({ valuePaise: 300_000, lines: 1 });
    const after = await getCartsWaiting();
    expect(after).toEqual({ shops: before.shops + 1, valuePaise: before.valuePaise + 10_000 });
    expect(await cart(closed)).toMatchObject({ valuePaise: 500_000 }); // still shown on its own row
  });

  it("the profile lists the lines, and its total is the same number", async () => {
    await addToCart(viewer(big), { productId: glass, quantity: 2 });
    await prisma.product.update({ where: { id: glass }, data: { status: "INACTIVE" } });
    await refreshShopSummaries([big, small]);
    const lines = await listCartLines(big);
    expect(lines.map((l) => [l.name, l.quantity, l.problem])).toEqual([
      [`Cable ${TAG}`, 30, null],
      [`Glass ${TAG}`, 2, "No longer sold"],
    ]);
    const buyable = lines.filter((l) => l.problem === null).reduce((n, l) => n + l.valuePaise, 0);
    expect((await cart(big))?.valuePaise).toBe(buyable);
    expect(await cart(small)).toBeNull(); // nothing left to buy
  });
});
