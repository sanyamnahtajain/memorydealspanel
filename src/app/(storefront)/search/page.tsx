import type { Metadata } from "next";

import { PAGE_SIZES } from "@/lib/constants";

/** Category tiles on the empty search page (two rows of four on a phone). */
const SEARCH_PAGE_CATEGORIES = 8;
import { listActive } from "@/server/dal/categories";
import { listActivePublicBrands } from "@/server/dal/brands";
import { listForViewer } from "@/server/dal/products";
import { getViewer } from "@/server/auth/viewer";
import { canSeePrices } from "@/server/types/viewer";
import { discoverProducts } from "@/server/storefront/discovery";
import { forgivingSearchIds, loadSearchIndex } from "@/server/storefront/search-index";
import { searchPopularTerms } from "@/components/storefront/search/actions";
import { wishlistStateForViewer } from "@/server/services/wishlist";
import { cartCountForViewer } from "@/server/services/cart";
import { StorefrontShell } from "@/components/shell/StorefrontShell";
import { FadeUp } from "@/components/motion/primitives";
import {
  buildListingItems,
  type ListingItem,
  type LoadMoreResult,
} from "@/components/storefront/listing";
import { isObjectId } from "@/components/storefront/listing/filter-params";
import { SearchLauncher } from "@/components/storefront/SearchLauncher";
import { CategoryGrid } from "@/components/storefront/CategoryGrid";
import { renderPriceSlot } from "@/components/storefront/priceSlot";
import type { ProductCardItem } from "@/components/storefront/ProductCardGrid";
import {
  BrandShowcase,
  FeaturedRail,
  SectionHeading,
} from "@/components/storefront/home";
import { DiscoveryListing } from "@/components/storefront/filters";
import {
  loadFacetData,
  selectionToDiscoverParams,
  toDiscoverSort,
} from "@/components/storefront/filters/adapter";
import { parseSelection } from "@/components/storefront/filters/types";

export const metadata: Metadata = {
  title: "Search — MemoryDeals",
  description: "Search the MemoryDeals wholesale catalogue by product or brand.",
  robots: { index: false, follow: false },
};

/**
 * Search results. Reads the current viewer to unlock live pricing for
 * approved customers, so it is dynamic. Gated viewers only ever receive
 * PublicProduct projections; each listing item renders a locked pill.
 *
 * DISCOVERY (7.7): the query (`q`) is combined with the URL facet selection
 * (brand / spec / stock / tag, and — approved only — a price band). Facets are
 * scoped to the search result set and the first faceted page is loaded
 * server-side via `discoverProducts`, then handed to the client
 * {@link DiscoveryListing} (DiscoveryFilters + StorefrontListing).
 *
 * PRICE GATE: the price-band facet is a real control only for approved viewers;
 * for everyone else it is the "log in to filter by price" chip, and the band is
 * dropped server-side so no price ever reaches a gated payload.
 */
export const dynamic = "force-dynamic";

interface SearchPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/** Rebuild URLSearchParams from Next's parsed searchParams object. */
function toSearchParams(
  raw: Record<string, string | string[] | undefined>,
): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(raw)) {
    if (Array.isArray(value)) {
      for (const v of value) params.append(key, v);
    } else if (typeof value === "string") {
      params.append(key, value);
    }
  }
  return params;
}

