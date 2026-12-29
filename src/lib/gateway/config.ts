import { z } from "zod";
import { normalizeEntryCode } from "@/lib/entry-gate";

/**
 * Gateways (sub-stores) such as Faridabad: one catalogue, one database, one
 * admin, but each gateway has its own host, shop codes, price rules and
 * switches. The main site is not a gateway: `null` everywhere means "main".
 *
 * Everything a gateway does is data on its row, parsed here defensively, so a
 * new city is admin configuration and never new code.
 */

export const GATEWAY_SLUG_RE = /^[a-z][a-z0-9-]{1,23}$/;

/** A shop code that opens sign-up on one gateway, optionally owned by a team member. */
export const gatewayEntryCodeSchema = z.object({
  id: z.string().min(1).max(40),
  code: z.string().trim().min(1).max(32),
  /** The team member who hands this code out; becomes the shop's "handled by". */
  adminId: z.string().regex(/^[a-f0-9]{24}$/).optional().nullable(),
  label: z.string().trim().max(60).optional().nullable(),
});
export type GatewayEntryCode = z.infer<typeof gatewayEntryCodeSchema>;

export const PRICE_RULE_SCOPES = ["all", "category", "brand", "product", "variant"] as const;
export type PriceRuleScope = (typeof PRICE_RULE_SCOPES)[number];

/**
 * One price rule. `pct` moves the normal rate by `value` percent (+5 = 5% up,
 * −3 = 3% down); `fixed` sets the rate outright (`value` in paise) and is only
 * meaningful for a product or a variant.
 */
export const gatewayPriceRuleSchema = z
  .object({
    id: z.string().min(1).max(40),
    scope: z.enum(PRICE_RULE_SCOPES),
    targetId: z.string().regex(/^[a-f0-9]{24}$/).optional().nullable(),
    kind: z.enum(["pct", "fixed"]),
    value: z.number().finite(),
  })
  .refine((r) => (r.scope === "all" ? !r.targetId : !!r.targetId), {
    message: "A rule for one brand, category, product or variant needs its target; 'all' has none.",
  })
  .refine((r) => r.kind !== "fixed" || r.scope === "product" || r.scope === "variant", {
    message: "A fixed rate can only be set on one product or one variant.",
  })
  .refine((r) => (r.kind === "pct" ? r.value > -90 && r.value <= 500 : Number.isInteger(r.value) && r.value > 0), {
    message: "Percent must be above −90 and at most 500; a fixed rate must be a positive whole number of paise.",
  });
export type GatewayPriceRule = z.infer<typeof gatewayPriceRuleSchema>;

/** Keep the valid items of a stored JSON array; a broken item is dropped, never fatal. */
function parseArray<T>(value: unknown, schema: z.ZodType<T>): T[] {
  if (!Array.isArray(value)) return [];
  const out: T[] = [];
  for (const item of value) {
    const r = schema.safeParse(item);
    if (r.success) out.push(r.data);
  }
  return out;
}

export function parseEntryCodes(value: unknown): GatewayEntryCode[] {
  return parseArray(value, gatewayEntryCodeSchema);
}

export function parsePriceRules(value: unknown): GatewayPriceRule[] {
  return parseArray(value, gatewayPriceRuleSchema);
}

/** The code a visitor typed, matched against a gateway's codes (trimmed, case-insensitive). */
export function matchEntryCode(codes: GatewayEntryCode[], attempt: string): GatewayEntryCode | null {
  const want = normalizeEntryCode(attempt);
  if (!want) return null;
  return codes.find((c) => normalizeEntryCode(c.code) === want) ?? null;
}

/** Host as stored and compared: lower-case, no port, no trailing dot. */
export function normalizeHost(raw: string | null | undefined): string {
  return (raw ?? "").trim().toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");
}

/** City as compared for "local" matching: lower-case letters only. */
export function normalizeCity(raw: string | null | undefined): string {
  return (raw ?? "").toLowerCase().replace(/[^a-z]/g, "");
}

/** Whether a city (as a shop typed it) is one of a gateway's local cities. */
export function isLocalCity(localCities: string[], city: string | null | undefined): boolean {
  const c = normalizeCity(city);
  if (!c) return false;
  return localCities.some((l) => {
    const n = normalizeCity(l);
    return n.length > 0 && (c === n || c.startsWith(n) || c.includes(n));
  });
}

/**
 * The part of a gateway every price path needs. Small and serialisable so it
 * can ride on the viewer and cross the server/client boundary.
 */
export type GatewayPricing = {
  gatewayId: string;
  rules: GatewayPriceRule[];
  roundToRupees: number;
};

/** What the money paths (cart, order) need besides prices. */
export type GatewaySwitches = {
  deliveryCharge: boolean;
  billingGroups: boolean;
  coupons: boolean;
  priceOffers: boolean;
  /** Ask courier details at checkout (when the store has the step on). */
  courierDetails: boolean;
};

/** The main site: every feature on, no price rules. */
export const MAIN_SWITCHES: GatewaySwitches = {
  deliveryCharge: true,
  billingGroups: true,
  coupons: true,
  priceOffers: true,
  courierDetails: true,
};

/** The bits of a gateway the admin badge needs (safe to send to the client). */
export type GatewayBadgeSource = { id: string; badgeLabel: string; localCities: string[]; name?: string };

/**
 * The badge an admin sees on a shop: the shop's own gateway, or, for a main-site
 * shop whose city is in a gateway's area (Raghav: "every Faridabad, Palwal or
 * Ballabgarh party"), that gateway's badge too. Null for everyone else.
 */
export function gatewayBadgeFor(
  gateways: GatewayBadgeSource[],
  shop: { gatewayId?: string | null; city?: string | null },
): string | null {
  // Raghav, 29 Dec: "Local" alone was confusing — a shop ON the site and a
  // main-site shop that only lives in its area looked the same. The site's own
  // shops show the site's name; area shops on the main site say so.
  if (shop.gatewayId) {
    const own = gateways.find((g) => g.id === shop.gatewayId);
    if (!own) return null;
    return own.name ? `${own.name} site` : own.badgeLabel;
  }
  const area = gateways.find((g) => isLocalCity(g.localCities, shop.city));
  return area ? `${area.badgeLabel} · main site` : null;
}
