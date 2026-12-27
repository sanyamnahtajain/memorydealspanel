import { z } from "zod";

/**
 * Courier details (owner request, 27 Dec 2026).
 *
 * The team used to send every buyer a WhatsApp form after the order ("Shop
 * Name / Customer Name / Full Address / … / preferred courier") and copy the
 * answers onto a courier slip by hand. The website now asks for the same
 * details on the last step before an order is placed:
 *
 *   - the shop fills them once; they are saved on the shop and filled in again
 *     next time (editable every time);
 *   - they are FROZEN onto the order, so a later change of address never
 *     rewrites where an old parcel went;
 *   - the admin prints a courier slip (PDF) from the order.
 *
 * Money is NOT taken here and the courier charge is NOT added to the total —
 * the team confirms it after packing, as before (Raghav, 27 Dec). The charge
 * RULE is only shown as text, and that text is an admin setting.
 *
 * Pure module (no server imports) — shared by the checkout form, the server
 * action, the order service, the admin page and the slip PDF.
 */

/* ------------------------------------------------------------------ */
/* Store-level settings (admin › Settings › Courier details)           */
/* ------------------------------------------------------------------ */

export interface ShippingSettings {
  /** Ask for courier details before an order is placed (main site). */
  enabled: boolean;
  /** Courier names the shop can pick from, in order. "Other" is always added. */
  couriers: string[];
  /** The charge rule shown under the form (plain text, may be empty). */
  chargeNote: string;
  /** Sender block printed on the courier slip (all optional). */
  senderName: string;
  senderAddress: string;
  senderPhone: string;
}

export const MAX_COURIERS = 8;
export const OTHER_COURIER = "Other";

export const DEFAULT_SHIPPING_SETTINGS: ShippingSettings = {
  enabled: false,
  couriers: ["DTDC", "Blue Dart", "Delhivery"],
  chargeNote:
    "Courier charge: ₹50 per KG, minimum ₹250 (up to 5 KG). Remote location charges, if any, are extra. Our team will confirm the exact charge after packing.",
  senderName: "",
  senderAddress: "",
  senderPhone: "",
};

const cleanLine = (max: number) =>
  z
    .string()
    .transform((s) => s.replace(/\s+/g, " ").trim())
    .pipe(z.string().max(max));

export const shippingSettingsSchema = z.object({
  enabled: z.boolean(),
  couriers: z
    .array(cleanLine(40).pipe(z.string().min(1)))
    .max(MAX_COURIERS)
    .transform((list) => {
      const seen = new Set<string>();
      return list.filter((c) => {
        const k = c.toLowerCase();
        if (k === OTHER_COURIER.toLowerCase() || seen.has(k)) return false;
        seen.add(k);
        return true;
      });
    }),
  chargeNote: z.string().trim().max(500),
  senderName: cleanLine(80),
  senderAddress: z.string().trim().max(300),
  senderPhone: cleanLine(40),
});

/** Stored JSON → settings. Anything malformed falls back to the defaults. */
export function parseShippingSettings(raw: unknown): ShippingSettings {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_SHIPPING_SETTINGS };
  const merged = { ...DEFAULT_SHIPPING_SETTINGS, ...(raw as Record<string, unknown>) };
  const parsed = shippingSettingsSchema.safeParse(merged);
  return parsed.success ? parsed.data : { ...DEFAULT_SHIPPING_SETTINGS };
}

/** The courier choices shown to the shop: the admin list + "Other". */
export function courierChoices(settings: Pick<ShippingSettings, "couriers">): string[] {
  return [...settings.couriers, OTHER_COURIER];
}

/* ------------------------------------------------------------------ */
/* The details a shop gives for one order                              */
/* ------------------------------------------------------------------ */

export interface ShippingDetails {
  shopName: string;
  customerName: string;
  address: string;
  landmark: string;
  city: string;
  state: string;
  pin: string;
  mobile: string;
  altMobile: string;
  /** One of courierChoices(); "Other" carries its name in courierOther. */
  courier: string;
  courierOther: string;
}

export const INDIAN_STATES = [
  "Andaman and Nicobar Islands", "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar",
  "Chandigarh", "Chhattisgarh", "Dadra and Nagar Haveli and Daman and Diu", "Delhi", "Goa",
  "Gujarat", "Haryana", "Himachal Pradesh", "Jammu and Kashmir", "Jharkhand", "Karnataka",
  "Kerala", "Ladakh", "Lakshadweep", "Madhya Pradesh", "Maharashtra", "Manipur", "Meghalaya",
  "Mizoram", "Nagaland", "Odisha", "Puducherry", "Punjab", "Rajasthan", "Sikkim", "Tamil Nadu",
  "Telangana", "Tripura", "Uttar Pradesh", "Uttarakhand", "West Bengal",
] as const;

/** "+91 98765 43210" / "098765-43210" → "9876543210"; anything else unchanged. */
export function normalizeMobile(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith("0")) return digits.slice(1);
  return digits;
}