function firstValue(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

export default async function SearchPage({ searchParams }: SearchPageProps) {
  const raw = await searchParams;
  const rawQuery = firstValue(raw.q).trim();

  const [categories, viewer] = await Promise.all([listActive(), getViewer()]);
  const categoryChips = categories.map((c) => ({ name: c.name, slug: c.slug }));
  const popularTerms = await searchPopularTerms();

  // Wishlist state (badge + heart fills) and the cart badge count in ONE
  // parallel round — they are independent viewer-scoped reads.
  const [wishlistState, cartCount] = await Promise.all([
    wishlistStateForViewer(viewer),
    cartCountForViewer(viewer),
  ]);

  const approved = canSeePrices(viewer);
  const urlParams = toSearchParams(raw);
  const selection = parseSelection(urlParams, approved);
  const sort = toDiscoverSort(urlParams.get("sort"));
  // Forgiving search: when the words find nothing, correct typos and spacing
  // against the catalogue's own words ("powerbank" → "power bank") and show
  // what was searched instead (src/lib/search-correct.ts).
  let search = rawQuery.length > 0 ? rawQuery : undefined;
  let correctedFrom: string | null = null;
  if (search) {
    const index = await loadSearchIndex();
    if (index) {
      const { correctedTo } = forgivingSearchIds(index, search);
      if (correctedTo) {
        correctedFrom = search;
        search = correctedTo;
      }
    }
  }

  // Facets scoped to the search result set + the first faceted page, both
  // viewer-gated. Skip the work entirely when there is no query.
  const [facets, firstPage] = search
    ? await Promise.all([
        loadFacetData(viewer, { search }),
        discoverProducts(
          viewer,
          selectionToDiscoverParams(selection, {
            approved,
            search,
            sort,
            limit: PAGE_SIZES.storefront,
          }),
        ),
      ])
    : [null, null];

  const items: ListingItem[] = firstPage
    ? buildListingItems(firstPage.items, viewer)
    : [];

  // No query → a discovery surface (browse by category/brand + featured) so
  // search is never a dead end. Prices stay gated to the real viewer.
  const [discoveryBrands, discoveryFeatured] = search
    ? [[], []]
    : await Promise.all([
        listActivePublicBrands(),
        listForViewer(viewer, { take: 8 }),
      ]);
  const featuredItems: ProductCardItem[] = discoveryFeatured.map((product) => ({
    product,
    priceSlot: renderPriceSlot(product, viewer),
  }));

  // Load-more fetches exactly ONE page after the given cursor (the previous
  // page's `nextCursor` — an opaque product id, no price); the selection +
  // query are captured server-side (gated viewers can't inject a price band).
  // Price slots stay server-rendered, and the total is never re-counted.
  const selectionSnapshot = selection;
  const sortSnapshot = sort;
  const searchSnapshot = search;
  async function loadMore(cursor: string): Promise<LoadMoreResult> {
    "use server";
    // Client-supplied cursor: a malformed id ends the list, never throws.
    if (!isObjectId(cursor)) return { items: [], nextCursor: null };
    const v = await getViewer();
    const result = await discoverProducts(v, {
      ...selectionToDiscoverParams(selectionSnapshot, {
        approved: canSeePrices(v),
        search: searchSnapshot,
        sort: sortSnapshot,
        cursor,
        limit: PAGE_SIZES.storefront,
      }),
      withTotal: false,
    });
    return {
      items: buildListingItems(result.items, v),
      nextCursor: result.nextCursor,
    };
  }

  return (
    <StorefrontShell wishlistCount={wishlistState.count} cartCount={cartCount}>
      <FadeUp>
        <div className="mt-2 mb-5">
          <h1 className="mb-3 font-heading text-2xl font-bold tracking-tight text-foreground md:text-3xl">
            Search
          </h1>
          {correctedFrom ? (
            <p className="mb-3 rounded-lg bg-muted/60 px-3 py-2 text-sm text-muted-foreground" role="status">
              No results for <span className="font-medium text-foreground">&ldquo;{correctedFrom}&rdquo;</span>. Showing
              results for <span className="font-medium text-foreground">&ldquo;{search}&rdquo;</span>.
            </p>
          ) : null}
          <SearchLauncher
            query={rawQuery}
            categories={categoryChips}
            popular={popularTerms}
            autoOpen={rawQuery.length === 0}
          />
        </div>
      </FadeUp>

      {rawQuery.length === 0 || !facets || !firstPage ? (
        <div className="space-y-10 pb-4">
          <section aria-labelledby="search-cats">
            <SectionHeading
              id="search-cats"
              title="Browse by category"
              seeAllHref="/categories"
              seeAllLabel="View all"
            />
            {categories.length > 0 ? (
              // The first 8 in the team's order (two rows on a phone); the
              // full list is one tap away ("View all"). All 40+ here made the
              // page run on for screens.
              <CategoryGrid categories={categories.slice(0, SEARCH_PAGE_CATEGORIES)} />
            ) : null}
          </section>

          {featuredItems.length > 0 ? (
            <section aria-labelledby="search-featured">
              <SectionHeading id="search-featured" title="Popular right now" />
              <FeaturedRail items={featuredItems} />
            </section>
          ) : null}

          {discoveryBrands.length > 0 ? (
            <section aria-labelledby="search-brands">
              <SectionHeading id="search-brands" title="Shop by brand" />
              <BrandShowcase brands={discoveryBrands} />
            </section>
          ) : null}
        </div>
      ) : (
        <div>
          <p className="mb-4 text-sm text-muted-foreground">
            Showing results for{" "}
            <span className="font-medium text-foreground">“{rawQuery}”</span>
          </p>
          <DiscoveryListing
            facets={facets}
            initialItems={items}
            loadMore={loadMore}
            initialNextCursor={firstPage.nextCursor}
            canSeePrices={approved}
            total={firstPage.total}
            emptyTitle={`No results for “${rawQuery}”`}
            emptyDescription="Try a different keyword, or browse by category."
            savedProductIds={wishlistState.savedProductIds}
          />
        </div>
      )}
    </StorefrontShell>
  );
}
