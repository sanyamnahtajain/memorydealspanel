import { prisma } from "@/server/db";
import { parsePriceRules, type GatewayPriceRule } from "@/lib/gateway/config";
import { gatewayUnitPaise, pickRule } from "@/lib/gateway/pricing";
import { formatPaise } from "@/lib/money";
import { isHandSetPrice, listGatewaysCached, resetGatewayCache, type GatewayRecord } from "@/server/services/gateways";

/**
 * Site prices: one hand-set price per product (or per variant) per site.
 *
 * Owner and Raghav, 29 Dec: Faridabad prices are set by hand, in round
 * figures, product by product. A site price is stored as a FIXED price rule
 * on the site (`Gateway.priceRules`, scope product/variant), so the single
 * pricing engine (`lib/gateway/pricing.ts`) keeps deciding every price the
 * shop sees — product page, cart, order, PDF — with no second code path.
 *
 * Rules:
 * - A plain product has one site price. A product with variants is priced per
 *   variant (variants can differ a lot, e.g. 64GB vs 128GB), never with one
 *   product-wide number.
 * - Setting a price replaces any other rule aimed at that same product or
 *   variant; removing it deletes only the fixed price, so brand / category
 *   percent rules take over again.
 * - Every other rule on the site is left exactly as it was.
 */

export class SitePriceError extends Error {}

/** One change. `pricePaise: null` removes that site price. */
export type SitePriceEntry = {
  productId: string;
  variantId?: string | null;
  pricePaise: number | null;
};

/** Highest price we accept, so a typo like 99999999 cannot reach a shop. */
export const MAX_SITE_PRICE_PAISE = 100_000_000 * 100;

const OBJECT_ID = /^[a-f0-9]{24}$/;

/** Stable id, so setting the same price twice never stacks two rules. */
export function sitePriceRuleId(scope: "product" | "variant", targetId: string): string {
  return `${scope === "product" ? "sp" : "sv"}-${targetId}`;
}

/** Whether a rule is a hand-set site price (what this module owns). */
export const isSitePriceRule = isHandSetPrice;

/** Fixed prices of one site, by product id and by variant id. */
export function sitePriceMaps(rules: GatewayPriceRule[]): { product: Map<string, number>; variant: Map<string, number> } {
  const product = new Map<string, number>();
  const variant = new Map<string, number>();
  for (const r of rules) {
    if (!isSitePriceRule(r)) continue;
    (r.scope === "product" ? product : variant).set(r.targetId!, Math.round(r.value));
  }
  return { product, variant };
}

/**
 * Pure: apply entries to a rule list. Returns the new list and what changed.
 * Never touches rules aimed at anything else.
 */
export function applySitePriceEntries(
  rules: GatewayPriceRule[],
  entries: SitePriceEntry[],
): { rules: GatewayPriceRule[]; set: number; removed: number } {
  // Last entry for a target wins (a sheet listing a SKU twice).
  const want = new Map<string, { scope: "product" | "variant"; targetId: string; pricePaise: number | null }>();
  for (const e of entries) {
    const scope = e.variantId ? "variant" : "product";
    const targetId = (e.variantId ?? e.productId)!;
    want.set(`${scope}:${targetId}`, { scope, targetId, pricePaise: e.pricePaise });
  }
  let set = 0;
  let removed = 0;
  const kept: GatewayPriceRule[] = [];
  for (const r of rules) {
    const w = r.targetId ? want.get(`${r.scope}:${r.targetId}`) : undefined;
    if (!w) {
      kept.push(r);
      continue;
    }
    if (w.pricePaise === null) {
      // Remove only the hand-set price; a percent rule on it stays.
      if (r.kind === "fixed") removed += 1;
      else kept.push(r);
    }
    // Setting a price: every same-target rule is replaced by the new one below.
  }
  for (const w of want.values()) {
    if (w.pricePaise === null) continue;
    kept.push({ id: sitePriceRuleId(w.scope, w.targetId), scope: w.scope, targetId: w.targetId, kind: "fixed", value: w.pricePaise });
    set += 1;
  }
  return { rules: kept, set, removed };
}

