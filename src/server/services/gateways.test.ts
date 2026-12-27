import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/server/db";
import { hashPassword } from "@/server/auth/password";
import { placeOrder, priceCartForCustomer } from "./orders";
import { createBillingGroup } from "./billing-groups";
import { getCart } from "./cart";
import { resetGatewayCache, gatewayContextForCustomer } from "./gateways";
import { requestAccess } from "./access";
import {
  assertCustomersInScope,
  customerInScope,
  customerScopeWhere,
  OutOfScopeError,
} from "@/server/auth/gateway-scope";
import { toPricedProduct } from "@/server/dto/product";
import type { CustomerViewer } from "@/server/types/viewer";

/**
 * Gateways (Faridabad) end to end against the local MongoDB: a shop of a
 * gateway is priced by its rules in the cart AND the order, gets no delivery
 * charge, no billing-group discount and no coupon, and the order freezes the
 * gateway. A main-site shop in the same store is untouched. Also covers admin
 * scope and sign-up placement.
 */

const customerIds = new Set<string>();
const productIds = new Set<string>();
const brandIds = new Set<string>();
const groupIds = new Set<string>();
const gatewayIds = new Set<string>();
const adminIds = new Set<string>();

const tag = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();

async function categoryId(): Promise<string> {
  const c = await prisma.category.findFirst({ select: { id: true } });
  if (!c) throw new Error("seed missing: no category");
  return c.id;
}

async function makeGateway(brandId: string): Promise<string> {
  const t = tag().toLowerCase();
  const g = await prisma.gateway.create({
    data: {
      slug: `t${t}`.slice(0, 20),
      name: "Faridabad test",
      host: `fbd-${t}.example.test`,
      localCities: ["Faridabad", "Palwal", "Ballabgarh"],
      entryCodes: [{ id: "v", code: "V" }],
      priceRules: [{ id: "boat", scope: "brand", targetId: brandId, kind: "pct", value: 5 }],
      roundToRupees: 1,
      deliveryCharge: false,
      billingGroups: false,
      coupons: false,
      priceOffers: false,
    },
    select: { id: true },
  });
  gatewayIds.add(g.id);
  resetGatewayCache();
  return g.id;
}

async function makeCustomer(gatewayId: string | null, city: string | null = null): Promise<string> {
  const phone = `+918${String((Date.now() + Math.floor(Math.random() * 1e6)) % 1_000_000_000).padStart(9, "0")}`;
  const c = await prisma.customer.create({
    data: {
      businessName: "Gateway Biz",
      contactName: "Gateway Test",
      phone,
      city,
      passwordHash: await hashPassword("password1234"),
      status: "APPROVED",
      ...(gatewayId ? { gatewayId } : {}),
    },
    select: { id: true },
  });
  customerIds.add(c.id);
  await prisma.accessGrant.create({
    data: { customerId: c.id, grantedBy: "test", revokedAt: null, expiresAt: new Date(Date.now() + 86_400_000) },
  });
  return c.id;
}

async function makeBrand(): Promise<string> {
  const t = tag();
  const b = await prisma.brand.create({ data: { name: `Boatish ${t}`, slug: `boatish-${t.toLowerCase()}` }, select: { id: true } });
  brandIds.add(b.id);
  return b.id;
}

async function makeProduct(price: number, brandId: string | null): Promise<string> {
  const sku = `GW-${tag()}`;
  const p = await prisma.product.create({
    data: {
      categoryId: await categoryId(),
      name: `Gateway Widget ${sku}`,
      slug: `gateway-widget-${sku.toLowerCase()}`,
      sku,
      price,
      mrp: price * 2,
      brandId,
      stockStatus: "IN_STOCK",
      status: "ACTIVE",
      deletedAt: null,
    },
    select: { id: true },
  });
  productIds.add(p.id);
  return p.id;
}

// The store's own delivery settings, put back after the suite.
let savedDelivery: unknown = null;
let savedShipping: unknown = null;

beforeAll(async () => {
  await categoryId();
  const row = await prisma.storeSettings.findUnique({ where: { key: "default" }, select: { deliveryRules: true, shipping: true } });
  savedDelivery = row?.deliveryRules ?? null;
  savedShipping = row?.shipping ?? null;
  // These cases are about prices and switches, not the courier-details step.
  await prisma.storeSettings.updateMany({ where: { key: "default" }, data: { shipping: { enabled: false } } });
  await prisma.storeSettings.upsert({
    where: { key: "default" },
    create: {
      key: "default",
      minOrderValuePaise: null,
      deliveryRules: { enabled: true, rules: [{ kind: "minCharge", minChargePaise: 250_00 }], note: null },
    },
    update: {
      minOrderValuePaise: null,
      deliveryRules: { enabled: true, rules: [{ kind: "minCharge", minChargePaise: 250_00 }], note: null },
    },
  });
});

