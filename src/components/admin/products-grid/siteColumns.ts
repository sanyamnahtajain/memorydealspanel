/**
 * Per-site price columns for the bulk-edit grid: one "<Site> price (₹)"
 * column per active site, generated from the sites themselves (no site is
 * hard-coded). Values are integer paise like every other money cell; empty
 * means "no hand-set price" (the site's general rule applies).
 *
 * A product with variants is priced per variant, so its cell is read-only
 * here and points to the product page.
 */

import type { ColumnDef } from "@/components/grid/types";
import { formatPaise } from "@/lib/money";
import type { ProductRow } from "./productColumns";

export type GridSite = { gatewayId: string; name: string };

/** Data the server hands the grid for each site. */
export type GridSiteData = GridSite & {
  /** product id → hand-set price in paise (plain products). */
  prices: Record<string, number>;
  /** product ids still missing a price (variant products included). */
  missingProductIds: string[];
};

export const SITE_KEY_PREFIX = "site_";
export const SITE_VARIANT_MESSAGE = "This product has variants. Set each variant's site price on the product page.";
const MAX_PAISE = 100_000_000 * 100;

export function siteKey(gatewayId: string): string {
  return `${SITE_KEY_PREFIX}${gatewayId}`;
}

export function missingKey(gatewayId: string): string {
  return `missing_${gatewayId}`;
}

/** Add each site's price and "missing" flag to a grid row. */
export function withSiteFields(row: ProductRow, sites: readonly GridSiteData[], missing: ReadonlyMap<string, ReadonlySet<string>>): ProductRow {
  const out: ProductRow = { ...row };
  for (const s of sites) {
    out[siteKey(s.gatewayId)] = row.hasVariants ? null : (s.prices[row.id] ?? null);
    out[missingKey(s.gatewayId)] = missing.get(s.gatewayId)?.has(row.id) ?? false;
  }
  return out;
}

/** Validate a site price cell (paise or null). */
export function validateSitePrice(value: unknown, row: ProductRow): string | null {
  if (row.hasVariants) return SITE_VARIANT_MESSAGE;
  if (value == null || value === "") return null;
  const n = Number(value);
  if (!Number.isInteger(n)) return "Enter an amount in rupees, like 960.";
  if (n <= 0) return "Must be more than ₹0. Clear the cell to remove the site price.";
  if (n > MAX_PAISE) return "That price is too high. Check for an extra zero.";
  return null;
}

export function buildSiteColumns(sites: readonly GridSite[]): ColumnDef<ProductRow>[] {
  return sites.map((s) => ({
    key: siteKey(s.gatewayId),
    header: `${s.name} price (₹)`,
    type: "currency" as const,
    width: 150,
    format: (value: unknown) => (value == null || value === "" ? "" : formatPaise(value as number)),
    validate: validateSitePrice,
  }));
}

/**
 * Split a grid patch into the normal product patch and the site-price
 * changes it carries. Site values are paise or null (null/"" = remove).
 */
export function splitSitePatch(patch: Partial<ProductRow>): {
  product: Partial<ProductRow>;
  sites: Array<{ gatewayId: string; pricePaise: number | null }>;
} {
  const product: Partial<ProductRow> = {};
  const sites: Array<{ gatewayId: string; pricePaise: number | null }> = [];
  for (const [key, value] of Object.entries(patch)) {
    if (key.startsWith(SITE_KEY_PREFIX)) {
      const gatewayId = key.slice(SITE_KEY_PREFIX.length);
      // A value that is not a number stays NaN so the caller rejects it —
      // garbage must never be read as "remove the price".
      const n = value == null || value === "" ? null : Number(value);
      sites.push({ gatewayId, pricePaise: n });
    } else if (!key.startsWith("missing_")) {
      (product as Record<string, unknown>)[key] = value;
    }
  }
  return { product, sites };
}
