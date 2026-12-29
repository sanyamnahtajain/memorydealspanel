import { describe, expect, it } from "vitest";

import { SLIP_GEOMETRY, pickSlipZoom } from "./slip-geometry";

/** A slip whose text wraps: height grows as the layout width shrinks. */
const wrapping = (base: number, lineH = 18, chars = 900) => (w: number) => base + Math.ceil((chars * 7) / w) * lineH;

describe("pickSlipZoom: the printed slip fills its sheet without spilling", () => {
  it("grows a short slip on A5 and the zoomed height still fits the page", () => {
    const g = SLIP_GEOMETRY.A5;
    const measure = wrapping(120, 16, 300);
    const z = pickSlipZoom(g, measure);
    expect(z).toBeGreaterThan(1);
    expect(measure(g.contentW / z) * z).toBeLessThanOrEqual(g.contentH);
  });

  it("accounts for extra wrapping at higher zoom (the label used to spill below its border)", () => {
    const g = SLIP_GEOMETRY.label;
    const measure = wrapping(150, 18, 1100);
    const z = pickSlipZoom(g, measure);
    expect(measure(g.contentW / z) * z).toBeLessThanOrEqual(g.contentH);
    // one step bigger would not fit (or z is already the cap)
    const next = Math.round((z + 0.05) * 100) / 100;
    if (z < g.maxZoom) expect(measure(g.contentW / next) * next).toBeGreaterThan(g.contentH * 0.97);
  });

  it("shrinks a very long slip, never below 0.55, and caps growth per paper", () => {
    expect(pickSlipZoom(SLIP_GEOMETRY.A5, () => 99999)).toBe(0.55);
    expect(pickSlipZoom(SLIP_GEOMETRY.A5, () => 10)).toBe(SLIP_GEOMETRY.A5.maxZoom);
    expect(SLIP_GEOMETRY.A4.fill).toBe(false);
    expect(pickSlipZoom(SLIP_GEOMETRY.A4, () => 10)).toBe(SLIP_GEOMETRY.A4.maxZoom);
  });
});