/** Check one entry's price; a readable reason, or null when fine. */
export function sitePriceProblem(pricePaise: number | null): string | null {
  if (pricePaise === null) return null;
  if (!Number.isFinite(pricePaise) || !Number.isInteger(pricePaise)) return "The price must be a whole number of paise.";
  if (pricePaise <= 0) return "The price must be more than ₹0. Leave it empty to remove the site price.";
  if (pricePaise > MAX_SITE_PRICE_PAISE) return "That price is too high. Check for an extra zero.";
  return null;
}

/**
 * Set or remove site prices on one site, in a single write. Validates every
 * product / variant first; nothing is written if any entry is wrong.
 */
export async function setSitePrices(
  gatewayId: string,
  entries: SitePriceEntry[],
): Promise<{ set: number; removed: number }> {
  if (!OBJECT_ID.test(gatewayId)) throw new SitePriceError("Unknown site.");
  if (entries.length === 0) return { set: 0, removed: 0 };

  for (const e of entries) {
    if (!OBJECT_ID.test(e.productId) || (e.variantId != null && !OBJECT_ID.test(e.variantId))) {
      throw new SitePriceError("Unknown product.");
    }
    const problem = sitePriceProblem(e.pricePaise);
    if (problem) throw new SitePriceError(problem);
  }

  const productIds = [...new Set(entries.map((e) => e.productId))];
  const variantIds = [...new Set(entries.filter((e) => e.variantId).map((e) => e.variantId!))];
  const [products, variants] = await Promise.all([
    prisma.product.findMany({ where: { id: { in: productIds } }, select: { id: true, name: true, hasVariants: true, deletedAt: true } }),
    variantIds.length
      ? prisma.productVariant.findMany({ where: { id: { in: variantIds } }, select: { id: true, productId: true } })
      : Promise.resolve([]),
  ]);
  const productById = new Map(products.map((p) => [p.id, p]));
  const variantById = new Map(variants.map((v) => [v.id, v]));
  for (const e of entries) {
    const p = productById.get(e.productId);
    if (!p || p.deletedAt) throw new SitePriceError("One of the products no longer exists.");
    if (e.variantId) {
      const v = variantById.get(e.variantId);
      if (!v || v.productId !== e.productId) throw new SitePriceError(`A variant of "${p.name}" no longer exists.`);
    } else if (p.hasVariants && e.pricePaise !== null) {
      throw new SitePriceError(`"${p.name}" has variants. Set the site price on each variant.`);
    }
  }

  // Optimistic write: if someone else saved this site in between, re-read and
  // apply again, so two admins saving at once never lose each other's prices.
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const row = await prisma.gateway.findUnique({ where: { id: gatewayId }, select: { priceRules: true, updatedAt: true } });
    if (!row) throw new SitePriceError("Unknown site.");
    const current = parsePriceRules(row.priceRules);
    const next = applySitePriceEntries(current, entries);
    const stored = parsePriceRules(next.rules);
    if (stored.length !== next.rules.length) throw new SitePriceError("One of the prices is not valid.");
    const res = await prisma.gateway.updateMany({
      where: { id: gatewayId, updatedAt: row.updatedAt },
      data: { priceRules: stored },
    });
    if (res.count === 1) {
      resetGatewayCache();
      return { set: next.set, removed: next.removed };
    }
  }
  throw new SitePriceError("This site was being saved by someone else at the same time. Please try again.");
}

/* ------------------------------------------------------------------ */
/* Reading                                                             */
/* ------------------------------------------------------------------ */

export type SitePriceView = {
  gatewayId: string;
  name: string;
  /** Hand-set price for a plain product (null = none). */
  productPricePaise: number | null;
  /** What the shop pays today without a hand-set price, in words. */
  hint: string;
  variants: Array<{ variantId: string; sku: string; label: string; pricePaise: number | null; hint: string }>;
};

/** Active sites, oldest first. */
export async function activeSites(): Promise<GatewayRecord[]> {
  return (await listGatewaysCached()).filter((g) => g.isActive);
}

