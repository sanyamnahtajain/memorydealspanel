import { describe, expect, it } from "vitest";
import { gatewayMrpPaise, gatewayUnitPaise, pickRule, roundPaise } from "./pricing";
import {
  isLocalCity,
  matchEntryCode,
  normalizeHost,
  parseEntryCodes,
  parsePriceRules,
  type GatewayPricing,
} from "./config";

const BOAT = "a".repeat(24);
const NOISE = "b".repeat(24);
const PROD = "c".repeat(24);
const VAR = "d".repeat(24);
const CAT = "e".repeat(24);

const fbd = (rules: unknown[], roundToRupees = 1): GatewayPricing => ({
  gatewayId: "f".repeat(24),
  rules: parsePriceRules(rules),
  roundToRupees,
});

describe("gatewayUnitPaise", () => {
  it("keeps the normal rate without pricing or without a matching rule", () => {
    expect(gatewayUnitPaise(41_000, { productId: PROD, brandId: BOAT }, null)).toBe(41_000);
    const p = fbd([{ id: "1", scope: "brand", targetId: NOISE, kind: "pct", value: 5 }]);
    expect(gatewayUnitPaise(41_000, { productId: PROD, brandId: BOAT }, p)).toBe(41_000);
  });

  it("applies +5% on a brand and rounds to the nearest rupee", () => {
    const p = fbd([{ id: "1", scope: "brand", targetId: BOAT, kind: "pct", value: 5 }]);
    // ₹410 + 5% = ₹430.50 → ₹431 (nearest rupee, half up)
    expect(gatewayUnitPaise(41_000, { productId: PROD, brandId: BOAT }, p)).toBe(43_100);
    // exact paise when rounding is off
    const exact = fbd([{ id: "1", scope: "brand", targetId: BOAT, kind: "pct", value: 5 }], 0);
    expect(gatewayUnitPaise(41_000, { productId: PROD, brandId: BOAT }, exact)).toBe(43_050);
  });

  it("lets the most specific rule win: variant > product > category > brand > all", () => {
    const p = fbd([
      { id: "a", scope: "all", kind: "pct", value: 1 },
      { id: "b", scope: "brand", targetId: BOAT, kind: "pct", value: 5 },
      { id: "c", scope: "category", targetId: CAT, kind: "pct", value: 10 },
      { id: "d", scope: "product", targetId: PROD, kind: "fixed", value: 43_000 },
      { id: "e", scope: "variant", targetId: VAR, kind: "fixed", value: 45_000 },
    ]);
    const t = { productId: PROD, brandId: BOAT, categoryId: CAT };
    expect(gatewayUnitPaise(41_000, { ...t, variantId: VAR }, p)).toBe(45_000);
    expect(gatewayUnitPaise(41_000, t, p)).toBe(43_000);
    expect(gatewayUnitPaise(10_000, { productId: "x".repeat(24), brandId: BOAT, categoryId: CAT }, p)).toBe(11_000);
    expect(gatewayUnitPaise(10_000, { productId: "x".repeat(24), brandId: BOAT }, p)).toBe(10_500);
    expect(gatewayUnitPaise(10_000, { productId: "x".repeat(24) }, p)).toBe(10_100);
  });

  it("uses the later rule when two of the same scope match", () => {
    const p = fbd([
      { id: "1", scope: "brand", targetId: BOAT, kind: "pct", value: 5 },
      { id: "2", scope: "brand", targetId: BOAT, kind: "pct", value: 8 },
    ]);
    expect(pickRule(p.rules, { productId: PROD, brandId: BOAT })?.id).toBe("2");
  });

  it("never rounds a price down to zero", () => {
    expect(roundPaise(30, 1)).toBe(100);
    expect(roundPaise(149, 1)).toBe(100);
    expect(roundPaise(150, 1)).toBe(200);
  });
});

describe("gatewayMrpPaise", () => {
  it("moves MRP with a percent rule and never below the price", () => {
    const p = fbd([{ id: "1", scope: "brand", targetId: BOAT, kind: "pct", value: 5 }]);
    expect(gatewayMrpPaise(99_900, 41_000, { productId: PROD, brandId: BOAT }, p)).toBe(104_900);
    expect(gatewayMrpPaise(null, 41_000, { productId: PROD, brandId: BOAT }, p)).toBeNull();
    const f = fbd([{ id: "1", scope: "product", targetId: PROD, kind: "fixed", value: 120_000 }]);
    expect(gatewayMrpPaise(99_900, 41_000, { productId: PROD }, f)).toBe(120_000);
  });
});

describe("rule and code parsing", () => {
  it("drops invalid rules instead of failing", () => {
    const rules = parsePriceRules([
      { id: "ok", scope: "brand", targetId: BOAT, kind: "pct", value: 5 },
      { id: "no-target", scope: "brand", kind: "pct", value: 5 },
      { id: "fixed-on-brand", scope: "brand", targetId: BOAT, kind: "fixed", value: 100 },
      { id: "huge", scope: "all", kind: "pct", value: -95 },
      "junk",
    ]);
    expect(rules.map((r) => r.id)).toEqual(["ok"]);
    expect(parsePriceRules(null)).toEqual([]);
  });

  it("matches entry codes trimmed and case-insensitive", () => {
    const codes = parseEntryCodes([
      { id: "v", code: "V", adminId: "1".repeat(24) },
      { id: "b", code: "B" },
    ]);
    expect(matchEntryCode(codes, " v ")?.id).toBe("v");
    expect(matchEntryCode(codes, "x")).toBeNull();
    expect(matchEntryCode(codes, "  ")).toBeNull();
  });

  it("normalises hosts and matches local cities with spellings", () => {
    expect(normalizeHost("FBD.TheMemoryDeals.com:443")).toBe("fbd.thememorydeals.com");
    const local = ["Faridabad", "Palwal", "Ballabgarh", "Ballabhgarh"];
    expect(isLocalCity(local, "faridabad")).toBe(true);
    expect(isLocalCity(local, "Faridabad, Haryana")).toBe(true);
    expect(isLocalCity(local, "BALLABHGARH")).toBe(true);
    expect(isLocalCity(local, "Delhi")).toBe(false);
    expect(isLocalCity(local, null)).toBe(false);
  });
});
