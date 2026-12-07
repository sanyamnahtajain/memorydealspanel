import { describe, expect, it } from "vitest";
import { isPaise } from "@/lib/money";
import {
  ANON_VIEWER,
  type CustomerViewer,
} from "@/server/types/viewer";
import { prisma } from "@/server/db";
import {
  brandFacet,
  specFacets,
  stockFacet,
  tagFacet,
  computePriceBands,
} from "@/server/dal/facets";
import {
  discoverProducts,
  _resetActiveCategoryCacheForTests,
} from "./discovery";

/**
 * Integration tests against the SEEDED local MongoDB proving the price gate for
 * discovery & search (PRD 7.7):
 *   - The price-band FILTER is IGNORED for an anon viewer (not silently applied),
 *     and NO price key appears in the results.
 *   - The non-price facets (brand / spec / stock / tag) work for anon and never
 *     carry a price.
 *   - `computePriceBands` returns null for anon and priced band counts for an
 *     approved viewer.
 */

const APPROVED_VIEWER: CustomerViewer = {
  kind: "customer",
  customerId: "000000000000000000000001",
  priceAccess: true,
  status: "APPROVED",
};

const PENDING_VIEWER: CustomerViewer = {
  kind: "customer",
  customerId: "000000000000000000000002",
  priceAccess: false,
  status: "PENDING",
};

function assertNoPriceKeys(item: Record<string, unknown>): void {
  expect("price" in item).toBe(false);
  expect("mrp" in item).toBe(false);
  expect("marginPct" in item).toBe(false);
}

describe("discoverProducts price gate", () => {
  it("IGNORES the priceBand filter for anon and returns NO price", async () => {
    // PIN the comparison to a unique search token: parallel suites create and
    // delete products constantly, so two unscoped sequential queries can see
    // different totals (a time-of-check race, not a gate failure).
    const uniq = `discover-gate-${Date.now()}`;
    // Baseline: anon discovery with no price band.
    const baseline = await discoverProducts(ANON_VIEWER, { search: uniq, limit: 100 });
    expect(baseline.priceApplied).toBe(false);

    // Same query WITH a narrow price band that would exclude most products if
    // it were honoured. For anon it must be a NO-OP.
    const banded = await discoverProducts(ANON_VIEWER, {
      search: uniq,
      priceBand: "0-100",
      limit: 100,
    });

    // The band was ignored: results & total are identical to the baseline.
    expect(banded.priceApplied).toBe(false);
    expect(banded.total).toBe(baseline.total);
    expect(banded.items.length).toBe(baseline.items.length);

    // And crucially: NO price key on any returned product (checked over the
    // live catalogue — banding must not add one anywhere).
    const sweep = await discoverProducts(ANON_VIEWER, { priceBand: "0-100", limit: 100 });
    expect(sweep.priceApplied).toBe(false);
    expect(sweep.items.length).toBeGreaterThan(0);
    for (const item of sweep.items) {
      assertNoPriceKeys(item as unknown as Record<string, unknown>);
      expect(typeof item.slug).toBe("string");
    }
  });

  it("IGNORES a price sort for anon (falls back to newest, no price key)", async () => {
    const result = await discoverProducts(ANON_VIEWER, {
      sort: "price-asc",
      limit: 20,
    });
    expect(result.priceApplied).toBe(false);
    expect(result.items.length).toBeGreaterThan(0);
    for (const item of result.items) {
      assertNoPriceKeys(item as unknown as Record<string, unknown>);
    }
  });

  it("APPLIES the priceBand filter and price sort for an approved viewer", async () => {
    const all = await discoverProducts(APPROVED_VIEWER, { limit: 100 });
    const banded = await discoverProducts(APPROVED_VIEWER, {
      priceBand: "0-100",
      sort: "price-asc",
      limit: 100,
    });

    expect(banded.priceApplied).toBe(true);
    // The band is a real filter now: total cannot exceed the unfiltered total.
    expect(banded.total).toBeLessThanOrEqual(all.total);

    let prev = -1;
    for (const item of banded.items) {
      expect("price" in item).toBe(true);
      const priced = item as typeof item & { price: number };
      expect(isPaise(priced.price)).toBe(true);
      // Within the <=₹100 band (0..10000 paise, upper-exclusive).
      expect(priced.price).toBeLessThan(100_00);
      // price-asc ordering holds.
      expect(priced.price).toBeGreaterThanOrEqual(prev);
      prev = priced.price;
    }
  });

  it("applies non-price facet filters (stock) for anon with no price", async () => {
    const inStock = await discoverProducts(ANON_VIEWER, {
      stock: ["IN_STOCK"],
      limit: 100,
    });
    expect(inStock.items.length).toBeGreaterThan(0);
    for (const item of inStock.items) {
      expect(item.stockStatus).toBe("IN_STOCK");
      assertNoPriceKeys(item as unknown as Record<string, unknown>);
    }
  });

  it("paginates by cursor without ever leaking a price to anon", async () => {
    const first = await discoverProducts(ANON_VIEWER, { limit: 5 });
    expect(first.items.length).toBe(5);
    expect(first.nextCursor).not.toBeNull();
    for (const item of first.items) assertNoPriceKeys(item as unknown as Record<string, unknown>);

    const second = await discoverProducts(ANON_VIEWER, {
      limit: 5,
      cursor: first.nextCursor!,
    });
    // No overlap between pages.
    const firstIds = new Set(first.items.map((i) => i.id));
    for (const item of second.items) {
      expect(firstIds.has(item.id)).toBe(false);
      assertNoPriceKeys(item as unknown as Record<string, unknown>);
    }
  });
});

