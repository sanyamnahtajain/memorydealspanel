/**
 * Pure wa.me deep-link builder. Deliberately knows NO phone number: the
 * number is supplied by the caller, and the ONLY place it comes from is the
 * server-side `@/server/contact` module, which hands it out per-viewer and
 * only when the WhatsApp gate is open. Keeping this file number-free means a
 * client component can import it without the shop's number ever landing in
 * the public JS bundle.
 */

/**
 * wa.me wants a bare INTERNATIONAL number — digits only, country code
 * included, no plus. Stripping alone is not enough: customers created before
 * phone canonicalisation (and seed rows) are stored as bare 10-digit Indian
 * mobiles, and `wa.me/9876543210` silently opens nothing. Every number this
 * shop talks to is Indian, so a 10-digit mobile (6-9 leading, optionally
 * written with a leading 0) gets the 91 prefix; anything already carrying a
 * country code passes through untouched.
 */
export function normaliseWhatsAppNumber(input: string): string {
  let digits = input.replace(/\D/g, "");
  // "09876543210" — trunk-prefix style people actually type.
  if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  if (digits.length === 10 && /^[6-9]/.test(digits)) return `91${digits}`;
  return digits;
}

/** `https://wa.me/<number>?text=<encoded lines>` (text omitted when empty). */
export function buildWhatsAppLink(number: string, lines: string[] = []): string {
  const base = `https://wa.me/${normaliseWhatsAppNumber(number)}`;
  const text = lines.join("\n").trim();
  return text ? `${base}?text=${encodeURIComponent(text)}` : base;
}

export interface EnquiryLines {
  appName: string;
  productName: string;
  sku?: string | null;
}

/** The standard product-enquiry message (name + SKU, never a price). */
export function enquiryMessageLines({ appName, productName, sku = null }: EnquiryLines): string[] {
  return [
    `Hi ${appName}, I'd like to enquire about:`,
    productName,
    sku ? `SKU: ${sku}` : null,
    "",
    "Could you share the wholesale price and availability?",
  ].filter((line): line is string => line !== null);
}
