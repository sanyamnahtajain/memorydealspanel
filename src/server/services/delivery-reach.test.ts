import { describe, expect, it } from "vitest";

import { shopState, tallyReach } from "./delivery-reach";

describe("shopState", () => {
  it("prefers the delivery address, then GST, then place of supply", () => {
    expect(shopState({ s: "UP", g: "06", p: "07" })).toBe("Uttar Pradesh");
    expect(shopState({ s: "", g: "06", p: "07" })).toBe("Haryana");
    expect(shopState({ s: null, g: null, p: "07" })).toBe("Delhi");
    expect(shopState({})).toBeNull();
  });
});

describe("tallyReach", () => {
  const customers = [
    { s: "Haryana", c: "faridabad", n: 3 },
    { s: "haryana", c: "Faridabad ", n: 2 },
    { g: "07", c: "New Delhi", n: 4 },
    { s: "Nowhere", c: "Somewhere", n: 1 }, // counted as a shop, no state
  ];
  const orders = [
    { s: "Haryana", n: 10 },
    { s: "New Delhi", n: 5 },
    { s: null, customerId: "c-up", n: 2 }, // state from the customer
    { s: null, customerId: "c-unknown", n: 1 }, // no state anywhere
  ];
  const r = tallyReach(customers, orders, (id) => (id === "c-up" ? "Uttar Pradesh" : null));

  it("counts shops and orders per normalised state", () => {
    expect(r.states).toEqual([
      { state: "Haryana", code: "HR", shops: 5, orders: 10 },
      { state: "Delhi", code: "DL", shops: 4, orders: 5 },
      { state: "Uttar Pradesh", code: "UP", shops: 0, orders: 2 },
    ]);
  });

  it("totals include rows without a state", () => {
    expect(r.totals).toEqual({ states: 3, cities: 3, shops: 10, orders: 18 });
  });

  it("merges city spellings and ranks by shops", () => {
    expect(r.topCities[0]).toEqual({ city: "Faridabad", state: "Haryana", shops: 5 });
    expect(r.topCities.map((c) => c.city)).toEqual(["Faridabad", "New Delhi", "Somewhere"]);
  });

  it("is empty for no data", () => {
    expect(tallyReach([], [], () => null)).toEqual({
      states: [],
      topCities: [],
      totals: { states: 0, cities: 0, shops: 0, orders: 0 },
    });
  });

  it("carries counts only — no names, phones or addresses", () => {
    const keys = new Set(r.states.flatMap((s) => Object.keys(s)).concat(r.topCities.flatMap((c) => Object.keys(c))));
    expect([...keys].sort()).toEqual(["city", "code", "orders", "shops", "state"]);
  });
});
