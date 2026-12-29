import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";

import { prisma } from "@/server/db";
import { APP_NAME } from "@/lib/constants";
import { PRINT_LOGO_ASPECT, PRINT_LOGO_PNG_BASE64 } from "@/server/assets/print-logo";
import { getShippingSettings } from "@/server/services/store-settings";
import {
  courierLabel,
  parseStoredShipping,
  SLIP_PAPER_SIZES,
  type ShippingDetails,
  type ShippingSettings,
  type SlipPaperSize,
} from "@/lib/shipping";

/**
 * Courier slip (owner request, 27 Dec 2026): the delivery address the shop
 * gave at checkout, printed large enough to stick on a parcel.
 *
 *   [TMD monogram] THE MEMORY DEALS            SITE (when not the main site)
 *   ORDER #…
 *   date + time · items · pieces
 *   TO   shop name / name / address / landmark / city / state / PIN
 *        mobile · alternate · GSTIN (when the shop has one)
 *   COURIER  Blue Dart
 *   NOTE     the shop's note on the order (when given)
 *   FROM sender block from Settings › Courier details (when filled)
 *   handled by (small, for the team)
 *
 * Owner, 29 Dec: "print mein order aur customer ki saari details aani
 * chahiye". No money on the slip: it is stuck on the OUTSIDE of the parcel;
 * amounts stay on the order PDF. Everything is fitted to the page: when a long
 * address or note would run past the bottom, the whole slip is drawn again a
 * size smaller (never clipped).
 *
 * Sizes: "label" = 4 × 6 inch (thermal label printers), "A5" = a full A5
 * sheet (the team's HP LaserJet, 29 Dec — the default, set in Settings ›
 * Courier details), "A4" = the slip at the top of an A4 sheet with a cut line.
 * Label and A5 are scaled UP to fill their page when the address is short and
 * down when it is long; A4 only shrinks. Helvetica/WinAnsi
 * only — characters it cannot draw (e.g. Devanagari) print as "?" rather than
 * failing the whole slip.
 */

export type CourierSlipSize = SlipPaperSize;

/** A size from the URL; anything else is the store's default (or `fallback`). */
export function parseCourierSlipSize(
  raw: string | null | undefined,
  fallback: CourierSlipSize = "label",
): CourierSlipSize {
  return (SLIP_PAPER_SIZES as readonly string[]).includes(raw ?? "") ? (raw as CourierSlipSize) : fallback;
}

const INCH = 72;
const MM = 72 / 25.4;
const PAGE: Record<CourierSlipSize, [number, number]> = {
  label: [4 * INCH, 6 * INCH],
  A5: [148 * MM, 210 * MM],
  A4: [595.28, 841.89],
};
/** Page margin, and the text size the fit search starts from, per paper. */
const MARGIN: Record<CourierSlipSize, number> = { label: 14, A5: 22, A4: 36 };
const BASE_SCALE: Record<CourierSlipSize, number> = { label: 1, A5: 1.3, A4: 1.15 };
/** Full-page slips (label, A5) grow to fill the sheet; A4's slip only shrinks. */
const MAX_FIT: Record<CourierSlipSize, number> = { label: 1.5, A5: 1.5, A4: 1 };

export interface CourierSlipData {
  orderNumber: string;
  placedAt: Date;
  /** Total pieces in the order. */
  itemCount: number;
  /** Number of different lines (products/variants) in the order. */
  lineCount?: number;
  shipping: ShippingDetails;
  sender: Pick<ShippingSettings, "senderName" | "senderAddress" | "senderPhone">;
  /** The shop's GSTIN, when it has one. */
  gstNumber?: string | null;
  /** Account contact person, printed when the delivery name is someone else. */
  accountContact?: string | null;
  /** Account mobile, printed when it differs from both delivery numbers. */
  accountPhone?: string | null;
  /** Site name when the order is not on the main site (e.g. "Faridabad"). */
  siteName?: string | null;
  /** The shop's own note on the order. */
  orderNote?: string | null;
  /** The team member handling this shop. */
  handledBy?: string | null;
  /** True when the address is the shop's saved one, not given for this order. */
  savedAddress?: boolean;
}

/** Keep only what WinAnsi Helvetica can encode. */
export function slipSafe(s: string): string {
  return s
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u20B9/g, "Rs.")
    .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, "?");
}

