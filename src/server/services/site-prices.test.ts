import { afterAll, describe, expect, it } from "vitest";
import { prisma } from "@/server/db";
import type { GatewayPriceRule } from "@/lib/gateway/config";
import { gatewayUnitPaise } from "@/lib/gateway/pricing";
import { pricingOf, resetGatewayCache, saveGateway, loadGatewayForEdit, gatewayById } from "./gateways";
import {
  applySitePriceEntries,
  coverageFrom,
  getSiteCoverage,
  getSitePricesForProduct,
  loadSitePriceSheetRows,
  setSitePrices,
  SitePriceError,
  sitePriceProblem,
} from "./site-prices";
import { planSitePriceImport, applySitePricePlan, readSiteCell, scanSiteColumns } from "./site-price-import";

/**
 * Hand-set site prices (Faridabad, 29 Dec): the pure rule edits, then the
 * real write path against the local MongoDB — set, remove, keep every other
 * rule, variant vs product, the coverage count, and the Excel import.
 */

const P = "aaaaaaaaaaaaaaaaaaaaaaaa";
const P2 = "bbbbbbbbbbbbbbbbbbbbbbbb";
const V = "cccccccccccccccccccccccc";
const BRAND = "dddddddddddddddddddddddd";

const brandRule: GatewayPriceRule = { id: "boat", scope: "brand", targetId: BRAND, kind: "pct", value: 7.5 };

describe("applySitePriceEntries (pure)", () => {
  it("sets, replaces and removes only the targeted prices", () => {
    const first = applySitePriceEntries([brandRule], [{ productId: P, pricePaise: 96000 }]);
    expect(first.set).toBe(1);
    expect(first.rules).toEqual([brandRule, { id: `sp-${P}`, scope: "product", targetId: P, kind: "fixed", value: 96000 }]);

    const again = applySitePriceEntries(first.rules, [{ productId: P, pricePaise: 95000 }]);
    expect(again.rules.filter((r) => r.targetId === P)).toHaveLength(1);
    expect(again.rules.find((r) => r.targetId === P)!.value).toBe(95000);

    const removed = applySitePriceEntries(again.rules, [{ productId: P, pricePaise: null }]);
    expect(removed.removed).toBe(1);
    expect(removed.rules).toEqual([brandRule]);
  });

  it("variant entries target the variant, not the product", () => {
    const r = applySitePriceEntries([], [{ productId: P, variantId: V, pricePaise: 50000 }]);
    expect(r.rules[0]).toMatchObject({ scope: "variant", targetId: V, kind: "fixed", value: 50000 });
  });

  it("removing keeps a percent rule on the same product; setting replaces it", () => {
    const pct: GatewayPriceRule = { id: "x", scope: "product", targetId: P, kind: "pct", value: 3 };
    expect(applySitePriceEntries([pct], [{ productId: P, pricePaise: null }]).rules).toEqual([pct]);
    const set = applySitePriceEntries([pct], [{ productId: P, pricePaise: 1000 }]).rules;
    expect(set).toHaveLength(1);
    expect(set[0].kind).toBe("fixed");
  });

  it("the last entry for one target wins", () => {
    const r = applySitePriceEntries([], [
      { productId: P, pricePaise: 1000 },
      { productId: P, pricePaise: 2000 },
    ]);
    expect(r.rules).toHaveLength(1);
    expect(r.rules[0].value).toBe(2000);
  });

  it("a hand-set price beats the brand rule in the pricing engine", () => {
    const rules = applySitePriceEntries([brandRule], [{ productId: P, pricePaise: 96000 }]).rules;
    const pricing = { gatewayId: "g", rules, roundToRupees: 1 };
    expect(gatewayUnitPaise(90000, { productId: P, brandId: BRAND }, pricing)).toBe(96000);
    expect(gatewayUnitPaise(90000, { productId: P2, brandId: BRAND }, pricing)).toBe(96800);
  });

  it("rejects zero, negative, fractional and absurd prices", () => {
    expect(sitePriceProblem(null)).toBeNull();
    expect(sitePriceProblem(96000)).toBeNull();
    expect(sitePriceProblem(0)).toMatch(/more than/);
    expect(sitePriceProblem(-5)).toMatch(/more than/);
    expect(sitePriceProblem(10.5)).toMatch(/whole/);
    expect(sitePriceProblem(1e15)).toMatch(/too high/);
  });
});

