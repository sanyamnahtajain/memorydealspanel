import { describe, expect, it } from "vitest";

import { canQuickAdd, showsOutOfStock } from "./product-display";
import type { PublicProduct } from "@/server/dto/product";

const p = (over: Partial<PublicProduct>) => ({ stockStatus: "IN_STOCK", hasVariants: false, ...over }) as PublicProduct;

describe("out-of-stock cards", () => {
  it("says Out of stock for a simple product with no stock", () => {
    expect(showsOutOfStock(p({ stockStatus: "OUT_OF_STOCK" }))).toBe(true);
    expect(canQuickAdd(p({ stockStatus: "OUT_OF_STOCK" }), true)).toBe(false);
  });

  it("keeps the size picker for variant products (a size may be in stock)", () => {
    expect(showsOutOfStock(p({ stockStatus: "OUT_OF_STOCK", hasVariants: true }))).toBe(false);
  });

  it("shows nothing extra for in-stock or low-stock products", () => {
    expect(showsOutOfStock(p({ stockStatus: "IN_STOCK" }))).toBe(false);
    expect(showsOutOfStock(p({ stockStatus: "LOW" }))).toBe(false);
    expect(canQuickAdd(p({ stockStatus: "LOW" }), true)).toBe(true);
  });
});
