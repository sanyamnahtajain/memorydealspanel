import { describe, expect, it } from "vitest";

import { isNavItemActive, storefrontNav } from "./nav";

const tab = (label: string) => storefrontNav.find((i) => i.label === label)!;

describe("isNavItemActive (storefront tabs)", () => {
  it("lights Account on account pages", () => {
    expect(isNavItemActive(tab("Account"), "/account")).toBe(true);
    expect(isNavItemActive(tab("Account"), "/account/orders")).toBe(true);
  });

  it("does not light Account on the cart", () => {
    expect(isNavItemActive(tab("Account"), "/account/cart")).toBe(false);
    expect(isNavItemActive(tab("Account"), "/account/cart/anything")).toBe(false);
  });

  it("keeps exact Home matching", () => {
    expect(isNavItemActive(tab("Home"), "/")).toBe(true);
    expect(isNavItemActive(tab("Home"), "/brands")).toBe(false);
  });
});