afterAll(async () => {
  await prisma.storeSettings.update({
    where: { key: "default" },
    data: { deliveryRules: (savedDelivery ?? null) as never, shipping: (savedShipping ?? null) as never },
  });
});

afterEach(async () => {
  const cids = [...customerIds];
  customerIds.clear();
  if (cids.length) {
    await prisma.order.deleteMany({ where: { customerId: { in: cids } } });
    await prisma.cartItem.deleteMany({ where: { customerId: { in: cids } } });
    await prisma.accessGrant.deleteMany({ where: { customerId: { in: cids } } });
    await prisma.accessRequest.deleteMany({ where: { customerId: { in: cids } } });
    await prisma.customer.deleteMany({ where: { id: { in: cids } } });
  }
  await prisma.notification.deleteMany({ where: { type: { in: ["order.placed", "access_request"] } } });
  const pids = [...productIds];
  productIds.clear();
  if (pids.length) {
    await prisma.cartItem.deleteMany({ where: { productId: { in: pids } } });
    await prisma.product.deleteMany({ where: { id: { in: pids } } });
  }
  const gids = [...groupIds];
  groupIds.clear();
  if (gids.length) await prisma.billingGroup.deleteMany({ where: { id: { in: gids } } });
  const bids = [...brandIds];
  brandIds.clear();
  if (bids.length) await prisma.brand.deleteMany({ where: { id: { in: bids } } });
  const aids = [...adminIds];
  adminIds.clear();
  if (aids.length) await prisma.admin.deleteMany({ where: { id: { in: aids } } });
  const gwids = [...gatewayIds];
  gatewayIds.clear();
  if (gwids.length) await prisma.gateway.deleteMany({ where: { id: { in: gwids } } });
  resetGatewayCache();
});

describe("gateway pricing and switches", () => {
  async function setup() {
    const boat = await makeBrand();
    const gatewayId = await makeGateway(boat);
    // A 4% dealer group on the same brand: must not apply on the gateway.
    const group = await createBillingGroup({
      name: `Dealer ${tag()}`,
      code: `D${tag().slice(0, 4)}`,
      color: "blue",
      active: true,
      sortOrder: 0,
      matcher: { kind: "brands", brandIds: [boat] },
      rules: [{ kind: "tieredPercent", tiers: [{ fromPaise: 0, percentBps: 400 }] }],
      separateBill: true,
      couponStacking: true,
      notes: null,
    });
    groupIds.add(group.id);
    const boatProduct = await makeProduct(410_00, boat); // ₹410 → ₹430.50 → ₹431
    const otherProduct = await makeProduct(1_000_00, null); // keeps ₹1,000
    return { boat, gatewayId, boatProduct, otherProduct };
  }

  it("prices a gateway shop's cart and order by its rules, with no delivery, groups or coupons", async () => {
    const { gatewayId, boatProduct, otherProduct } = await setup();
    const shop = await makeCustomer(gatewayId);
    await prisma.cartItem.createMany({
      data: [
        { customerId: shop, productId: boatProduct, quantity: 10 },
        { customerId: shop, productId: otherProduct, quantity: 1 },
      ],
    });

    const priced = await priceCartForCustomer(shop);
    expect(priced.gatewayId).toBe(gatewayId);
    const unit = new Map(priced.lines.map((l) => [l.productId, l.unitPricePaise]));
    expect(unit.get(boatProduct)).toBe(431_00);
    expect(unit.get(otherProduct)).toBe(1_000_00);
    expect(priced.subtotalPaise).toBe(10 * 431_00 + 1_000_00);
    expect(priced.billing.groupDiscountPaise).toBe(0);

    // The cart screen shows the same numbers.
    const ctx = await gatewayContextForCustomer(shop);
    const viewer: CustomerViewer = {
      kind: "customer",
      customerId: shop,
      status: "APPROVED",
      priceAccess: true,
      gatewayId,
      pricing: ctx.pricing,
      switches: ctx.switches,
    };
    const cart = await getCart(viewer);
    expect(cart.subtotalPaise).toBe(10 * 431_00 + 1_000_00);
    expect(cart.billing?.groupDiscountPaise ?? 0).toBe(0);

    // A coupon is refused outright on a gateway with coupons off.
    const refused = await placeOrder(shop, { couponCode: "ANYCODE" });
    expect(refused.ok).toBe(false);

    const result = await placeOrder(shop, {});
    expect(result.ok, JSON.stringify(result)).toBe(true);
    if (!result.ok) return;
    const row = await prisma.order.findUnique({ where: { id: result.order.id } });
    expect(row!.gatewayId).toBe(gatewayId);
    expect(row!.subtotalPaise).toBe(10 * 431_00 + 1_000_00);
    expect(row!.deliveryChargePaise ?? 0).toBe(0);
    expect(row!.groupDiscountPaise ?? 0).toBe(0);
  });

  it("leaves a main-site shop untouched: normal rates, delivery and the 4% group", async () => {
    const { boatProduct } = await setup();
    const shop = await makeCustomer(null);
    await prisma.cartItem.create({ data: { customerId: shop, productId: boatProduct, quantity: 10 } });
    const priced = await priceCartForCustomer(shop);
    expect(priced.gatewayId).toBeNull();
    expect(priced.lines[0]!.unitPricePaise).toBe(410_00);
    expect(priced.billing.groupDiscountPaise).toBe(Math.round(4_100_00 * 0.04));
    const result = await placeOrder(shop, {});
    expect(result.ok, JSON.stringify(result)).toBe(true);
    if (!result.ok) return;
    const row = await prisma.order.findUnique({ where: { id: result.order.id } });
    expect(row!.gatewayId ?? null).toBeNull();
    expect(row!.deliveryChargePaise).toBe(250_00);
  });

  it("shows the same gateway price on the product card as in the cart", async () => {
    const { gatewayId, boatProduct } = await setup();
    const shop = await makeCustomer(gatewayId);
    const ctx = await gatewayContextForCustomer(shop);
    const row = await prisma.product.findUniqueOrThrow({
      where: { id: boatProduct },
      include: { brandRef: { select: { id: true, name: true, slug: true } }, variants: true },
    });
    const card = toPricedProduct(row as never, { effective: null, pricing: ctx.pricing });
    expect(card.price).toBe(431_00);
    // MRP moves by the same 5% (₹820 → ₹861), so "x% off" stays honest.
    expect(card.mrp).toBe(861_00);
  });
});