function wrap(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const out: string[] = [];
  for (const para of slipSafe(text).split("\n")) {
    const words = para.split(/\s+/).filter(Boolean);
    let line = "";
    for (const w of words) {
      const next = line ? `${line} ${w}` : w;
      if (font.widthOfTextAtSize(next, size) <= maxWidth) {
        line = next;
        continue;
      }
      if (line) out.push(line);
      // A single word wider than the box (long URL / no spaces): hard-split.
      let rest = w;
      while (font.widthOfTextAtSize(rest, size) > maxWidth && rest.length > 1) {
        let cut = rest.length - 1;
        while (cut > 1 && font.widthOfTextAtSize(rest.slice(0, cut), size) > maxWidth) cut--;
        out.push(rest.slice(0, cut));
        rest = rest.slice(cut);
      }
      line = rest;
    }
    if (line) out.push(line);
  }
  return out;
}

function ddmmyyyy(d: Date): string {
  const ist = new Date(d.getTime() + 5.5 * 3600 * 1000);
  const dd = String(ist.getUTCDate()).padStart(2, "0");
  const mm = String(ist.getUTCMonth() + 1).padStart(2, "0");
  return `${dd}-${mm}-${ist.getUTCFullYear()}`;
}

/** "29-12-2026, 3:42 pm" in India time. */
export function slipDateTime(d: Date): string {
  const ist = new Date(d.getTime() + 5.5 * 3600 * 1000);
  const h = ist.getUTCHours();
  const min = String(ist.getUTCMinutes()).padStart(2, "0");
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${ddmmyyyy(d)}, ${h12}:${min} ${h < 12 ? "am" : "pm"}`;
}

const digits10 = (p: string | null | undefined) => (p ?? "").replace(/\D/g, "").slice(-10);
const same = (a: string | null | undefined, b: string | null | undefined) =>
  (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase();

/** How a TO line is printed: the shop name and PIN largest, mobile in bold. */
export type SlipFieldStyle = "shop" | "body" | "small" | "pin" | "mobile";

export interface SlipField {
  label: string;
  value: string;
  style: SlipFieldStyle;
}

/**
 * Everything a courier slip shows, in print order. The ONE place the slip's
 * field rules live (labels, which numbers are printed, no duplicates), shared
 * by the PDF below and the printable page (admin › order › Print slip).
 */
export interface CourierSlipFields {
  orderNumber: string;
  /** Site name when the order is not on the main site. */
  siteName: string | null;
  /** "29-12-2026, 3:42 pm  |  7 items  |  46 pcs" */
  meta: string;
  toTitle: string;
  to: SlipField[];
  courier: string;
  note: string | null;
  from: { name: string | null; address: string | null; phone: string | null } | null;
  handledBy: string | null;
}

export function courierSlipFields(data: CourierSlipData): CourierSlipFields {
  const s = data.shipping;
  const to: SlipField[] = [];
  const add = (label: string, value: string | null | undefined, style: SlipFieldStyle) => {
    if (value && value.trim()) to.push({ label, value: value.trim(), style });
  };
  add("Shop name", s.shopName, "shop");
  add("Name", s.customerName, "body");
  if (data.accountContact && !same(data.accountContact, s.customerName)) {
    add("Contact", data.accountContact, "small");
  }
  add("Address", s.address, "body");
  add("Landmark", s.landmark, "body");
  add("City", s.city, "body");
  add("State", s.state, "body");
  add("Pincode", s.pin, "pin");
  add("Mobile no", s.mobile, "mobile");
  add("Alt mobile no", s.altMobile, "body");
  const acct = digits10(data.accountPhone);
  if (acct && acct !== digits10(s.mobile) && acct !== digits10(s.altMobile)) {
    add("Shop mobile", data.accountPhone, "small");
  }
  add("GSTIN", data.gstNumber, "small");

  const sender = data.sender;
  const hasSender = !!(sender.senderName || sender.senderAddress || sender.senderPhone);
  return {
    orderNumber: data.orderNumber,
    siteName: data.siteName?.trim() || null,
    meta: [
      slipDateTime(data.placedAt),
      data.lineCount ? `${data.lineCount} ${data.lineCount === 1 ? "item" : "items"}` : "",
      `${data.itemCount} pcs`,
    ]
      .filter(Boolean)
      .join("  |  "),
    toTitle: data.savedAddress ? "TO (shop's saved address)" : "TO",
    to,
    courier: courierLabel(s),
    note: data.orderNote && data.orderNote.trim() ? data.orderNote.trim() : null,
    from: hasSender
      ? { name: sender.senderName || null, address: sender.senderAddress || null, phone: sender.senderPhone || null }
      : null,
    handledBy: data.handledBy && data.handledBy.trim() ? data.handledBy.trim() : null,
  };
}

/** The smallest size a slip is shrunk to before it is allowed to run long. */
const MIN_FIT = 0.55;

/**
 * The text size (1 = the paper's normal) at which the slip best fills its
 * page: the largest step from MAX_FIT down that still fits — so a short
 * address prints big on a label or A5 sheet, and a very long address or note
 * shrinks (never below MIN_FIT) instead of running off the page.
 */
export async function slipFitScale(data: CourierSlipData, size: CourierSlipSize = "label"): Promise<number> {
  let fit = MAX_FIT[size];
  for (; fit > MIN_FIT; fit = Math.round((fit - 0.05) * 100) / 100) {
    const probe = await PDFDocument.create();
    if ((await drawSlip(probe, data, size, fit)).fits) return fit;
  }
  return MIN_FIT;
}

export async function renderCourierSlip(data: CourierSlipData, size: CourierSlipSize = "label"): Promise<Uint8Array> {
  const fit = await slipFitScale(data, size);
  const doc = await PDFDocument.create();
  doc.setTitle(`Courier slip - order ${data.orderNumber}`);
  await drawSlip(doc, data, size, fit);
  return doc.save();
}

async function drawSlip(
  doc: PDFDocument,
  data: CourierSlipData,
  size: CourierSlipSize,
  fit: number,
): Promise<{ fits: boolean }> {
  const [pw, ph] = PAGE[size];
  const page: PDFPage = doc.addPage([pw, ph]);
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0, 0, 0);
  const grey = rgb(0.35, 0.35, 0.35);

  // The slip box: the whole label, or a 4x6-ish box at the top of A4.
  const margin = MARGIN[size];
  const fullPage = size !== "A4";
  const boxW = fullPage ? pw - margin * 2 : Math.min(pw - margin * 2, 5.5 * INCH);
  const boxTop = ph - margin;
  const left = margin + 10;
  const width = boxW - 20;
  const scale = BASE_SCALE[size] * fit;
  let y = boxTop - 18 * scale;

  const text = (s: string, x: number, sz: number, font: PDFFont = regular, color = ink) => {
    page.drawText(slipSafe(s), { x, y, size: sz, font, color });
  };
  const lines = (s: string, sz: number, font: PDFFont = regular, gap = 1.25, indent = 0, color = ink) => {
    for (const l of wrap(s, font, sz, width - indent)) {
      text(l, left + indent, sz, font, color);
      y -= sz * gap;
    }
  };
  const rule = () => {
    page.drawLine({ start: { x: margin, y }, end: { x: margin + boxW, y }, thickness: 0.8, color: ink });
  };

  const f = courierSlipFields(data);

  // Brand band: the black & white TMD monogram + store name, the site on the
  // right (when not the main site). 1-bit friendly for thermal printers.
  const logo = await doc.embedPng(Buffer.from(PRINT_LOGO_PNG_BASE64, "base64"));
  const logoH = 20 * scale;
  const logoW = logoH * PRINT_LOGO_ASPECT;
  const bandTop = boxTop - 8 * scale;
  page.drawImage(logo, { x: left, y: bandTop - logoH, width: logoW, height: logoH });
  y = bandTop - logoH / 2 - 3.2 * scale;
  text(APP_NAME.toUpperCase(), left + logoW + 8 * scale, 9.5 * scale, bold);
  if (f.siteName) {
    const site = slipSafe(f.siteName.toUpperCase());
    const sw = bold.widthOfTextAtSize(site, 10 * scale);
    text(site, margin + boxW - 10 - sw, 10 * scale, bold);
  }
  y = bandTop - logoH - 6 * scale;
  page.drawLine({ start: { x: margin, y }, end: { x: margin + boxW, y }, thickness: 1.4, color: ink });
  y -= 15 * scale;

  // Order: ORDER #…, then date/time · items · pieces.
  text(`ORDER #${f.orderNumber}`, left, 11 * scale, bold);
  y -= 13 * scale;
  lines(f.meta, 9 * scale, regular, 1.2, 0, grey);
  rule();
  y -= 18 * scale;

  // TO — the same labelled lines the team writes on parcels by hand
  // (owner's photo, 28 Dec): Shop name, Name, Address, Landmark, City,
  // State, Pincode, Mobile no, Alt mobile no — plus GSTIN and the account's
  // contact/mobile when they differ from the delivery ones.
  text(f.toTitle, left, 9 * scale, bold, grey);
  y -= 16 * scale;
  for (const field of f.to) {
    const line = `${field.label}: ${field.value}`;
    switch (field.style) {
      case "shop":
        lines(line, 13 * scale, bold, 1.3);
        break;
      case "pin":
        y -= 3 * scale; // the PIN line is bigger — give it room above
        lines(line, 15 * scale, bold, 1.4);
        break;
      case "mobile":
        lines(line, 11 * scale, bold, 1.35);
        break;
      case "small":
        lines(line, 10 * scale, regular, 1.35);
        break;
      default:
        lines(line, 11 * scale, regular, 1.35);
    }
  }
  y -= 4 * scale;

  rule();
  y -= 18 * scale;
  text("COURIER", left, 9 * scale, bold, grey);
  for (const [i, l] of wrap(f.courier, bold, 13 * scale, width - 60 * scale).entries()) {
    if (i > 0) y -= 15 * scale;
    text(l, left + 60 * scale, 13 * scale, bold);
  }
  y -= 14 * scale;

  if (f.note) {
    rule();
    y -= 15 * scale;
    text("NOTE", left, 9 * scale, bold, grey);
    y -= 13 * scale;
    lines(f.note, 10 * scale, regular, 1.3);
  }

  if (f.from) {
    rule();
    y -= 16 * scale;
    text("From", left, 10 * scale, bold, grey);
    y -= 13 * scale;
    if (f.from.name) lines(f.from.name.toUpperCase(), 12 * scale, bold, 1.3);
    if (f.from.address) lines(f.from.address, 9 * scale, regular, 1.3);
    if (f.from.phone) lines(f.from.phone, 11 * scale, bold, 1.3);
  }

  if (f.handledBy) {
    y -= 2 * scale;
    lines(`Handled by: ${f.handledBy}`, 8 * scale, regular, 1.25, 0, grey);
  }

  // Box border (and a dashed cut line under it on A4).
  const fits = y - 6 >= margin;
  // Label and A5 are the whole sheet: the border runs to the page margin.
  const boxBottom = fullPage ? margin : Math.max(margin, y - 6);
  page.drawRectangle({
    x: margin,
    y: boxBottom,
    width: boxW,
    height: boxTop - boxBottom,
    borderColor: ink,
    borderWidth: 1.2,
  });
  if (size === "A4") {
    page.drawLine({
      start: { x: 18, y: boxBottom - 18 },
      end: { x: pw - 18, y: boxBottom - 18 },
      thickness: 0.6,
      color: grey,
      dashArray: [4, 4],
    });
  }

  return { fits };
}

