import type { SlipPaperSize } from "@/lib/shipping";

/**
 * Print geometry per slip paper, in CSS px (96 per inch) inside the page
 * margins. `fill`: the slip is the whole sheet and grows to fill it (label,
 * A5); on A4 it is a slip-sized box at the top of the sheet.
 */
export interface SlipGeometry {
  page: string;
  margin: string;
  contentW: number;
  contentH: number;
  fill: boolean;
  maxZoom: number;
  hint: string;
}

const PX_PER_MM = 96 / 25.4;

export const SLIP_GEOMETRY: Record<SlipPaperSize, SlipGeometry> = {
  label: {
    page: "4in 6in",
    margin: "0.12in",
    contentW: Math.floor((4 - 0.24) * 96),
    contentH: Math.floor((6 - 0.24) * 96),
    fill: true,
    maxZoom: 1.7,
    hint: "4 × 6 inch label.",
  },
  A5: {
    page: "A5",
    margin: "7mm",
    contentW: Math.floor((148 - 14) * PX_PER_MM),
    contentH: Math.floor((210 - 14) * PX_PER_MM),
    fill: true,
    maxZoom: 1.9,
    hint: "A5 sheet.",
  },
  A4: {
    page: "A4",
    margin: "12mm",
    contentW: Math.floor(5.5 * 96),
    contentH: Math.floor((297 - 24) * PX_PER_MM),
    fill: false,
    maxZoom: 1.15,
    hint: "A4 sheet: cut along the slip border.",
  },
};

/**
 * The zoom that makes the slip fill the page. Zoom scales text up, so lines
 * wrap at a NARROWER layout width (contentW / zoom) and the slip gets taller
 * than "height x zoom" — so each step is measured at its own width. Largest
 * step from maxZoom down whose zoomed height fits the page (with headroom so
 * rounding never pushes it onto a second sheet); never below 0.55.
 *
 * `measure(widthPx)` returns the slip's height when laid out `widthPx` wide.
 */
export function pickSlipZoom(g: SlipGeometry, measure: (widthPx: number) => number): number {
  const limit = g.contentH * 0.97;
  for (let z = g.maxZoom; z > 0.55; z = Math.round((z - 0.05) * 100) / 100) {
    const h = measure(g.contentW / z);
    if (h > 0 && h * z <= limit) return z;
  }
  return 0.55;
}
