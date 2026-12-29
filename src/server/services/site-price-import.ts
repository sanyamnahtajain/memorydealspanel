import { prisma } from "@/server/db";
import { parseRupees } from "@/lib/money";
import type { GatewayRecord } from "@/server/services/gateways";
import { activeSites, setSitePrices, sitePriceProblem, type SitePriceEntry } from "@/server/services/site-prices";

/**
 * Site-price columns in the bulk Excel import.
 *
 * A sheet may carry one column per site, named "<Site name> price" (for
 * example "Faridabad price"), in rupees. Per cell:
 *   - a number ("960", "₹1,250") sets that site's price for the row's SKU,
 *   - an empty cell leaves it unchanged,
 *   - "-" or "0" removes it (the site falls back to its general rules).
 * The row's SKU decides what is priced: a product SKU prices that product, a
 * variant SKU prices that one variant. A product with variants is priced per
 * variant, so its own SKU is refused with a clear reason.
 *
 * A column that ends in "price" but matches no site is reported and ignored —
 * never a crash, never a silent guess.
 */

/** Lower-case letters and digits only, for forgiving header matching. */
function norm(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export type SitePriceColumn = { header: string; gatewayId: string; siteName: string };

export type SiteColumnScan = {
  columns: SitePriceColumn[];
  /** Headers that look like a site price but match no active site. */
  unknown: string[];
};

/**
 * Find site-price columns among the headers NOT already used by a product
 * field. Pure (sites are passed in) so it is unit-tested.
 */
export function scanSiteColumns(
  headers: string[],
  mappedHeaders: Iterable<string>,
  sites: Array<Pick<GatewayRecord, "id" | "name" | "slug">>,
): SiteColumnScan {
  const taken = new Set(mappedHeaders);
  const keys = sites.map((g) => ({ g, names: new Set([norm(g.name), norm(g.slug)].filter(Boolean)) }));
  const columns: SitePriceColumn[] = [];
  const unknown: string[] = [];
  const usedSite = new Set<string>();
  for (const header of headers) {
    if (taken.has(header)) continue;
    const n = norm(header.replace(/\(\s*(₹|rs\.?|inr)\s*\)/gi, ""));
    if (!n.endsWith("price")) continue;
    const prefix = n.slice(0, -"price".length);
    if (!prefix) continue;
    const hit = keys.find((k) => k.names.has(prefix));
    if (hit && !usedSite.has(hit.g.id)) {
      usedSite.add(hit.g.id);
      columns.push({ header, gatewayId: hit.g.id, siteName: hit.g.name });
    } else {
      unknown.push(header);
    }
  }
  return { columns, unknown };
}

export type SiteCell = { kind: "skip" } | { kind: "remove" } | { kind: "set"; paise: number } | { kind: "bad"; message: string };

/** Read one site-price cell. */
export function readSiteCell(raw: string | undefined): SiteCell {
  const v = (raw ?? "").trim();
  if (v === "") return { kind: "skip" };
  if (v === "-" || v === "–" || v === "—") return { kind: "remove" };
  const paise = parseRupees(v);
  if (paise === null) return { kind: "bad", message: `"${v}" is not a price in rupees.` };
  if (paise === 0) return { kind: "remove" };
  const problem = sitePriceProblem(paise);
  return problem ? { kind: "bad", message: problem } : { kind: "set", paise };
}

export type SitePriceProblem = { rowNumber: number; sku: string; column: string; message: string };

export type SitePricePlan = {
  columns: SitePriceColumn[];
  unknownColumns: string[];
  /** Per site: how many prices will be set / removed. */
  perSite: Array<{ gatewayId: string; siteName: string; set: number; removed: number }>;
  problems: SitePriceProblem[];
  /** The entries to write, per site. Server-only (not sent to the client). */
  entries: Map<string, SitePriceEntry[]>;
};

const MAX_PROBLEMS = 200;

/**
 * Build the write plan for a sheet. Reads the live catalog to turn SKUs into
 * product / variant ids. `pendingSkus` are SKUs this same import is about to
 * create: in a preview they are not errors yet.
 */
export async function planSitePriceImport(input: {
  rows: Array<Record<string, string>>;
  headers: string[];
  mapping: Record<string, string | undefined>;
  pendingSkus?: Iterable<string>;
}): Promise<SitePricePlan> {
  const sites = await activeSites();
  const mapped = Object.values(input.mapping).filter((h): h is string => !!h);
  const scan = scanSiteColumns(input.headers, mapped, sites);
  const plan: SitePricePlan = {
    columns: scan.columns,
    unknownColumns: scan.unknown,
    perSite: scan.columns.map((c) => ({ gatewayId: c.gatewayId, siteName: c.siteName, set: 0, removed: 0 })),
    problems: [],
    entries: new Map(scan.columns.map((c) => [c.gatewayId, []])),
  };
  if (scan.columns.length === 0) return plan;

  const skuHeader = input.mapping.sku;
  const pending = new Set([...(input.pendingSkus ?? [])].map((s) => s.trim().toUpperCase()));
  const problem = (p: SitePriceProblem) => {
    if (plan.problems.length < MAX_PROBLEMS) plan.problems.push(p);
  };

  // Collect the SKUs that carry at least one non-empty site cell.
  const wanted = new Set<string>();
  for (const row of input.rows) {
    const sku = skuHeader ? (row[skuHeader] ?? "").trim() : "";
    if (!sku) continue;
    if (scan.columns.some((c) => (row[c.header] ?? "").trim() !== "")) wanted.add(sku);
  }
  const lookup = [...new Set([...wanted].flatMap((s) => [s, s.toUpperCase(), s.toLowerCase()]))];
  const [products, variants] = lookup.length
    ? await Promise.all([
        prisma.product.findMany({ where: { sku: { in: lookup }, deletedAt: null }, select: { id: true, sku: true, hasVariants: true } }),
        prisma.productVariant.findMany({ where: { sku: { in: lookup } }, select: { id: true, sku: true, productId: true, product: { select: { deletedAt: true } } } }),
      ])
    : [[], []];
  const productBySku = new Map(products.map((p) => [p.sku.toUpperCase(), p]));
  const variantBySku = new Map(variants.filter((v) => !v.product.deletedAt).map((v) => [v.sku.toUpperCase(), v]));

  input.rows.forEach((row, index) => {
    const rowNumber = index + 2; // header is row 1
    const sku = skuHeader ? (row[skuHeader] ?? "").trim() : "";
    for (const col of scan.columns) {
      const cell = readSiteCell(row[col.header]);
      if (cell.kind === "skip") continue;
      if (cell.kind === "bad") {
        problem({ rowNumber, sku, column: col.header, message: cell.message });
        continue;
      }
      if (!sku) {
        problem({ rowNumber, sku, column: col.header, message: "This row has no SKU, so its site price cannot be matched." });
        continue;
      }
      const key = sku.toUpperCase();
      const variant = variantBySku.get(key);
      const product = productBySku.get(key);
      let entry: SitePriceEntry | null = null;
      if (variant) entry = { productId: variant.productId, variantId: variant.id, pricePaise: null };
      else if (product && product.hasVariants && cell.kind === "set") {
        problem({ rowNumber, sku, column: col.header, message: "This product has variants. Put its site price on each variant's SKU." });
        continue;
      } else if (product) entry = { productId: product.id, pricePaise: null };
      else if (pending.has(key)) {
        continue; // created by this import; priced at commit time
      } else {
        problem({ rowNumber, sku, column: col.header, message: `No product or variant has the SKU "${sku}".` });
        continue;
      }
      entry.pricePaise = cell.kind === "set" ? cell.paise : null;
      plan.entries.get(col.gatewayId)!.push(entry);
      const site = plan.perSite.find((s) => s.gatewayId === col.gatewayId)!;
      if (cell.kind === "set") site.set += 1;
      else site.removed += 1;
    }
  });
  return plan;
}

/** Write a plan. One write per site. Returns per-site counts actually written. */
export async function applySitePricePlan(plan: SitePricePlan): Promise<Array<{ gatewayId: string; siteName: string; set: number; removed: number }>> {
  const out: Array<{ gatewayId: string; siteName: string; set: number; removed: number }> = [];
  for (const col of plan.columns) {
    const entries = plan.entries.get(col.gatewayId) ?? [];
    if (entries.length === 0) continue;
    const res = await setSitePrices(col.gatewayId, entries);
    out.push({ gatewayId: col.gatewayId, siteName: col.siteName, ...res });
  }
  return out;
}

/** The client-safe part of a plan. */
export function publicPlan(plan: SitePricePlan) {
  return { columns: plan.columns, unknownColumns: plan.unknownColumns, perSite: plan.perSite, problems: plan.problems };
}
export type PublicSitePricePlan = ReturnType<typeof publicPlan>;