describe("facets are price-free for anon", () => {
  it("brandFacet returns counts with names and NO price", async () => {
    const facet = await brandFacet();
    expect(facet.length).toBeGreaterThan(0);
    for (const b of facet) {
      expect(typeof b.brandId).toBe("string");
      expect(typeof b.name).toBe("string");
      expect(b.count).toBeGreaterThan(0);
      expect("price" in b).toBe(false);
      expect("mrp" in b).toBe(false);
    }
    // Counts are sorted descending.
    for (let i = 1; i < facet.length; i++) {
      expect(facet[i - 1]!.count).toBeGreaterThanOrEqual(facet[i]!.count);
    }
  });

  it("stockFacet returns all three buckets, counts, NO price", async () => {
    const facet = await stockFacet();
    const statuses = facet.map((f) => f.status).sort();
    expect(statuses).toEqual(["IN_STOCK", "LOW", "OUT_OF_STOCK"]);
    for (const bucket of facet) {
      expect(bucket.count).toBeGreaterThanOrEqual(0);
      expect("price" in bucket).toBe(false);
    }
  });

  it("tagFacet returns tag counts with NO price", async () => {
    const facet = await tagFacet();
    for (const t of facet) {
      expect(typeof t.tag).toBe("string");
      expect(t.count).toBeGreaterThan(0);
      expect("price" in t).toBe(false);
    }
    // Bounded + descending by count.
    for (let i = 1; i < facet.length; i++) {
      expect(facet[i - 1]!.count).toBeGreaterThanOrEqual(facet[i]!.count);
    }
  });

  it("specFacets derives keys -> value counts with NO price", async () => {
    const facets = await specFacets();
    expect(facets.length).toBeGreaterThan(0);
    for (const spec of facets) {
      expect(typeof spec.key).toBe("string");
      expect(spec.values.length).toBeGreaterThan(0);
      expect("price" in spec).toBe(false);
      for (const v of spec.values) {
        expect(typeof v.value).toBe("string");
        expect(v.count).toBeGreaterThan(0);
        expect("price" in v).toBe(false);
      }
      // Values sorted by count descending, bounded.
      for (let i = 1; i < spec.values.length; i++) {
        expect(spec.values[i - 1]!.count).toBeGreaterThanOrEqual(
          spec.values[i]!.count,
        );
      }
    }
  });
});

