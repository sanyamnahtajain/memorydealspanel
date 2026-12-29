import { z } from "zod";
import { GATEWAY_SLUG_RE, PRICE_RULE_SCOPES, normalizeHost } from "./config";

/**
 * The admin form for one gateway (Settings › Sites). Shared by the client form
 * and the server action so both validate the same way. Rule targets arrive as
 * ids for brand/category (picked from a list) and as a SKU for one product or
 * variant (typed by the team); the server resolves SKUs to ids.
 */

const objectId = z.string().regex(/^[a-f0-9]{24}$/, "Pick an item from the list.");

export const gatewayCodeFormSchema = z.object({
  id: z.string().min(1).max(40),
  code: z
    .string()
    .trim()
    .min(1, "A shop code cannot be empty.")
    .max(32, "Keep a shop code under 32 characters."),
  adminId: objectId.nullable(),
  label: z.string().trim().max(60).nullable(),
});

export const gatewayRuleFormSchema = z
  .object({
    id: z.string().min(1).max(40),
    scope: z.enum(PRICE_RULE_SCOPES),
    /** Brand / category id (picked); empty for "all" and for SKU rules. */
    targetId: objectId.nullable(),
    /** Product or variant SKU, for scope "product" / "variant". */
    sku: z.string().trim().max(80).nullable(),
    kind: z.enum(["pct", "fixed"]),
    /** Percent for "pct" (e.g. 5 = +5%); rupees for "fixed" (converted to paise). */
    value: z.number().finite(),
  })
  .superRefine((r, ctx) => {
    if ((r.scope === "brand" || r.scope === "category") && !r.targetId) {
      ctx.addIssue({ code: "custom", message: `Pick the ${r.scope} for this rule.`, path: ["targetId"] });
    }
    if ((r.scope === "product" || r.scope === "variant") && !r.sku) {
      ctx.addIssue({ code: "custom", message: "Type the SKU for this rule.", path: ["sku"] });
    }
    if (r.kind === "fixed" && r.scope !== "product" && r.scope !== "variant") {
      ctx.addIssue({ code: "custom", message: "A fixed rate can only be set on one product or one variant.", path: ["kind"] });
    }
    if (r.kind === "pct" && !(r.value > -90 && r.value <= 500)) {
      ctx.addIssue({ code: "custom", message: "Percent must be between −89 and 500.", path: ["value"] });
    }
    if (r.kind === "fixed" && !(r.value > 0 && r.value <= 10_000_000)) {
      ctx.addIssue({ code: "custom", message: "Enter the rate in rupees, above 0.", path: ["value"] });
    }
  });

export const gatewayFormSchema = z
  .object({
    name: z.string().trim().min(2, "Give the site a name, e.g. Faridabad.").max(40),
    slug: z
      .string()
      .trim()
      .toLowerCase()
      .regex(GATEWAY_SLUG_RE, "Short key: lower-case letters, digits or dashes, e.g. fbd."),
    host: z
      .string()
      .trim()
      .transform((h) => normalizeHost(h.replace(/^https?:\/\//, "").replace(/\/.*$/, "")))
      .refine((h) => /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(h), "Enter the web address, e.g. fbd.thememorydeals.com."),
    isActive: z.boolean(),
    badgeLabel: z.string().trim().min(1, "Badge text cannot be empty.").max(20),
    notice: z.string().trim().max(1000, "Keep the notice under 1,000 characters."),
    welcome: z.string().trim().max(120, "Keep the welcome line under 120 characters.").default(""),
    /** One per line or comma separated, spellings included. */
    localCities: z.array(z.string().trim().min(1).max(40)).max(40),
    entryCodes: z.array(gatewayCodeFormSchema).max(40),
    priceRules: z.array(gatewayRuleFormSchema).max(500),
    roundToRupees: z.number().int().min(0).max(100),
    deliveryCharge: z.boolean(),
    billingGroups: z.boolean(),
    coupons: z.boolean(),
    priceOffers: z.boolean(),
    courierDetails: z.boolean(),
    defaultAccessDays: z.number().int().min(1).max(365),
    /** Team members limited to this site (never an owner). */
    teamAdminIds: z.array(objectId).max(100),
  })
  .superRefine((g, ctx) => {
    const seen = new Set<string>();
    g.entryCodes.forEach((c, i) => {
      const key = c.code.trim().toUpperCase();
      if (seen.has(key)) {
        ctx.addIssue({ code: "custom", message: `The code "${c.code}" is listed twice.`, path: ["entryCodes", i, "code"] });
      }
      seen.add(key);
    });
  });

export type GatewayFormInput = z.input<typeof gatewayFormSchema>;
export type GatewayForm = z.output<typeof gatewayFormSchema>;

/** Split a free-text city list (lines or commas) into clean entries. */
export function splitCities(raw: string): string[] {
  return [...new Set(raw.split(/[\n,]/).map((c) => c.trim()).filter(Boolean))];
}