/** Text for the price a shop sees when no hand-set price exists. */
function fallbackHint(
  g: GatewayRecord,
  basePaise: number,
  target: { productId: string; variantId?: string | null; brandId?: string | null; categoryId?: string | null },
): string {
  const rules = g.priceRules.filter((r) => !isSitePriceRule(r));
  const rule = pickRule(rules, target);
  const paise = gatewayUnitPaise(basePaise, target, { gatewayId: g.id, rules, roundToRupees: g.roundToRupees });
  if (!rule) return `Uses the main price ${formatPaise(paise)}`;
  if (rule.kind === "pct") {
    const sign = rule.value > 0 ? "+" : "";
    return `Uses ${formatPaise(paise)} (${sign}${rule.value}% ${rule.scope === "all" ? "on everything" : `${rule.scope} rule`})`;
  }
  return `Uses ${formatPaise(paise)}`;
}

function optionLabel(optionValues: unknown, sku: string): string {
  if (optionValues && typeof optionValues === "object" && !Array.isArray(optionValues)) {
    const parts = Object.values(optionValues as Record<string, unknown>).map((v) => String(v ?? "").trim()).filter(Boolean);
    if (parts.length) return parts.join(" / ");
  }
  return sku;
}

/** Every active site's price for one product (for the product edit page). */
export async function getSitePricesForProduct(productId: string): Promise<SitePriceView[]> {
  if (!OBJECT_ID.test(productId)) return [];
  const [sites, product] = await Promise.all([
    activeSites(),
    prisma.product.findUnique({
      where: { id: productId },
      select: {
        id: true,
        price: true,
        brandId: true,
        categoryId: true,
        hasVariants: true,
        variants: { select: { id: true, sku: true, price: true, optionValues: true, sortOrder: true }, orderBy: { sortOrder: "asc" } },
      },
    }),
  ]);
  if (!product || sites.length === 0) return [];
  return sites.map((g) => {
    const maps = sitePriceMaps(g.priceRules);
    const base = { productId: product.id, brandId: product.brandId, categoryId: product.categoryId };
    return {
      gatewayId: g.id,
      name: g.name,
      productPricePaise: maps.product.get(product.id) ?? null,
      hint: fallbackHint(g, product.price, base),
      variants: product.hasVariants
        ? product.variants.map((v) => ({
            variantId: v.id,
            sku: v.sku,
            label: optionLabel(v.optionValues, v.sku),
            pricePaise: maps.variant.get(v.id) ?? null,
            hint: fallbackHint(g, v.price, { ...base, variantId: v.id }),
          }))
        : [],
    };
  });
}

/* ------------------------------------------------------------------ */
/* Coverage: which products still have no price on a site              */
/* ------------------------------------------------------------------ */

export type SiteCoverage = {
  /** Active products counted. */
  total: number;
  /** Products with a hand-set price (all active variants priced, for variant products). */
  priced: number;
  missing: number;
  missingProductIds: string[];
};

/**
 * Counting rule: an ACTIVE, not-deleted product counts as priced when it has
 * a site price, or — for a product with variants — when every ACTIVE variant
 * has one. A variant product with no active variant is not counted at all.
 */
export function coverageFrom(
  rules: GatewayPriceRule[],
  products: Array<{ id: string; hasVariants: boolean }>,
  activeVariants: Array<{ id: string; productId: string }>,
): SiteCoverage {
  const maps = sitePriceMaps(rules);
  const variantsOf = new Map<string, string[]>();
  for (const v of activeVariants) {
    const list = variantsOf.get(v.productId);
    if (list) list.push(v.id);
    else variantsOf.set(v.productId, [v.id]);
  }
  let total = 0;
  const missingProductIds: string[] = [];
  for (const p of products) {
    if (p.hasVariants) {
      const vs = variantsOf.get(p.id) ?? [];
      if (vs.length === 0) continue;
      total += 1;
      if (!vs.every((id) => maps.variant.has(id))) missingProductIds.push(p.id);
    } else {
      total += 1;
      if (!maps.product.has(p.id)) missingProductIds.push(p.id);
    }
  }
  return { total, priced: total - missingProductIds.length, missing: missingProductIds.length, missingProductIds };
}