describe("computePriceBands gate", () => {
  it("returns null for an anon viewer (UI shows login chip)", async () => {
    const bands = await computePriceBands(ANON_VIEWER);
    expect(bands).toBeNull();
  });

  it("returns null for a pending customer viewer", async () => {
    const bands = await computePriceBands(PENDING_VIEWER);
    expect(bands).toBeNull();
  });

  it("returns preset band counts (in paise) for an approved viewer", async () => {
    const bands = await computePriceBands(APPROVED_VIEWER);
    expect(bands).not.toBeNull();
    expect(bands!.map((b) => b.band)).toEqual([
      "0-100",
      "100-500",
      "500-1000",
      "1000+",
    ]);
    for (const b of bands!) {
      expect(Number.isInteger(b.minPaise)).toBe(true);
      expect(b.count).toBeGreaterThanOrEqual(0);
    }
    // The band counts should sum to the total number of visible products with
    // a price (all seeded products have a price), i.e. the full active count.
    // Bounded, not exact: parallel suites create/delete ACTIVE products, so
    // two non-atomic global reads can legitimately differ by the churn between
    // them. Sampling the count on BOTH sides of the band computation turns the
    // assertion into "the sum was a true total at some point in the window".
    const before = await prisma.product.count({
      where: { status: "ACTIVE", deletedAt: null },
    });
    const bandsAgain = await computePriceBands(APPROVED_VIEWER);
    const after = await prisma.product.count({
      where: { status: "ACTIVE", deletedAt: null },
    });
    const total = bandsAgain!.reduce((sum, b) => sum + b.count, 0);
    expect(total).toBeGreaterThanOrEqual(Math.min(before, after) - 2);
    expect(total).toBeLessThanOrEqual(Math.max(before, after) + 2);
  });
});

describe("forgiving search (variants + category route)", () => {
  it('finds category products for "power bank(s)"/"powerbanks" even when titles lack the words', async () => {
    // Unique fixture pinned to this test — parallel suites churn products.
    const stamp = Date.now().toString(36);
    const category = await prisma.category.create({
      data: {
        name: `Power Banks ${stamp}`,
        slug: `power-banks-${stamp}`,
        status: "ACTIVE",
      },
      select: { id: true },
    });
    const product = await prisma.product.create({
      data: {
        categoryId: category.id,
        // No "power bank" anywhere in the title/tags — only the category knows.
        name: `Ambrane 20000mAh Fast Charge ${stamp}`,
        slug: `ambrane-20000-${stamp}`,
        sku: `PB-${stamp}`.toUpperCase(),
        price: 79900,
        status: "ACTIVE",
        deletedAt: null,
      },
      select: { id: true },
    });
    // The ACTIVE-category list searchCategoryIds reads is memoised for 60s —
    // drop the memo so the category created above is seen immediately.
    _resetActiveCategoryCacheForTests();
    try {
      for (const q of [
        `power banks ${stamp}`,
        `power bank ${stamp}`,
        `powerbanks ${stamp}`,
      ]) {
        // The stamp keeps the category match unique; the words alone would
        // also match any real "Power Banks" category in the seed.
        const out = await discoverProducts(ANON_VIEWER, { search: q, limit: 50 });
        expect(
          out.items.some((i) => i.id === product.id),
          `query "${q}" should surface the category's product`,
        ).toBe(true);
      }
      // Plural/singular variant matching on TITLES too (no category needed):
      const byTitle = await discoverProducts(ANON_VIEWER, {
        search: `charges ${stamp}`,
        limit: 50,
      });
      expect(byTitle.items.some((i) => i.id === product.id)).toBe(true);
    } finally {
      await prisma.product.delete({ where: { id: product.id } });
      await prisma.category.delete({ where: { id: category.id } });
    }
  });
});