/**
 * Load an order's slip data. Uses this order's courier details, else the
 * shop's saved address (marked on the slip). Null when the order does not
 * exist or neither is known.
 */
export async function loadCourierSlipData(orderId: string): Promise<CourierSlipData | null> {
  const row = await prisma.order.findUnique({
    where: { id: orderId },
    select: {
      orderNumber: true,
      placedAt: true,
      itemCount: true,
      items: true,
      note: true,
      shippingDetails: true,
      gatewayId: true,
      customer: {
        select: {
          contactName: true,
          phone: true,
          gstNumber: true,
          shippingDetails: true,
          handledByAdminId: true,
        },
      },
    },
  });
  if (!row) return null;
  // This order's own details; else the shop's saved address (an order placed
  // before the step, or with it off), marked as such on the slip.
  const own = parseStoredShipping(row.shippingDetails);
  const saved = own ? null : parseStoredShipping(row.customer?.shippingDetails);
  const shipping = own ?? saved;
  if (!shipping) return null;

  const [settings, site, handler] = await Promise.all([
    getShippingSettings(),
    row.gatewayId
      ? prisma.gateway.findUnique({ where: { id: row.gatewayId }, select: { name: true } }).catch(() => null)
      : Promise.resolve(null),
    row.customer?.handledByAdminId
      ? prisma.admin.findUnique({ where: { id: row.customer.handledByAdminId }, select: { name: true } }).catch(() => null)
      : Promise.resolve(null),
  ]);
  const lineCount = Array.isArray(row.items) ? row.items.length : 0;
  return {
    orderNumber: row.orderNumber,
    placedAt: row.placedAt,
    itemCount: row.itemCount,
    lineCount,
    shipping,
    sender: settings,
    gstNumber: row.customer?.gstNumber ?? null,
    accountContact: row.customer?.contactName ?? null,
    accountPhone: row.customer?.phone ?? null,
    siteName: site?.name ?? null,
    orderNote: typeof row.note === "string" && row.note.trim() ? row.note.trim() : null,
    handledBy: handler?.name ?? null,
    savedAddress: !own,
  };
}

/** Load an order and render its slip PDF (null: no order / no address). */
export async function buildCourierSlip(
  orderId: string,
  size: CourierSlipSize = "label",
): Promise<{ bytes: Uint8Array; orderNumber: string } | null> {
  const data = await loadCourierSlipData(orderId);
  if (!data) return null;
  const bytes = await renderCourierSlip(data, size);
  return { bytes, orderNumber: data.orderNumber };
}
