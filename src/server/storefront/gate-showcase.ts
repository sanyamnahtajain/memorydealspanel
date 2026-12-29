/**
 * What a city site's shop-code page shows before the code (owner request,
 * 29 Dec 2026: "real product photos from our catalogue"): a few popular
 * products and the brands we stock.
 *
 * PRICE SAFETY: products are read through the ANON viewer (the DAL hands back
 * price-free DTOs) and then narrowed again to id, name, brand name and one
 * picture — nothing else crosses to the wall. The same for every visitor, so
 * it is cached in memory (stale-while-revalidate) and never blocks the page:
 * a slow or failing read gives an empty showcase, and the wall still works.
 */

import { ANON_VIEWER } from "@/server/types/viewer";
import { listByIdsForViewer, listForViewer } from "@/server/dal/products";
import { listBrandsWithCounts } from "@/server/dal/brands";
import { bestSellerProductIds } from "@/server/services/recommendations";
import { swrCached } from "@/server/cache/swr";
import { primaryImage } from "@/components/storefront/listing/product-display";
import type { PublicProduct } from "@/server/dto/product";
import type { GateBrand, GateProduct } from "@/components/storefront/gate/HostGate";

export const GATE_PRODUCTS = 8;
export const GATE_BRANDS = 10;

export type GateShowcase = { products: GateProduct[]; brands: GateBrand[] };

const EMPTY: GateShowcase = { products: [], brands: [] };

/**
 * A real uploaded photo (owner: "real product photos"): an http(s) file that
 * is not an SVG drawing — category placeholders and seed art are skipped.
 */
export function isRealPhoto(url: string | null | undefined): url is string {
  return !!url && /^https?:\/\//i.test(url) && !/\.svg(\?|#|$)/i.test(url);
}

/** Narrow a price-free DTO to what the wall may show. Products without a real photo are skipped. */
export function toGateProduct(p: PublicProduct): GateProduct | null {
  const img = primaryImage(p);
  const url = img ? (isRealPhoto(img.thumbUrl) ? img.thumbUrl : img.url) : null;
  if (!isRealPhoto(url)) return null;
  return { id: p.id, name: p.name, brand: p.brandRef?.name ?? p.brand ?? null, image: { url } };
}

export function pickGateProducts(products: readonly PublicProduct[], max = GATE_PRODUCTS): GateProduct[] {
  const out: GateProduct[] = [];
  const seen = new Set<string>();
  for (const p of products) {
    if (seen.has(p.id)) continue;
    const g = toGateProduct(p);
    if (!g) continue;
    seen.add(p.id);
    out.push(g);
    if (out.length >= max) break;
  }
  return out;
}

async function compute(): Promise<GateShowcase> {
  const [ids, brands] = await Promise.all([bestSellerProductIds(GATE_PRODUCTS * 3), listBrandsWithCounts()]);
  // Best sellers first (ranking kept); top up with the newest products for a
  // young shop with little order history.
  let picked = ids.length > 0 ? pickGateProducts(await listByIdsForViewer(ANON_VIEWER, ids)) : [];
  if (picked.length < GATE_PRODUCTS) {
    const fresh = await listForViewer(ANON_VIEWER, { take: GATE_PRODUCTS * 2 });
    picked = mergeProducts(picked, pickGateProducts(fresh, GATE_PRODUCTS * 2));
  }
  return {
    products: picked,
    brands: brands.slice(0, GATE_BRANDS).map((b) => ({ id: b.id, name: b.name, logo: b.logo })),
  };
}

/** Keep `first`, then add from `more` until full, without repeats. */
export function mergeProducts(first: GateProduct[], more: GateProduct[], max = GATE_PRODUCTS): GateProduct[] {
  const out = [...first];
  const seen = new Set(first.map((p) => p.id));
  for (const p of more) {
    if (out.length >= max) break;
    if (seen.has(p.id)) continue;
    seen.add(p.id);
    out.push(p);
  }
  return out.slice(0, max);
}

export function loadGateShowcase(): Promise<GateShowcase> {
  return swrCached<GateShowcase>("gate-showcase", compute, {
    ttlMs: 300_000,
    coldBudgetMs: 2_500,
    fallback: EMPTY,
    label: "gate showcase",
  }).catch(() => EMPTY);
}
