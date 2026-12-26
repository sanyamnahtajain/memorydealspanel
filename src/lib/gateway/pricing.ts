import type { GatewayPriceRule, GatewayPricing } from "./config";

/**
 * The ONE place a gateway changes a price. Pure, so display, cart, order and
 * every summary compute the same number from the same inputs.
 *
 * Precedence, most specific first: variant → product → category → brand → all.
 * Only the most specific matching rule applies (no stacking), so "+5% on Boat"
 * plus "this one Boat product at ₹430" gives exactly ₹430 for that product.
 * When two rules of the same scope match (a misconfiguration), the later one
 * in the list wins, so the admin's newest edit is what the shop sees.
 */

export type PriceTarget = {
  productId: string;
  variantId?: string | null;
  brandId?: string | null;
  categoryId?: string | null;
};

const SCOPE_RANK: Record<GatewayPriceRule["scope"], number> = {
  variant: 5,
  product: 4,
  category: 3,
  brand: 2,
  all: 1,
};

function matches(rule: GatewayPriceRule, t: PriceTarget): boolean {
  switch (rule.scope) {
    case "all":
      return true;
    case "brand":
      return !!t.brandId && rule.targetId === t.brandId;
    case "category":
      return !!t.categoryId && rule.targetId === t.categoryId;
    case "product":
      return rule.targetId === t.productId;
    case "variant":
      return !!t.variantId && rule.targetId === t.variantId;
  }
}

/** The rule that decides this item's price, or null when it keeps the normal rate. */
export function pickRule(rules: GatewayPriceRule[], t: PriceTarget): GatewayPriceRule | null {
  let best: GatewayPriceRule | null = null;
  for (const r of rules) {
    if (!matches(r, t)) continue;
    if (!best || SCOPE_RANK[r.scope] >= SCOPE_RANK[best.scope]) best = r;
  }
  return best;
}

/** Round paise to the nearest `rupees` rupees (0 or less = keep exact paise). */
export function roundPaise(paise: number, rupees: number): number {
  if (!(rupees > 0)) return Math.round(paise);
  const step = rupees * 100;
  return Math.max(step, Math.round(paise / step) * step);
}

/**
 * A unit price under a gateway. `basePaise` is the normal (main-site) rate.
 * Without pricing (main-site shop) the base comes back untouched.
 */
export function gatewayUnitPaise(
  basePaise: number,
  t: PriceTarget,
  pricing: GatewayPricing | null | undefined,
): number {
  if (!pricing || pricing.rules.length === 0) return basePaise;
  const rule = pickRule(pricing.rules, t);
  if (!rule) return basePaise;
  if (rule.kind === "fixed") return Math.round(rule.value);
  const raw = basePaise * (1 + rule.value / 100);
  return roundPaise(raw, pricing.roundToRupees);
}

/**
 * MRP under a gateway. A percent rule moves MRP by the same percent so the
 * "x% off MRP" a shop sees stays honest; a fixed rate keeps the MRP, but never
 * lets the price climb above it.
 */
export function gatewayMrpPaise(
  baseMrpPaise: number | null | undefined,
  basePaise: number,
  t: PriceTarget,
  pricing: GatewayPricing | null | undefined,
): number | null {
  if (baseMrpPaise == null) return null;
  if (!pricing || pricing.rules.length === 0) return baseMrpPaise;
  const rule = pickRule(pricing.rules, t);
  if (!rule) return baseMrpPaise;
  const price = gatewayUnitPaise(basePaise, t, pricing);
  if (rule.kind === "fixed") return Math.max(baseMrpPaise, price);
  const mrp = roundPaise(baseMrpPaise * (1 + rule.value / 100), pricing.roundToRupees);
  return Math.max(mrp, price);
}
