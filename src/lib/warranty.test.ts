import { describe, expect, it } from "vitest";

import { DEFAULT_WARRANTY_PAGE, parseWarrantyPage, warrantyPageIsLive, warrantyPageSchema } from "@/lib/warranty";

const ID_A = "65a1b2c3d4e5f60718293a4b";
const ID_B = "65a1b2c3d4e5f60718293a4c";

describe("warranty page settings", () => {
  it("is off by default and falls back to the default on bad data", () => {
    expect(parseWarrantyPage(null)).toEqual(DEFAULT_WARRANTY_PAGE);
    expect(parseWarrantyPage("nope")).toEqual(DEFAULT_WARRANTY_PAGE);
    expect(parseWarrantyPage({ enabled: true, title: "" })).toEqual(DEFAULT_WARRANTY_PAGE);
    expect(DEFAULT_WARRANTY_PAGE.enabled).toBe(false);
  });

  it("fills missing fields from the default (older saved shapes keep working)", () => {
    const p = parseWarrantyPage({ enabled: true, intro: "Hello" });
    expect(p.enabled).toBe(true);
    expect(p.title).toBe("Warranty and replacement");
    expect(p.showOnProduct).toBe(true);
  });

  it("trims text, keeps line breaks and drops duplicate videos", () => {
    const p = warrantyPageSchema.parse({
      ...DEFAULT_WARRANTY_PAGE,
      title: "  Replacement  ",
      intro: "Line one  \r\nLine two ",
      steps: [{ heading: " Send it ", body: "a\nb" }],
      reelIds: [ID_A, ID_B, ID_A],
    });
    expect(p.title).toBe("Replacement");
    expect(p.intro).toBe("Line one\nLine two");
    expect(p.steps[0]).toEqual({ heading: "Send it", body: "a\nb" });
    expect(p.reelIds).toEqual([ID_A, ID_B]);
  });

  it("rejects a step without a heading, bad ids and too many videos", () => {
    const base = { ...DEFAULT_WARRANTY_PAGE };
    expect(warrantyPageSchema.safeParse({ ...base, steps: [{ heading: "  ", body: "x" }] }).success).toBe(false);
    expect(warrantyPageSchema.safeParse({ ...base, reelIds: ["not-an-id"] }).success).toBe(false);
    const many = Array.from({ length: 7 }, (_, i) => `65a1b2c3d4e5f60718293a${(40 + i).toString(16).padStart(2, "0")}`);
    expect(warrantyPageSchema.safeParse({ ...base, reelIds: many }).success).toBe(false);
  });

  it("is live only when switched on AND it has something to show", () => {
    expect(warrantyPageIsLive({ ...DEFAULT_WARRANTY_PAGE, enabled: true })).toBe(false);
    expect(warrantyPageIsLive({ ...DEFAULT_WARRANTY_PAGE, intro: "x" })).toBe(false);
    expect(warrantyPageIsLive({ ...DEFAULT_WARRANTY_PAGE, enabled: true, reelIds: [ID_A] })).toBe(true);
    expect(warrantyPageIsLive({ ...DEFAULT_WARRANTY_PAGE, enabled: true, steps: [{ heading: "a", body: "" }] })).toBe(true);
  });
});
