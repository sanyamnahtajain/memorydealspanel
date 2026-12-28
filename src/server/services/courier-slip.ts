import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";

import { prisma } from "@/server/db";
import { getShippingSettings } from "@/server/services/store-settings";
import {
  courierLabel,
  parseStoredShipping,
  type ShippingDetails,
  type ShippingSettings,
} from "@/lib/shipping";

/**
 * Courier slip (owner request, 27 Dec 2026): the delivery address the shop
 * gave at checkout, printed large enough to stick on a parcel.
 *
 *   ORDER #… · date · pieces
 *   TO   shop name / customer / address / landmark / city, state - PIN
 *        Mobile · Alternate
 *   COURIER  Blue Dart
 *   FROM sender block from Settings › Courier details (when filled)
 *
 * Sizes: "label" = 4 × 6 inch (thermal label printers), "A4" = the slip at the
 * top of an A4 sheet with a cut line (ordinary printers). Helvetica/WinAnsi
 * only — characters it cannot draw (e.g. Devanagari) print as "?" rather than
 * failing the whole slip.
 */

export type CourierSlipSize = "label" | "A4";

export function parseCourierSlipSize(raw: string | null | undefined): CourierSlipSize {
  return raw === "A4" ? "A4" : "label";
}

const INCH = 72;
const PAGE: Record<CourierSlipSize, [number, number]> = {
  label: [4 * INCH, 6 * INCH],
  A4: [595.28, 841.89],
};

export interface CourierSlipData {
  orderNumber: string;
  placedAt: Date;
  itemCount: number;
  shipping: ShippingDetails;
  sender: Pick<ShippingSettings, "senderName" | "senderAddress" | "senderPhone">;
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

export async function renderCourierSlip(data: CourierSlipData, size: CourierSlipSize = "label"): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`Courier slip - order ${data.orderNumber}`);
  const [pw, ph] = PAGE[size];
  const page: PDFPage = doc.addPage([pw, ph]);
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0, 0, 0);
  const grey = rgb(0.35, 0.35, 0.35);

  // The slip box: the whole label, or a 4x6-ish box at the top of A4.
  const margin = size === "label" ? 14 : 36;
  const boxW = size === "label" ? pw - margin * 2 : Math.min(pw - margin * 2, 5.5 * INCH);
  const boxTop = ph - margin;
  const left = margin + 10;
  const width = boxW - 20;
  const scale = size === "label" ? 1 : 1.15;
  let y = boxTop - 18 * scale;

  const text = (s: string, x: number, sz: number, font: PDFFont = regular, color = ink) => {
    page.drawText(slipSafe(s), { x, y, size: sz, font, color });
  };
  const lines = (s: string, sz: number, font: PDFFont = regular, gap = 1.25, indent = 0) => {
    for (const l of wrap(s, font, sz, width - indent)) {
      text(l, left + indent, sz, font);
      y -= sz * gap;
    }
  };
  const rule = () => {
    page.drawLine({ start: { x: margin, y }, end: { x: margin + boxW, y }, thickness: 0.8, color: ink });
  };

  // Header: order no. · date · pieces
  text(`ORDER #${data.orderNumber}`, left, 11 * scale, bold);
  const meta = `${ddmmyyyy(data.placedAt)}  |  ${data.itemCount} pcs`;
  const metaW = regular.widthOfTextAtSize(meta, 9 * scale);
  text(meta, margin + boxW - 10 - metaW, 9 * scale, regular, grey);
  y -= 10 * scale;
  rule();
  y -= 18 * scale;

  // TO — the same labelled lines the team writes on parcels by hand
  // (owner's photo, 28 Dec): Shop name, Name, Address, Landmark, City,
  // State, Pincode, Mobile no, Alt mobile no.
  const s = data.shipping;
  text("TO", left, 9 * scale, bold, grey);
  y -= 16 * scale;
  const labelled = (label: string, value: string, sz: number, font: PDFFont = regular, gap = 1.35) => {
    if (!value) return;
    lines(`${label}: ${value}`, sz, font, gap);
  };
  labelled("Shop name", s.shopName, 13 * scale, bold, 1.3);
  labelled("Name", s.customerName, 11 * scale);
  labelled("Address", s.address, 11 * scale);
  labelled("Landmark", s.landmark, 11 * scale);
  labelled("City", s.city, 11 * scale);
  labelled("State", s.state, 11 * scale);
  y -= 3 * scale; // the PIN line is bigger — give it room above
  labelled("Pincode", s.pin, 15 * scale, bold, 1.4);
  labelled("Mobile no", s.mobile, 11 * scale, bold);
  labelled("Alt mobile no", s.altMobile, 11 * scale, regular, 1.6);

  rule();
  y -= 18 * scale;
  text("COURIER", left, 9 * scale, bold, grey);
  text(courierLabel(s), left + 60 * scale, 13 * scale, bold);
  y -= 14 * scale;

  const sender = data.sender;
  if (sender.senderName || sender.senderAddress || sender.senderPhone) {
    rule();
    y -= 16 * scale;
    text("From", left, 10 * scale, bold, grey);
    y -= 13 * scale;
    if (sender.senderName) lines(sender.senderName.toUpperCase(), 12 * scale, bold, 1.3);
    if (sender.senderAddress) lines(sender.senderAddress, 9 * scale, regular, 1.3);
    if (sender.senderPhone) lines(sender.senderPhone, 11 * scale, bold, 1.3);
  }

  // Box border (and a dashed cut line under it on A4).
  const boxBottom = Math.max(margin, y - 6);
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

  return doc.save();
}

/**
 * Load an order and render its slip. Null when the order does not exist OR
 * has no courier details (placed before the step / with it off).
 */
export async function buildCourierSlip(
  orderId: string,
  size: CourierSlipSize = "label",
): Promise<{ bytes: Uint8Array; orderNumber: string } | null> {
  const row = await prisma.order.findUnique({
    where: { id: orderId },
    select: { orderNumber: true, placedAt: true, itemCount: true, shippingDetails: true },
  });
  if (!row) return null;
  const shipping = parseStoredShipping(row.shippingDetails);
  if (!shipping) return null;
  const settings = await getShippingSettings();
  const bytes = await renderCourierSlip(
    {
      orderNumber: row.orderNumber,
      placedAt: row.placedAt,
      itemCount: row.itemCount,
      shipping,
      sender: settings,
    },
    size,
  );
  return { bytes, orderNumber: row.orderNumber };
}
