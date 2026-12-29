import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/server/db";
import { hashPassword } from "@/server/auth/password";
import { placeOrder } from "./orders";
import { resetGatewayCache } from "./gateways";
import { buildCourierSlip, renderCourierSlip } from "./courier-slip";
import { DEFAULT_SHIPPING_SETTINGS, parseStoredShipping } from "@/lib/shipping";

/**
 * Courier details at checkout, end to end against the local MongoDB: with the
 * step on, an order needs valid details, freezes them on the order and saves
 * them on the shop; a site with the step off (Faridabad) and a store with it
 * off place orders as before. The courier slip renders from the order.
 */

const customerIds = new Set<string>();
const productIds = new Set<string>();
const gatewayIds = new Set<string>();
const tag = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();

const details = {
  shopName: "Sharma Mobiles",
  customerName: "Ravi Sharma",
  address: "Shop 12, Main Bazaar, Sector 15",
  landmark: "Near SBI",
  city: "Jaipur",
  state: "Rajasthan",
  pin: "302001",
  mobile: "9876543210",
  altMobile: "9811112222",
  courier: "DTDC",
  courierOther: "",
};

async function categoryId(): Promise<string> {
  const c = await prisma.category.findFirst({ select: { id: true } });
  if (!c) throw new Error("seed missing: no category");
  return c.id;
}