describe("coverageFrom (pure)", () => {
  it("counts plain products and fully-priced variant products", () => {
    const rules = applySitePriceEntries([], [
      { productId: P, pricePaise: 100 },
      { productId: P2, variantId: V, pricePaise: 100 },
    ]).rules;
    const products = [
      { id: P, hasVariants: false },
      { id: P2, hasVariants: true },
      { id: "eeeeeeeeeeeeeeeeeeeeeeee", hasVariants: false },
      { id: "ffffffffffffffffffffffff", hasVariants: true }, // no active variant: not counted
    ];
    const variants = [
      { id: V, productId: P2 },
      { id: "999999999999999999999999", productId: P2 },
    ];
    const c = coverageFrom(rules, products, variants);
    expect(c.total).toBe(3);
    expect(c.priced).toBe(1);
    expect(c.missingProductIds.sort()).toEqual([P2, "eeeeeeeeeeeeeeeeeeeeeeee"].sort());
  });
});

describe("site-price import cells and columns (pure)", () => {
  it("reads empty, dash, zero, rupees and junk", () => {
    expect(readSiteCell("")).toEqual({ kind: "skip" });
    expect(readSiteCell("  ")).toEqual({ kind: "skip" });
    expect(readSiteCell("-")).toEqual({ kind: "remove" });
    expect(readSiteCell("0")).toEqual({ kind: "remove" });
    expect(readSiteCell("960")).toEqual({ kind: "set", paise: 96000 });
    expect(readSiteCell("₹1,250")).toEqual({ kind: "set", paise: 125000 });
    expect(readSiteCell("abc").kind).toBe("bad");
  });

  it("finds site columns by name or short key; reports look-alikes", () => {
    const sites = [{ id: "g1", name: "Faridabad", slug: "fbd" }];
    const scan = scanSiteColumns(
      ["SKU", "Price (₹)", "Faridabad price", "FBD Price (₹)", "Dealer price", "Main price ₹ (reference)"],
      ["SKU", "Price (₹)"],
      sites,
    );
    expect(scan.columns).toEqual([{ header: "Faridabad price", gatewayId: "g1", siteName: "Faridabad" }]);
    // A second column for the same site is not silently merged.
    expect(scan.unknown).toEqual(["FBD Price (₹)", "Dealer price"]);
  });
});

/* ------------------------------------------------------------------ */
/* Against the local database                                          */
/* ------------------------------------------------------------------ */

const made = { gateways: new Set<string>(), products: new Set<string>() };
const tag = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();

async function categoryId(): Promise<string> {
  const c = await prisma.category.findFirst({ select: { id: true } });
  if (!c) throw new Error("seed missing: no category");
  return c.id;
}

async function makeSite(name: string, rules: GatewayPriceRule[] = []): Promise<string> {
  const t = tag().toLowerCase();
  const g = await prisma.gateway.create({
    data: { slug: `sp${t}`.slice(0, 20), name, host: `sp-${t}.example.test`, priceRules: rules, roundToRupees: 1 },
    select: { id: true },
  });
  made.gateways.add(g.id);
  resetGatewayCache();
  return g.id;
}

async function makeProduct(price: number, withVariants = false): Promise<{ id: string; sku: string; variantIds: string[]; variantSkus: string[] }> {
  const sku = `SP-${tag()}`;
  const p = await prisma.product.create({
    data: {
      categoryId: await categoryId(),
      name: `Site Price Widget ${sku}`,
      slug: `site-price-widget-${sku.toLowerCase()}`,
      sku,
      price,
      stockStatus: "IN_STOCK",
      status: "ACTIVE",
      deletedAt: null,
      hasVariants: withVariants,
    },
    select: { id: true },
  });
  made.products.add(p.id);
  const variantIds: string[] = [];
  const variantSkus: string[] = [];
  if (withVariants) {
    for (const cap of ["64GB", "128GB"]) {
      const v = await prisma.productVariant.create({
        data: { productId: p.id, sku: `${sku}-${cap}`, optionValues: { Capacity: cap }, price, status: "ACTIVE" },
        select: { id: true, sku: true },
      });
      variantIds.push(v.id);
      variantSkus.push(v.sku);
    }
  }
  return { id: p.id, sku, variantIds, variantSkus };
}

