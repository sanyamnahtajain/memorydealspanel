import { describe, it, expect } from "vitest";

import type { ProductRow } from "./productColumns";
import {
  buildSiteColumns,
  missingKey,
  siteKey,
  splitSitePatch,
  SITE_VARIANT_MESSAGE,
  validateSitePrice,
  withSiteFields,
} from "./siteColumns";

const G = "aaaaaaaaaaaaaaaaaaaaaaaa";

function row(overrides: Partial<ProductRow> = {}): ProductRow {
  return {
    id: "p1",
    name: "Rockerz 421",
    sku: "PL-BOAT-ROCKERZ-421",
    brand: null,
    brandId: null,
    categoryId: "c1",
    price: 107000,
    mrp: null,
    moq: null,
    stockStatus: "IN_STOCK",
    status: "ACTIVE",
    tags: [],
    images: 0,
    hasVariants: false,
    variantCount: 0,
    hsnCode: null,
    gstRatePercent: null,
    ...overrides,
  };
}

describe("grid site price columns", () => {
  it("one column per site, generated from the sites", () => {
    const cols = buildSiteColumns([
      { gatewayId: G, name: "Faridabad" },
      { gatewayId: "bbbbbbbbbbbbbbbbbbbbbbbb", name: "Gurgaon" },
    ]);
    expect(cols.map((c) => [c.key, c.header, c.type])).toEqual([
      [siteKey(G), "Faridabad price (₹)", "currency"],
      ["site_bbbbbbbbbbbbbbbbbbbbbbbb", "Gurgaon price (₹)", "currency"],
    ]);
    expect(cols[0].format!(96000)).toBe("₹960");
    expect(cols[0].format!(null)).toBe("");
  });

  it("rows carry each site's price and missing flag; variant rows carry none", () => {
    const sites = [{ gatewayId: G, name: "Faridabad", prices: { p1: 96000 }, missingProductIds: ["p2"] }];
    const missing = new Map([[G, new Set(["p2"])]]);
    const a = withSiteFields(row(), sites, missing);
    expect(a[siteKey(G)]).toBe(96000);
    expect(a[missingKey(G)]).toBe(false);
    const b = withSiteFields(row({ id: "p2", hasVariants: true }), sites, missing);
    expect(b[siteKey(G)]).toBeNull();
    expect(b[missingKey(G)]).toBe(true);
  });

  it("validates positive rupees; empty clears; variant rows are read-only", () => {
    expect(validateSitePrice(96000, row())).toBeNull();
    expect(validateSitePrice(null, row())).toBeNull();
    expect(validateSitePrice("", row())).toBeNull();
    expect(validateSitePrice(0, row())).toMatch(/more than/);
    expect(validateSitePrice(-100, row())).toMatch(/more than/);
    expect(validateSitePrice(Number.NaN, row())).toMatch(/rupees/);
    expect(validateSitePrice(96000, row({ hasVariants: true }))).toBe(SITE_VARIANT_MESSAGE);
  });

  it("splits a pasted patch into product fields and site prices", () => {
    const { product, sites } = splitSitePatch({
      name: "New name",
      [siteKey(G)]: 96000,
      site_bbbbbbbbbbbbbbbbbbbbbbbb: null,
      [missingKey(G)]: false,
    } as Partial<ProductRow>);
    expect(product).toEqual({ name: "New name" });
    expect(sites).toEqual([
      { gatewayId: G, pricePaise: 96000 },
      { gatewayId: "bbbbbbbbbbbbbbbbbbbbbbbb", pricePaise: null },
    ]);
  });

  it("junk is never read as 'remove the price'", () => {
    const { sites } = splitSitePatch({ [siteKey(G)]: "abc" } as Partial<ProductRow>);
    expect(Number.isNaN(sites[0].pricePaise)).toBe(true);
    expect(validateSitePrice(sites[0].pricePaise, row())).not.toBeNull();
  });
});