async function makeShop(gatewayId: string | null = null): Promise<string> {
  const phone = `+917${String((Date.now() + Math.floor(Math.random() * 1e6)) % 1_000_000_000).padStart(9, "0")}`;
  const c = await prisma.customer.create({
    data: {
      businessName: "Courier Biz",
      contactName: "Courier Test",
      phone,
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
  const sku = `CR-${tag()}`;
  const p = await prisma.product.create({
    data: {
      categoryId: await categoryId(),
      name: `Courier Widget ${sku}`,
      slug: `courier-widget-${sku.toLowerCase()}`,
      sku,
      price: 500,
      mrp: 900,
      stockStatus: "IN_STOCK",
      status: "ACTIVE",
      deletedAt: null,
    },
    select: { id: true },
  });
  productIds.add(p.id);
  await prisma.cartItem.create({ data: { customerId: c.id, productId: p.id, quantity: 3 } });
  return c.id;
}

async function setShipping(enabled: boolean, required?: Partial<typeof DEFAULT_SHIPPING_SETTINGS.required>) {
  const shipping = {
    ...DEFAULT_SHIPPING_SETTINGS,
    enabled,
    senderName: "The Memory Deals",
    senderPhone: "9999999999",
    required: { ...DEFAULT_SHIPPING_SETTINGS.required, ...required },
  };
  await prisma.storeSettings.upsert({
    where: { key: "default" },
    create: { key: "default", shipping },
    update: { shipping },
  });
}

let saved: { shipping: unknown; minOrderValuePaise: number | null; deliveryRules: unknown } | null = null;

beforeAll(async () => {
  const row = await prisma.storeSettings.findUnique({
    where: { key: "default" },
    select: { shipping: true, minOrderValuePaise: true, deliveryRules: true },
  });
  saved = row ? { shipping: row.shipping, minOrderValuePaise: row.minOrderValuePaise, deliveryRules: row.deliveryRules } : null;
  await prisma.storeSettings.upsert({
    where: { key: "default" },
    create: { key: "default", minOrderValuePaise: null },
    update: { minOrderValuePaise: null, deliveryRules: { enabled: false, rules: [], note: null } },
  });
});

afterAll(async () => {
  await prisma.storeSettings.update({
    where: { key: "default" },
    data: {
      shipping: (saved?.shipping ?? null) as never,
      minOrderValuePaise: saved?.minOrderValuePaise ?? null,
      deliveryRules: (saved?.deliveryRules ?? null) as never,
    },
  });
});

afterEach(async () => {
  const cids = [...customerIds];
  customerIds.clear();
  if (cids.length) {
    await prisma.order.deleteMany({ where: { customerId: { in: cids } } });
    await prisma.cartItem.deleteMany({ where: { customerId: { in: cids } } });
    await prisma.accessGrant.deleteMany({ where: { customerId: { in: cids } } });
    await prisma.customer.deleteMany({ where: { id: { in: cids } } });
  }
  await prisma.notification.deleteMany({ where: { type: "order.placed" } });
  const pids = [...productIds];
  productIds.clear();
  if (pids.length) await prisma.product.deleteMany({ where: { id: { in: pids } } });
  const gw = [...gatewayIds];
  gatewayIds.clear();
  if (gw.length) await prisma.gateway.deleteMany({ where: { id: { in: gw } } });
  resetGatewayCache();
});

describe("courier details at checkout", () => {
  it("refuses an order without details when the step is on", async () => {
    await setShipping(true);
    const shop = await makeShop();
    const r = await placeOrder(shop, {});
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error).toBe("shipping");
      expect(r.message).toBe("Please fill in the delivery details.");
    }
    // Cart untouched — nothing was placed.
    expect(await prisma.cartItem.count({ where: { customerId: shop } })).toBe(1);
  });

  it("takes any courier preference, or none when the team switched it to optional", async () => {
    await setShipping(true);
    const shop = await makeShop();
    const r = await placeOrder(shop, { shipping: { ...details, courier: "Gati" } });
    expect(r.ok).toBe(true);
    await setShipping(true, { courier: false });
    const shop2 = await makeShop();
    const r2 = await placeOrder(shop2, { shipping: { ...details, courier: "" } });
    expect(r2.ok).toBe(true);
  });

  it("refuses a missing required field by name, and no order is made (Neeraj, 29 Dec)", async () => {
    await setShipping(true);
    for (const [field, label] of [
      ["landmark", "Landmark"],
      ["altMobile", "Alternate mobile"],
      ["courier", "Courier preference"],
    ] as const) {
      const shop = await makeShop();
      const r = await placeOrder(shop, { shipping: { ...details, [field]: "" } });
      expect(r.ok).toBe(false);
      if (r.ok) continue;
      expect(r.error).toBe("shipping");
      expect(r.message).toBe(`${label} is required.`);
      expect(await prisma.order.count({ where: { customerId: shop } })).toBe(0);
    }
  });

  it("refuses an alternate mobile that is the same as the mobile", async () => {
    await setShipping(true);
    const shop = await makeShop();
    const r = await placeOrder(shop, { shipping: { ...details, altMobile: details.mobile } });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toMatch(/different number/);
  });

  it("places without landmark / alternate mobile / courier when all three are switched off", async () => {
    await setShipping(true, { landmark: false, altMobile: false, courier: false });
    const shop = await makeShop();
    const r = await placeOrder(shop, { shipping: { ...details, landmark: "", altMobile: "", courier: "" } });
    expect(r.ok).toBe(true);
  });

  it("still refuses an address without a valid PIN", async () => {
    await setShipping(true);
    const shop = await makeShop();
    const r = await placeOrder(shop, { shipping: { ...details, pin: "12" } });
    expect(r.ok).toBe(false);
  });

  it("freezes the details on the order and saves them on the shop", async () => {
    await setShipping(true);
    const shop = await makeShop();
    const r = await placeOrder(shop, { shipping: { ...details, mobile: "+91 98765 43210" } });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const order = await prisma.order.findUniqueOrThrow({ where: { orderNumber: r.order.orderNumber } });
    expect(parseStoredShipping(order.shippingDetails)).toMatchObject({ city: "Jaipur", mobile: "9876543210", courier: "DTDC" });
    const c = await prisma.customer.findUniqueOrThrow({ where: { id: shop }, select: { shippingDetails: true } });
    expect(parseStoredShipping(c.shippingDetails)?.pin).toBe("302001");

    // The slip renders from the order.
    const slip = await buildCourierSlip(order.id, "label");
    expect(slip?.orderNumber).toBe(order.orderNumber);
    expect(Buffer.from(slip!.bytes).subarray(0, 5).toString()).toBe("%PDF-");
    const a4 = await buildCourierSlip(order.id, "A4");
    expect(a4?.bytes.length).toBeGreaterThan(500);
  });

  it("places as before when the store has the step off", async () => {
    await setShipping(false);
    const shop = await makeShop();
    const r = await placeOrder(shop, {});
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const order = await prisma.order.findUniqueOrThrow({ where: { orderNumber: r.order.orderNumber } });
    expect(order.shippingDetails).toBeNull();
    expect(await buildCourierSlip(order.id)).toBeNull();
  });

  it("skips the step for a site that does not ask for it (Faridabad)", async () => {
    await setShipping(true);
    const t = tag().toLowerCase();
    const g = await prisma.gateway.create({
      data: { slug: `c${t}`.slice(0, 20), name: "Local site", host: `local-${t}.example.test`, entryCodes: [], priceRules: [] },
      select: { id: true },
    });
    gatewayIds.add(g.id);
    resetGatewayCache();
    const shop = await makeShop(g.id);
    const r = await placeOrder(shop, {});
    expect(r.ok).toBe(true);
  });
});

describe("courier slip rendering", () => {
  it("prints long and non-Latin text without failing", async () => {
    const bytes = await renderCourierSlip({
      orderNumber: "TEST123",
      placedAt: new Date(),
      itemCount: 12,
      shipping: { ...details, address: `शॉप नं 5, ${"Very long street name ".repeat(12)}`, courier: "Other", courierOther: "Shree Maruti" },
      sender: { senderName: "", senderAddress: "", senderPhone: "" },
    });
    expect(Buffer.from(bytes).subarray(0, 5).toString()).toBe("%PDF-");
  });
});
