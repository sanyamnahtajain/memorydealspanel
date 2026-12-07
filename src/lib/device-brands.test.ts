import { describe, expect, it } from "vitest";

import {
  canonicalBrand,
  compareBrands,
  inferProductBrands,
  modelBrand,
  modelSearchText,
  modelNameKey,
  searchTokens,
  tidyModelName,
} from "./device-brands";

describe("canonicalBrand", () => {
  it("folds the master list's spellings into one label", () => {
    expect(canonicalBrand("APPLE")).toBe("Apple");
    expect(canonicalBrand("IPHONE X")).toBe("Apple");
    expect(canonicalBrand(" SAMSUNG ")).toBe("Samsung");
    expect(canonicalBrand("iqoo")).toBe("iQOO");
    expect(canonicalBrand("Fairphone")).toBe("Fairphone");
    expect(canonicalBrand("")).toBeNull();
    expect(canonicalBrand(null)).toBeNull();
  });
});

describe("inferProductBrands (which phones a product is for)", () => {
  it("reads the real catalogue names", () => {
    expect(inferProductBrands({ name: "AR+AF CAMERA RING SAMSUNG", brand: "OTHER" })).toEqual(["Samsung"]);
    expect(inferProductBrands({ name: "Ring Camera Glass Apple" })).toEqual(["Apple"]);
    expect(inferProductBrands({ name: "IKARE 9D TEMPERED (NEW SERIES/GOOGLE)", brand: "IKARE" })).toEqual(["Google"]);
    expect(inferProductBrands({ name: "Watch Membrane" })).toEqual(["Smartwatch"]);
  });

  it("generic products name no brand — and short words never match inside others", () => {
    expect(inferProductBrands({ name: "5 in 1 UV Glass", brand: "OTHER" })).toEqual([]);
    expect(inferProductBrands({ name: "Premium Mirror Tempered" })).toEqual([]); // "mi" inside words
    expect(inferProductBrands({ name: "Metbull S Series Tempered", brand: "Metbull" })).toEqual([]);
  });

  it("keeps the order the name mentions them", () => {
    expect(inferProductBrands({ name: "Combo for Vivo and Oppo" })).toEqual(["Vivo", "Oppo"]);
  });
});

describe("modelBrand / search text", () => {
  it("resolves a brand for every model, watch sizes included", () => {
    expect(modelBrand({ name: "GALAXY S26", brandName: "SAMSUNG" })).toBe("Samsung");
    expect(modelBrand({ name: "Galaxy A15", brandName: null })).toBe("Samsung");
    expect(modelBrand({ name: "44MM SQUARE", brandName: null })).toBe("Smartwatch");
    expect(modelBrand({ name: "Mystery 1", brandName: null })).toBe("Other");
  });

  it("finds a model by brand words in any order", () => {
    const hay = modelSearchText({ name: "Galaxy S23", brandName: "Samsung" });
    for (const q of ["samsung s23", "S23 galaxy", "s23"]) {
      expect(searchTokens(q).every((t) => hay.includes(t))).toBe(true);
    }
    expect(searchTokens("iphone 15").every((t) => hay.includes(t))).toBe(false);
  });

  it("brands sort in shop order — never A–Z (Apple first was the bug)", () => {
    expect(["Apple", "Vivo", "Other", "Samsung", "Zeta"].sort(compareBrands)).toEqual([
      "Samsung",
      "Apple",
      "Vivo",
      "Zeta",
      "Other",
    ]);
  });
});

describe("tidyModelName (one spelling per model)", () => {
  it.each([
    ["GALAXY S26 ULTRA", "Galaxy S26 Ultra"],
    ["IPHONE XR", "iPhone XR"],
    ["IPHONE 11 PRO MAX", "iPhone 11 Pro Max"],
    ["Iphone 17 pro max", "iPhone 17 Pro Max"],
    ["Iphone 17 Air", "iPhone 17 Air"],
    ["GALAXY S23 FE 5G", "Galaxy S23 FE 5G"],
    ["  Galaxy   S23  ", "Galaxy S23"],
    ["Pixel 8a", "Pixel 8a"],
    ["iQOO Z9", "iQOO Z9"],
    ["Redmi Note 13 Pro+", "Redmi Note 13 Pro+"],
    ["44MM SQUARE", "44MM Square"],
  ])("%s → %s", (raw, tidy) => {
    expect(tidyModelName(raw)).toBe(tidy);
  });

  it("makes case variants the same model", () => {
    expect(modelNameKey("Iphone 17 pro")).toBe(modelNameKey("iPhone 17 Pro"));
  });
});