async function loadCatalogShape() {
  const products = await prisma.product.findMany({
    where: { deletedAt: null, status: "ACTIVE" },
    select: { id: true, hasVariants: true },
  });
  const variantProductIds = products.filter((p) => p.hasVariants).map((p) => p.id);
  const activeVariants = variantProductIds.length
    ? await prisma.productVariant.findMany({
        where: { productId: { in: variantProductIds }, status: "ACTIVE" },
        select: { id: true, productId: true },
      })
    : [];
  return { products, activeVariants };
}

/** Coverage of one site, read live (never cached: it drives a worklist). */
export async function getSiteCoverage(gatewayId: string): Promise<SiteCoverage | null> {
  if (!OBJECT_ID.test(gatewayId)) return null;
  const row = await prisma.gateway.findUnique({ where: { id: gatewayId }, select: { priceRules: true } });
  if (!row) return null;
  const { products, activeVariants } = await loadCatalogShape();
  return coverageFrom(parsePriceRules(row.priceRules), products, activeVariants);
}

/* ------------------------------------------------------------------ */
/* Excel worklist for one site                                         */
/* ------------------------------------------------------------------ */

/** Header of a site's price column in every sheet: "Faridabad price". */
export function sitePriceHeader(siteName: string): string {
  return `${siteName.trim()} price`;
}

export type SitePriceSheetRow = {
  sku: string;
  name: string;
  brand: string;
  mainPricePaise: number;
  sitePricePaise: number | null;
};

/**
 * One row per thing that can carry a site price: a plain product, or each
 * active variant of a variant product. `onlyMissing` keeps the rows with no
 * site price yet.
 */
export async function loadSitePriceSheetRows(gatewayId: string, onlyMissing: boolean): Promise<{ siteName: string; rows: SitePriceSheetRow[] } | null> {
  if (!OBJECT_ID.test(gatewayId)) return null;
  const row = await prisma.gateway.findUnique({ where: { id: gatewayId } });
  if (!row) return null;
  const rules = parsePriceRules(row.priceRules);
  const maps = sitePriceMaps(rules);
  const products = await prisma.product.findMany({
    where: { deletedAt: null, status: "ACTIVE" },
    orderBy: [{ brand: "asc" }, { name: "asc" }],
    select: {
      id: true,
      sku: true,
      name: true,
      brand: true,
      brandRef: { select: { name: true } },
      price: true,
      hasVariants: true,
      variants: { where: { status: "ACTIVE" }, orderBy: { sortOrder: "asc" }, select: { id: true, sku: true, price: true, optionValues: true } },
    },
  });
  const out: SitePriceSheetRow[] = [];
  for (const p of products) {
    const brand = p.brandRef?.name ?? p.brand ?? "";
    if (p.hasVariants) {
      for (const v of p.variants) {
        const price = maps.variant.get(v.id) ?? null;
        if (onlyMissing && price !== null) continue;
        out.push({ sku: v.sku, name: `${p.name} (${optionLabel(v.optionValues, v.sku)})`, brand, mainPricePaise: v.price, sitePricePaise: price });
      }
    } else {
      const price = maps.product.get(p.id) ?? null;
      if (onlyMissing && price !== null) continue;
      out.push({ sku: p.sku, name: p.name, brand, mainPricePaise: p.price, sitePricePaise: price });
    }
  }
  return { siteName: row.name, rows: out };
}

/* ------------------------------------------------------------------ */
/* Bulk-edit grid                                                      */
/* ------------------------------------------------------------------ */

export type GridSiteColumn = {
  gatewayId: string;
  name: string;
  /** product id → hand-set price (plain products only). */
  prices: Record<string, number>;
  /** product ids still missing a price on this site (per the coverage rule). */
  missingProductIds: string[];
};

/** Everything the grid needs for its per-site price columns. */
export async function loadGridSiteColumns(): Promise<GridSiteColumn[]> {
  const sites = await activeSites();
  if (sites.length === 0) return [];
  const { products, activeVariants } = await loadCatalogShape();
  return sites.map((g) => {
    const maps = sitePriceMaps(g.priceRules);
    return {
      gatewayId: g.id,
      name: g.name,
      prices: Object.fromEntries(maps.product),
      missingProductIds: coverageFrom(g.priceRules, products, activeVariants).missingProductIds,
    };
  });
}
