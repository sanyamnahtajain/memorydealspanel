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
  /**
   * Which of the "extra" delivery fields the shop MUST fill (Neeraj, 29 Dec:
   * "everything we ask is mandatory, put a star, no skipping"). Address, city,
   * PIN, state and mobile are always required; these three are the team's
   * choice, so each is a switch in Settings › Courier details.
   */
  required: ShippingRequired;
  /**
   * Paper the courier slip is printed on by default (team, 29 Dec: HP LaserJet
   * on A5 sheets). "label" = 4×6 inch thermal label.
   */
  slipSize: SlipPaperSize;
}

/** Courier slip paper sizes. */
export type SlipPaperSize = "A5" | "A4" | "label";
export const SLIP_PAPER_SIZES: readonly SlipPaperSize[] = ["A5", "A4", "label"];
export const SLIP_PAPER_LABELS: Record<SlipPaperSize, string> = {
  A5: "A5 sheet",
  A4: "A4 sheet",
  label: "4×6 label",
};
export const DEFAULT_SLIP_SIZE: SlipPaperSize = "A5";

/** The delivery fields whose "required" is an admin switch. */
// A type (not an interface) so it stays assignable to Prisma's JSON input.
export type ShippingRequired = {
  landmark: boolean;
  altMobile: boolean;
  courier: boolean;
};

/** The team's ask (29 Dec): every field required. A store can switch any off. */
export const DEFAULT_SHIPPING_REQUIRED: ShippingRequired = { landmark: true, altMobile: true, courier: true };

/** Nothing extra required — the admin's own edits of an order (partial details are fine there). */
export const NO_EXTRA_REQUIRED: ShippingRequired = { landmark: false, altMobile: false, courier: false };

export const REQUIRED_FIELD_LABELS: Record<keyof ShippingRequired, string> = {
  landmark: "Landmark",
  altMobile: "Alternate mobile",
  courier: "Courier preference",
};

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
  required: { ...DEFAULT_SHIPPING_REQUIRED },
  slipSize: DEFAULT_SLIP_SIZE,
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
  // Missing in settings saved before 29 Dec → the defaults (all required);
  // a partly-missing object keeps what it has and defaults the rest.
  required: z
    .object({
      landmark: z.boolean().optional(),
      altMobile: z.boolean().optional(),
      courier: z.boolean().optional(),
    })
    .optional()
    .transform((r): ShippingRequired => ({ ...DEFAULT_SHIPPING_REQUIRED, ...(r ?? {}) })),
  // Missing in settings saved before the A5 option → A5 (the team's paper).
  slipSize: z.enum(["A5", "A4", "label"]).optional().transform((v): SlipPaperSize => v ?? DEFAULT_SLIP_SIZE),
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

/** Shown under an empty required field. */
export const REQUIRED_MESSAGE = "Required";

const FIELD_LABELS: Record<keyof ShippingDetails, string> = {
  shopName: "Shop name",
  customerName: "Customer name",
  address: "Full address",
  landmark: "Landmark",
  city: "City",
  state: "State",
  pin: "PIN code",
  mobile: "Mobile",
  altMobile: "Alternate mobile",
  courier: "Courier preference",
  courierOther: "Courier name",
};

/**
 * One readable sentence for a refusal shown away from the field (the server's
 * answer in the sheet footer): "Required" becomes "Landmark is required.".
 */
export function shippingIssueMessage(
  issues: ReadonlyArray<{ path: ReadonlyArray<PropertyKey>; message: string }>,
): string {
  const first = issues[0];
  if (!first) return "Please fill in the delivery details.";
  const key = first.path[0] as keyof ShippingDetails | undefined;
  if (first.message === REQUIRED_MESSAGE && key && FIELD_LABELS[key]) return `${FIELD_LABELS[key]} is required.`;
  return first.message;
}

/**
 * Validation for the checkout form. `couriers` is the CURRENT admin list, so a
 * name that was removed meanwhile is refused instead of silently stored.
 * `required` is the store's switches; leave it out for the admin's own edits
 * (nothing extra required there). The same call runs in the shop's browser
 * and on the server, so the server is the authority with the same rules.
 */
export function shippingDetailsSchema(couriers: readonly string[], required: ShippingRequired = NO_EXTRA_REQUIRED) {

  return z
    .object({
      shopName: cleanLine(120).pipe(z.string().min(2, "Enter the shop name")),
      customerName: cleanLine(80).pipe(z.string().min(2, "Enter the customer name")),
      address: z
        .string()
        .trim()
        .max(400)
        .pipe(z.string().min(10, "Enter the full address (shop no., street, area)")),
      landmark: required.landmark
        ? cleanLine(120).default("").pipe(z.string().min(1, REQUIRED_MESSAGE).min(2, "Enter the landmark"))
        : cleanLine(120).default(""),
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
      altMobile: required.altMobile
        ? z
            .string()
            .default("")
            .transform(normalizeMobile)
            .pipe(z.string().min(1, REQUIRED_MESSAGE).regex(MOBILE_RE, "Enter a 10-digit mobile number"))
        : z
            .string()
            .default("")
            .transform(normalizeMobile)
            .pipe(z.string().refine((s) => s === "" || MOBILE_RE.test(s), "Enter a 10-digit mobile number or leave it empty")),
      // Courier PREFERENCE, optional free text (Raghav, 29 Dec: "Courier
      // preference (e.g. DTDC, Delhivery, Anjani)"; the team decides). The
      // admin's courier list is only offered as suggestions.
      courier: required.courier
        ? cleanLine(40).default("").pipe(z.string().min(1, REQUIRED_MESSAGE))
        : cleanLine(40).default(""),
      courierOther: cleanLine(40).default(""),
    })
    .superRefine((d, ctx) => {
      // Cross-field checks only (they run once every field is valid). The
      // "Required" checks live on the fields above, so a shop sees every
      // missing field on the first tap, not one at a time.
      if (required.altMobile && d.altMobile && d.altMobile === d.mobile) {
        ctx.addIssue({ code: "custom", path: ["altMobile"], message: "Enter a different number from the mobile" });
      }
      if (required.courier && d.courier.toLowerCase() === OTHER_COURIER.toLowerCase() && !d.courierOther) {
        ctx.addIssue({ code: "custom", path: ["courier"], message: REQUIRED_MESSAGE });
      }
    })
    .transform((d) => {
      const typed = d.courier.toLowerCase() === OTHER_COURIER.toLowerCase() ? d.courierOther : d.courier;
      // Keep the admin's spelling of a listed courier ("blue dart" → "Blue Dart").
      const listed = [...couriers].find((c) => c.toLowerCase() === typed.toLowerCase());
      return { ...d, courier: listed ?? typed, courierOther: "" };
    });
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
  courier: z.string().catch(""),
  courierOther: z.string().catch(""),
});

/** Stored JSON (customer or order) → details, or null when absent/malformed. */
export function parseStoredShipping(raw: unknown): ShippingDetails | null {
  const parsed = storedSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/** "Blue Dart" or, for Other, the name the shop wrote. */
export function courierLabel(d: Pick<ShippingDetails, "courier" | "courierOther">): string {
  const name = d.courier === OTHER_COURIER ? d.courierOther : d.courier;
  return name?.trim() ? name.trim() : "Not given";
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
    // Courier is a free-text preference now; an old "Other" choice keeps its typed name.
    void couriers;
    return saved.courier === OTHER_COURIER ? { ...saved, courier: saved.courierOther, courierOther: "" } : saved;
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