afterAll(async () => {
  await prisma.productVariant.deleteMany({ where: { productId: { in: [...made.products] } } });
  await prisma.product.deleteMany({ where: { id: { in: [...made.products] } } });
  await prisma.gateway.deleteMany({ where: { id: { in: [...made.gateways] } } });
  resetGatewayCache();
});

describe("setSitePrices (database)", () => {
  it("sets and removes a product price and keeps the other rules", async () => {
    const other: GatewayPriceRule = { id: "all5", scope: "all", kind: "pct", value: 5 };
    const site = await makeSite("Site A", [other]);
    const p = await makeProduct(90000);

    expect(await setSitePrices(site, [{ productId: p.id, pricePaise: 96000 }])).toEqual({ set: 1, removed: 0 });
    const g = await gatewayById(site);
    expect(g!.priceRules).toHaveLength(2);
    expect(gatewayUnitPaise(90000, { productId: p.id }, pricingOf(g))).toBe(96000);

    const view = await getSitePricesForProduct(p.id);
    const mine = view.find((v) => v.gatewayId === site)!;
    expect(mine.productPricePaise).toBe(96000);

    expect(await setSitePrices(site, [{ productId: p.id, pricePaise: null }])).toEqual({ set: 0, removed: 1 });
    const after = await gatewayById(site);
    expect(after!.priceRules).toEqual([other]);
    const hint = (await getSitePricesForProduct(p.id)).find((v) => v.gatewayId === site)!.hint;
    expect(hint).toContain("₹945");
  });

  it("prices variants one by one and refuses one product-wide price", async () => {
    const site = await makeSite("Site B");
    const p = await makeProduct(50000, true);
    await expect(setSitePrices(site, [{ productId: p.id, pricePaise: 55000 }])).rejects.toBeInstanceOf(SitePriceError);
    await setSitePrices(site, [{ productId: p.id, variantId: p.variantIds[0], pricePaise: 55000 }]);

    let cov = await getSiteCoverage(site);
    expect(cov!.missingProductIds).toContain(p.id); // one variant still unpriced
    await setSitePrices(site, [{ productId: p.id, variantId: p.variantIds[1], pricePaise: 65000 }]);
    cov = await getSiteCoverage(site);
    expect(cov!.missingProductIds).not.toContain(p.id);

    const sheet = await loadSitePriceSheetRows(site, false);
    const rows = sheet!.rows.filter((r) => r.sku.startsWith(p.sku));
    expect(rows.map((r) => r.sitePricePaise)).toEqual([55000, 65000]);
    const missingOnly = await loadSitePriceSheetRows(site, true);
    expect(missingOnly!.rows.some((r) => r.sku.startsWith(p.sku))).toBe(false);
  });

  it("refuses a variant of another product and bad prices, writing nothing", async () => {
    const site = await makeSite("Site C");
    const a = await makeProduct(1000);
    const b = await makeProduct(1000, true);
    await expect(setSitePrices(site, [{ productId: a.id, variantId: b.variantIds[0], pricePaise: 100 }])).rejects.toBeInstanceOf(SitePriceError);
    await expect(setSitePrices(site, [{ productId: a.id, pricePaise: 0 }])).rejects.toBeInstanceOf(SitePriceError);
    const g = await prisma.gateway.findUnique({ where: { id: site }, select: { priceRules: true } });
    expect(g!.priceRules).toEqual([]);
  });

  it("two saves at once both land (no lost update)", async () => {
    const site = await makeSite("Site D");
    const a = await makeProduct(1000);
    const b = await makeProduct(1000);
    await Promise.all([
      setSitePrices(site, [{ productId: a.id, pricePaise: 1100 }]),
      setSitePrices(site, [{ productId: b.id, pricePaise: 1200 }]),
    ]);
    const g = await prisma.gateway.findUnique({ where: { id: site }, select: { priceRules: true } });
    expect((g!.priceRules as GatewayPriceRule[]).map((r) => r.value).sort()).toEqual([1100, 1200]);
  });

  it("the site form never shows or drops hand-set prices", async () => {
    const site = await makeSite("Site E", [brandRule]);
    const p = await makeProduct(1000);
    await setSitePrices(site, [{ productId: p.id, pricePaise: 1500 }]);
    const edit = await loadGatewayForEdit(site);
    expect(edit.rules).toHaveLength(1);
    expect(edit.sitePriceCount).toBe(1);
    const row = await prisma.gateway.findUniqueOrThrow({ where: { id: site } });
    await saveGateway(site, {
      name: row.name,
      slug: row.slug,
      host: row.host,
      isActive: true,
      badgeLabel: "Local",
      notice: "",
      welcome: "",
      localCities: [],
      entryCodes: [],
      priceRules: [],
      roundToRupees: 1,
      deliveryCharge: false,
      billingGroups: false,
      coupons: false,
      priceOffers: false,
      courierDetails: false,
      defaultAccessDays: 30,
      teamAdminIds: [],
    } as never);
    const g = await prisma.gateway.findUnique({ where: { id: site }, select: { priceRules: true } });
    // The brand rule was removed on the form; the hand-set price stayed.
    expect(g!.priceRules).toEqual([{ id: `sp-${p.id}`, scope: "product", targetId: p.id, kind: "fixed", value: 1500 }]);
  });
});