describe("admin gateway scope", () => {
  it("limits a scoped admin to its gateway's shops", async () => {
    const boat = await makeBrand();
    const gatewayId = await makeGateway(boat);
    const local = await makeCustomer(gatewayId);
    const main = await makeCustomer(null);
    const scoped = { kind: "admin" as const, adminId: "a".repeat(24), name: "Vivek", roleId: null, permissions: [], gatewayIds: [gatewayId] };
    const owner = { kind: "admin" as const, adminId: "b".repeat(24), name: "Owner", roleId: null, permissions: ["*"], gatewayIds: [] };

    expect(await customerInScope(scoped, local)).toBe(true);
    expect(await customerInScope(scoped, main)).toBe(false);
    expect(await customerInScope(owner, main)).toBe(true);
    await expect(assertCustomersInScope(scoped, [local, main])).rejects.toBeInstanceOf(OutOfScopeError);
    await expect(assertCustomersInScope(scoped, [local])).resolves.toBeUndefined();

    const visible = await prisma.customer.findMany({
      where: { AND: [customerScopeWhere(scoped), { id: { in: [local, main] } }] },
      select: { id: true },
    });
    expect(visible.map((v) => v.id)).toEqual([local]);
    // The owner's "Main site" pick finds shops with no gatewayId field at all.
    const mainOnly = await prisma.customer.findMany({
      where: { AND: [customerScopeWhere(owner, "main"), { id: { in: [local, main] } }] },
      select: { id: true },
    });
    expect(mainOnly.map((v) => v.id)).toEqual([main]);
  });
});

describe("sign-up placement", () => {
  it("files a new shop under the gateway and the code owner it came through", async () => {
    const boat = await makeBrand();
    const gatewayId = await makeGateway(boat);
    const admin = await prisma.admin.create({
      data: { email: `vivek-${tag().toLowerCase()}@test.local`, name: "Vivek", passwordHash: "x" },
      select: { id: true },
    });
    adminIds.add(admin.id);
    const phone = `+917${String(Date.now() % 1_000_000_000).padStart(9, "0")}`;
    const res = await requestAccess(
      {
        businessName: "Local Shop",
        contactName: "Owner",
        phone,
        password: "password1234",
        city: "Faridabad",
      } as Parameters<typeof requestAccess>[0],
      "t",
      "203.0.113.77",
      "google",
      { gatewayId, handledByAdminId: admin.id },
    );
    expect(res.ok, JSON.stringify(res)).toBe(true);
    if (!res.ok) return;
    customerIds.add(res.customerId);
    const row = await prisma.customer.findUnique({ where: { id: res.customerId }, select: { gatewayId: true, handledByAdminId: true } });
    expect(row).toEqual({ gatewayId, handledByAdminId: admin.id });
  });
});
