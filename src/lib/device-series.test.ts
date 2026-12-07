import { describe, expect, it } from "vitest";

import { groupBySeries, modelSeries, shouldShowSeries } from "./device-series";

const m = (name: string, brand: string) => ({ id: name, name, brand });

describe("modelSeries", () => {
  it.each([
    ["Galaxy S23 Ultra", "Samsung", "s", "Galaxy S series"],
    ["GALAXY S26", "Samsung", "s", "Galaxy S series"],
    ["Galaxy Z Fold 5", "Samsung", "z", "Galaxy Z series"],
    ["iPhone 15 Pro Max", "Apple", "15", "iPhone 15"],
    ["IPHONE 11", "Apple", "11", "iPhone 11"],
    ["IPHONE XR", "Apple", "x", "iPhone X"],
    ["Redmi Note 13 Pro", "Redmi", "note", "Redmi Note"],
    ["Vivo Y28", "Vivo", "y", "Y series"],
    ["Pixel 8a", "Google", "8", "Pixel 8"],
    ["OnePlus Nord CE 3", "OnePlus", "nord", "OnePlus Nord"],
    ["Moto G05", "Motorola", "g", "G series"],
    ["44MM SQUARE", "Smartwatch", "square", "Square"],
  ])("%s → %s", (name, brand, key, label) => {
    expect(modelSeries(name, brand)).toMatchObject({ key, label });
  });
});

describe("groupBySeries", () => {
  it("lettered families in admin order; newest model first inside", () => {
    const sections = groupBySeries([
      m("Galaxy A15", "Samsung"),
      m("Galaxy S21", "Samsung"),
      m("Galaxy S25 Ultra", "Samsung"),
      m("Galaxy S25", "Samsung"),
      m("Galaxy A55", "Samsung"),
    ]);
    expect(sections.map((s) => [s.series.short, s.models.map((x) => x.name)])).toEqual([
      ["A", ["Galaxy A55", "Galaxy A15"]],
      ["S", ["Galaxy S25", "Galaxy S25 Ultra", "Galaxy S21"]],
    ]);

    const apple = groupBySeries([
      m("iPhone 13", "Apple"),
      m("iPhone 15 Pro", "Apple"),
      m("iPhone 15", "Apple"),
      m("IPHONE XR", "Apple"),
    ]);
    // Mostly numbered → generations lead, newest first.
    expect(apple.map((s) => s.series.label)).toEqual(["iPhone 15", "iPhone 13", "iPhone X"]);
    expect(apple[0].models.map((x) => x.name)).toEqual(["iPhone 15", "iPhone 15 Pro"]);
  });

  it("only worth showing for long, varied lists", () => {
    const few = groupBySeries([m("Galaxy A15", "Samsung"), m("Galaxy S21", "Samsung")]);
    expect(shouldShowSeries(few, 2)).toBe(false);
    expect(shouldShowSeries(few, 40)).toBe(true);
  });
});