const MOBILE_RE = /^[6-9]\d{9}$/;

/**
 * Validation for the checkout form. `couriers` is the CURRENT admin list, so a
 * name that was removed meanwhile is refused instead of silently stored.
 */
export function shippingDetailsSchema(couriers: readonly string[]) {
  const choices = new Set([...couriers, OTHER_COURIER].map((c) => c.toLowerCase()));
  return z
    .object({
      shopName: cleanLine(120).pipe(z.string().min(2, "Enter the shop name")),
      customerName: cleanLine(80).pipe(z.string().min(2, "Enter the customer name")),
      address: z
        .string()
        .trim()
        .max(400)
        .pipe(z.string().min(10, "Enter the full address (shop no., street, area)")),
      landmark: cleanLine(120).default(""),
      city: cleanLine(60).pipe(z.string().min(2, "Enter the city")),
      state: cleanLine(60).pipe(z.string().min(2, "Choose the state")),
      pin: z
        .string()
        .transform((s) => s.replace(/\s/g, ""))
        .pipe(z.string().regex(/^[1-9]\d{5}$/, "Enter a 6-digit PIN code")),
      mobile: z
        .string()
        .transform(normalizeMobile)
        .pipe(z.string().regex(MOBILE_RE, "Enter a 10-digit mobile number")),
      altMobile: z
        .string()
        .default("")
        .transform(normalizeMobile)
        .pipe(z.string().refine((s) => s === "" || MOBILE_RE.test(s), "Enter a 10-digit mobile number or leave it empty")),
      courier: cleanLine(40).pipe(
        z.string().refine((c) => choices.has(c.toLowerCase()), "Choose a courier"),
      ),
      courierOther: cleanLine(40).default(""),
    })
    .superRefine((d, ctx) => {
      if (d.courier.toLowerCase() === OTHER_COURIER.toLowerCase() && d.courierOther.length < 2) {
        ctx.addIssue({ code: "custom", path: ["courierOther"], message: "Write the courier name" });
      }
    })
    .transform((d) => ({
      ...d,
      // Keep the admin's spelling of the courier ("blue dart" → "Blue Dart").
      courier: [...couriers, OTHER_COURIER].find((c) => c.toLowerCase() === d.courier.toLowerCase()) ?? d.courier,
      courierOther: d.courier.toLowerCase() === OTHER_COURIER.toLowerCase() ? d.courierOther : "",
    }));
}

const storedSchema = z.object({
  shopName: z.string(),
  customerName: z.string(),
  address: z.string(),
  landmark: z.string().catch(""),
  city: z.string(),
  state: z.string(),
  pin: z.string(),
  mobile: z.string(),
  altMobile: z.string().catch(""),
  courier: z.string(),
  courierOther: z.string().catch(""),
});

/** Stored JSON (customer or order) → details, or null when absent/malformed. */
export function parseStoredShipping(raw: unknown): ShippingDetails | null {
  const parsed = storedSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/** "Blue Dart" or, for Other, the name the shop wrote. */
export function courierLabel(d: Pick<ShippingDetails, "courier" | "courierOther">): string {
  return d.courier === OTHER_COURIER && d.courierOther ? d.courierOther : d.courier;
}

/** Address lines as printed on a slip / shown to the admin. */
export function shippingAddressLines(d: ShippingDetails): string[] {
  return [
    d.address,
    d.landmark ? `Landmark: ${d.landmark}` : "",
    `${d.city}, ${d.state} - ${d.pin}`,
  ].filter(Boolean);
}

/** Plain text for "Copy" in the admin (courier booking sites, WhatsApp). */
export function shippingAsText(d: ShippingDetails): string {
  return [
    d.shopName,
    d.customerName,
    ...shippingAddressLines(d),
    `Mobile: ${d.mobile}${d.altMobile ? `, ${d.altMobile}` : ""}`,
    `Courier: ${courierLabel(d)}`,
  ].join("\n");
}

/**
 * First-time prefill from what the shop already gave at sign-up, so the form
 * is never blank. Only fields we actually know are filled.
 */
export function prefillShipping(
  saved: ShippingDetails | null,
  shop: { businessName: string; contactName: string; phone: string; city: string | null },
  couriers: readonly string[],
): ShippingDetails {
  if (saved) {
    // A courier the admin has since removed → make the shop choose again.
    const ok = [...couriers, OTHER_COURIER].some((c) => c.toLowerCase() === saved.courier.toLowerCase());
    return ok ? saved : { ...saved, courier: "", courierOther: "" };
  }
  return {
    shopName: shop.businessName,
    customerName: shop.contactName,
    address: "",
    landmark: "",
    city: shop.city ?? "",
    state: "",
    pin: "",
    mobile: normalizeMobile(shop.phone),
    altMobile: "",
    courier: "",
    courierOther: "",
  };
}
