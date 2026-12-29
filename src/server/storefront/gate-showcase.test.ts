import { describe, expect, it } from "vitest";

import type { PublicProduct } from "@/server/dto/product";
import { isRealPhoto, mergeProducts, pickGateProducts, toGateProduct } from "./gate-showcase";

function product(id: string, opts: { img?: boolean; brand?: string } = {}): PublicProduct {
  return {
    id,
    name: `Product ${id}`,
    brand: null,
    brandRef: opts.brand ? { id: "b1", name: opts.brand, slug: "b" } : null,
    images: opts.img === false ? [] : [{ url: `https://cdn/x/${id}.jpg`, thumbUrl: null, sortOrder: 0, isPrimary: true }],
    // A field the wall must never carry, even if a DTO ever had it.
    price: 12345,
  } as unknown as PublicProduct;
}

describe("gate showcase", () => {
  it("keeps only id, name, brand and one picture — nothing else reaches the wall", () => {
    const g = toGateProduct(product("a", { brand: "boAt" }));
    expect(g).toEqual({ id: "a", name: "Product a", brand: "boAt", image: { url: "https://cdn/x/a.jpg" } });
    expect(Object.keys(g!).sort()).toEqual(["brand", "id", "image", "name"]);
  });

  it("skips products without a picture and repeats, and stops at the limit", () => {
    const list = [product("a"), product("b", { img: false }), product("a"), product("c"), product("d")];
    expect(pickGateProducts(list, 2).map((p) => p.id)).toEqual(["a", "c"]);
  });

  it("uses real uploaded photos only, never drawings or placeholders", () => {
    expect(isRealPhoto("https://cdn.example.com/p/1.jpg")).toBe(true);
    expect(isRealPhoto("/seed/power-banks-1.svg")).toBe(false);
    expect(isRealPhoto("https://cdn.example.com/cat/placeholder.svg")).toBe(false);
    expect(isRealPhoto(null)).toBe(false);
    const drawn = { ...product("z"), images: [{ url: "/seed/x.svg", thumbUrl: null, sortOrder: 0, isPrimary: true }] } as unknown as PublicProduct;
    expect(toGateProduct(drawn)).toBeNull();
  });

  it("tops up best sellers with newer products without repeats", () => {
    const first = pickGateProducts([product("a"), product("b")]);
    const more = pickGateProducts([product("b"), product("c"), product("d")]);
    expect(mergeProducts(first, more, 3).map((p) => p.id)).toEqual(["a", "b", "c"]);
  });
});
