import { describe, expect, it } from "vitest";

import { cartSummaryLabel } from "./cart-summary-label";

describe("cartSummaryLabel", () => {
  it("says products and pieces separately", () => {
    expect(cartSummaryLabel(10, 1)).toBe("1 product · 10 pcs");
    expect(cartSummaryLabel(25, 3)).toBe("3 products · 25 pcs");
    expect(cartSummaryLabel(1, 1)).toBe("1 product · 1 pc");
  });

  it("falls back to pieces while the product count is unknown", () => {
    expect(cartSummaryLabel(10, null)).toBe("10 pcs in cart");
    expect(cartSummaryLabel(1, null)).toBe("1 pc in cart");
    expect(cartSummaryLabel(4, 0)).toBe("4 pcs in cart");
  });
});