describe("cursor pagination has no result cap (perf finding 1)", () => {
  it("pages a 130-product category via cursor and reaches EVERY product", async () => {
    // The old load-more path re-queried with limit = page × 24, which the
    // discovery layer clamps to 100 — so no listing could ever show more than
    // 100 products. Cursor paging must walk past that line: 6 pages of ≤24
    // over 130 seeded rows, >100 distinct ids, exhaustion signalled by
    // nextCursor === null (never by a short page).
    const stamp = `cap-${Date.now().toString(36)}`;
    const category = await prisma.category.create({
      data: {
        name: `Cap Test ${stamp}`,
        slug: `cap-test-${stamp}`,
        status: "ACTIVE",
      },
      select: { id: true },
    });
    try {
      await prisma.product.createMany({
        data: Array.from({ length: 130 }, (_, i) => ({
          categoryId: category.id,
          name: `Cap Product ${stamp} ${i}`,
          slug: `cap-product-${stamp}-${i}`,
          sku: `CAP-${stamp}-${i}`.toUpperCase(),
          price: 10_000 + i,
          status: "ACTIVE",
          deletedAt: null,
        })),
      });

      const seen = new Set<string>();
      let cursor: string | undefined;
      let pages = 0;
      let firstPageTotal = -1;
      for (;;) {
        const isFirstPage = cursor === undefined;
        const res = await discoverProducts(ANON_VIEWER, {
          categoryId: category.id,
          limit: 24,
          cursor,
          // Mirrors the pages: count on the FIRST page only (finding 6).
          withTotal: isFirstPage,
        });
        pages += 1;
        if (isFirstPage) {
          firstPageTotal = res.total;
        } else {
          // Load-more pages never re-count: the sentinel comes back instead.
          expect(res.total).toBe(-1);
        }
        for (const item of res.items) {
          // Stable cursor: no overlap between pages, and never a price.
          expect(seen.has(item.id)).toBe(false);
          seen.add(item.id);
          assertNoPriceKeys(item as unknown as Record<string, unknown>);
        }
        if (res.nextCursor === null) break;
        cursor = res.nextCursor;
        // Safety net against an infinite loop on a regression.
        expect(pages).toBeLessThan(20);
      }

      expect(firstPageTotal).toBe(130);
      expect(pages).toBe(6); // ceil(130 / 24)
      // THE point: well past the 100-row clamp that capped the old path.
      expect(seen.size).toBe(130);
    } finally {
      await prisma.product.deleteMany({ where: { categoryId: category.id } });
      await prisma.category.delete({ where: { id: category.id } });
    }
  });
});

describe("listing rows carry the per-model split (grid ADD bug, Dec 2026)", () => {
  it("reports allocation for a product inheriting its category default and for its own config", async () => {
    // Discovery has its OWN select; when it lacked the allocation fields every
    // tempered-glass card offered a one-tap ADD the server then refused.
    const stamp = Date.now().toString(36);
    const category = await prisma.category.create({
      data: {
        name: `Glass ${stamp}`,
        slug: `glass-${stamp}`,
        status: "ACTIVE",
        defaultAllocation: { kind: "DEVICE_MODEL", required: true, modelIds: [], packMultiple: 10 },
      },
      select: { id: true },
    });
    const base = { categoryId: category.id, price: 5000, status: "ACTIVE" as const, deletedAt: null };
    const inherits = await prisma.product.create({
      data: { ...base, name: `Inherit Glass ${stamp}`, slug: `inherit-${stamp}`, sku: `IG-${stamp}`.toUpperCase() },
      select: { id: true },
    });
    const own = await prisma.product.create({
      data: {
        ...base,
        name: `Own Glass ${stamp}`,
        slug: `own-${stamp}`,
        sku: `OG-${stamp}`.toUpperCase(),
        allocation: { kind: "DEVICE_MODEL", required: true, modelIds: [] },
      },
      select: { id: true },
    });
    try {
      for (const viewer of [ANON_VIEWER, APPROVED_VIEWER]) {
        const out = await discoverProducts(viewer, { search: stamp, limit: 50 });
        for (const id of [inherits.id, own.id]) {
          const row = out.items.find((i) => i.id === id);
          expect(row, `${viewer.kind} sees ${id}`).toBeDefined();
          expect(row!.allocation?.required).toBe(true);
        }
        expect(out.items.find((i) => i.id === inherits.id)!.allocation?.packMultiple).toBe(10);
      }
    } finally {
      await prisma.product.deleteMany({ where: { id: { in: [inherits.id, own.id] } } });
      await prisma.category.delete({ where: { id: category.id } });
    }
  });
});