describe("site-price import (database)", () => {
  it("sets by product and variant SKU, removes with '-', skips empty, reports problems", async () => {
    const name = `Imp${tag()}`;
    const site = await makeSite(name);
    const plain = await makeProduct(90000);
    const plain2 = await makeProduct(80000);
    const vp = await makeProduct(50000, true);
    await setSitePrices(site, [{ productId: plain2.id, pricePaise: 85000 }]);

    const col = `${name} price`;
    const rows = [
      { SKU: plain.sku, [col]: "960" },
      { SKU: plain2.sku, [col]: "-" },
      { SKU: vp.variantSkus[0], [col]: "₹ 550" },
      { SKU: vp.variantSkus[1], [col]: "" },
      { SKU: vp.sku, [col]: "600" },
      { SKU: "NO-SUCH-SKU", [col]: "100" },
      { SKU: plain.sku.toLowerCase(), [col]: "abc" },
    ];
    const plan = await planSitePriceImport({ rows, headers: ["SKU", col], mapping: { sku: "SKU" } });
    expect(plan.perSite).toEqual([{ gatewayId: site, siteName: name, set: 2, removed: 1 }]);
    expect(plan.problems.map((p) => p.rowNumber)).toEqual([6, 7, 8]);

    const written = await applySitePricePlan(plan);
    expect(written).toEqual([{ gatewayId: site, siteName: name, set: 2, removed: 1 }]);
    const view = await getSitePricesForProduct(vp.id);
    const mine = view.find((v) => v.gatewayId === site)!;
    expect(mine.variants.map((v) => v.pricePaise)).toEqual([55000, null]);
    expect((await getSitePricesForProduct(plain.id)).find((v) => v.gatewayId === site)!.productPricePaise).toBe(96000);
    expect((await getSitePricesForProduct(plain2.id)).find((v) => v.gatewayId === site)!.productPricePaise).toBeNull();
  });

  it("an import with no site columns plans nothing", async () => {
    const plan = await planSitePriceImport({ rows: [{ SKU: "X", Name: "Y" }], headers: ["SKU", "Name"], mapping: { sku: "SKU", name: "Name" } });
    expect(plan.columns).toEqual([]);
    expect(plan.problems).toEqual([]);
  });
});
