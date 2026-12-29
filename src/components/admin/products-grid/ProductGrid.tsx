"use client";

/**
 * ProductGrid — the client surface that wires the generic DealSheet engine to
 * real products.
 *
 * The contract with the grid is just "columns + onSave" (see
 * `@/components/grid/README.md`). This component:
 *   - builds product columns from the live category list,
 *   - adapts the grid's `(rowId, patch)` callback to the `saveProductField`
 *     server action (money is already integer paise on both sides),
 *   - surfaces a hard failure as a sonner toast AND rejects the promise so the
 *     grid rolls the optimistic edit back and shows its Retry chip,
 *   - opens the full product editor when an image cell is activated,
 *   - and renders the mobile card editor below the `md` breakpoint.
 */

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { DealSheet, MobileCardEditor } from "@/components/grid";
import type { OnSave } from "@/components/grid/types";
import { EmptyState, useIsMobile } from "@/components/common";
import type { CategoryDTO } from "@/server/dal/categories";
import type { BrandOption } from "@/server/services/brands";
import { saveProductField } from "@/server/actions/products";
import { saveSitePricesAction } from "@/server/actions/site-prices";

import { buildProductColumns, type ProductRow } from "./productColumns";
import { toUpdateInput } from "./adapters";
import {
  buildSiteColumns,
  missingKey,
  SITE_VARIANT_MESSAGE,
  splitSitePatch,
  validateSitePrice,
  type GridSite,
} from "./siteColumns";
import {
  VARIANT_MANAGED_FIELDS,
  VARIANT_MANAGED_MESSAGE,
} from "./VariantCell";

export interface ProductGridProps {
  /** Initial rows, already projected from `PricedProduct` on the server. */
  rows: ProductRow[];
  /** All categories (admin list) for the colored category select. */
  categories: CategoryDTO[];
  /** Active brands (Brand master) for the brand select column. */
  brands: BrandOption[];
  /**
   * Whether the GST kill-switch is on. When false the HSN / GST% columns are
   * omitted, so the grid is byte-for-byte the pre-GST layout. Defaults false.
   */
  gstEnabled?: boolean;
  /** Active sites: one "<Site> price (₹)" column each. */
  sites?: GridSite[];
  /** Open with the "Missing <Site> price" filter on (gateway id). */
  initialSiteFilter?: string | null;
}

/** Stable grid id — namespaces saved views in localStorage. */
const GRID_ID = "products";

export function ProductGrid({
  rows,
  categories,
  brands,
  gstEnabled = false,
  sites = [],
  initialSiteFilter = null,
}: ProductGridProps) {
  const router = useRouter();
  const isMobile = useIsMobile();

  const columns = React.useMemo(() => {
    const base = buildProductColumns(categories, brands, gstEnabled);
    if (sites.length === 0) return base;
    // Site prices sit right after MRP so the money columns stay together.
    const at = base.findIndex((c) => c.key === "mrp");
    const cut = at >= 0 ? at + 1 : base.length;
    return [...base.slice(0, cut), ...buildSiteColumns(sites), ...base.slice(cut)];
  }, [categories, brands, gstEnabled, sites]);

  /*
   * "Missing <Site> price" quick filter. `merged` holds the rows with every
   * save applied, so turning the filter on/off re-seeds the grid with what
   * was saved, not the page's first load. The visible list is recomputed only
   * when the filter is toggled, so a row never vanishes while someone is
   * typing its price.
   */
  const [merged, setMerged] = React.useState(() => new Map(rows.map((r) => [r.id, r])));
  const startFilter = initialSiteFilter && sites.some((s) => s.gatewayId === initialSiteFilter) ? initialSiteFilter : null;
  const [siteFilter, setSiteFilter] = React.useState<string | null>(startFilter);
  const [visibleRows, setVisibleRows] = React.useState<ProductRow[]>(() => filterBySite(rows, startFilter));
  const applyFilter = (gatewayId: string | null) => {
    setSiteFilter(gatewayId);
    setVisibleRows(filterBySite([...merged.values()], gatewayId));
  };
  const missingCounts = React.useMemo(() => {
    const out = new Map<string, number>();
    for (const s of sites) {
      let n = 0;
      for (const r of merged.values()) if (r[missingKey(s.gatewayId)] === true) n += 1;
      out.set(s.gatewayId, n);
    }
    return out;
  }, [sites, merged]);
  const mergeRow = React.useCallback((rowId: string, patch: Partial<ProductRow>) => {
    setMerged((prev) => {
      const current = prev.get(rowId);
      if (!current) return prev;
      const next = new Map(prev);
      next.set(rowId, { ...current, ...patch });
      return next;
    });
  }, []);
  const hasVariantsById = React.useMemo(() => new Map(rows.map((r) => [r.id, r.hasVariants])), [rows]);

  /**
   * Set of product ids that are variant-managed. The recompute owns their
   * `price` / `mrp` / `stockStatus`, so those fields must never be persisted
   * from the grid — for ANY edit path.
   */
  const variantRowIds = React.useMemo(() => {
    const ids = new Set<string>();
    for (const row of rows) if (row.hasVariants) ids.add(row.id);
    return ids;
  }, [rows]);

  /**
   * Persist a single-cell (or bulk) edit via the audited server action.
   * Resolves on success; on a hard failure it toasts and REJECTS so the grid
   * reverts the optimistic write and offers Retry.
   *
   * INTEGRITY GUARD: for a variant product, strip the variant-managed fields
   * (price / mrp / stockStatus) from the patch before it reaches the server —
   * they are recomputed FROM values and editing them would corrupt the matrix.
   * The column validators already block interactive edits inline, but paste /
   * fill / bulk bypass `validate` in the engine, so this boundary is the
   * airtight line of defence. If a patch is left with nothing else to save we
   * no-op and toast the reason.
   */
  const onSave = React.useCallback<OnSave<ProductRow>>(
    async (rowId, patch) => {
      const split = splitSitePatch(patch);
      const row = { hasVariants: hasVariantsById.get(rowId) ?? false } as ProductRow;
      if (split.sites.length > 0) {
        if (row.hasVariants) {
          toast.info("Not saved", { description: SITE_VARIANT_MESSAGE });
          throw new Error(SITE_VARIANT_MESSAGE);
        }
        for (const change of split.sites) {
          const problem = validateSitePrice(change.pricePaise, row);
          if (problem) {
            toast.error("Couldn't save", { description: problem });
            throw new Error(problem);
          }
          const res = await saveSitePricesAction(change.gatewayId, [
            { productId: rowId, variantId: null, pricePaise: change.pricePaise },
          ]);
          if (!res.ok) {
            toast.error("Couldn't save", { description: res.error });
            throw new Error(res.error);
          }
          mergeRow(rowId, {
            [`site_${change.gatewayId}`]: change.pricePaise,
            [missingKey(change.gatewayId)]: change.pricePaise === null,
          });
        }
      }

      let effectivePatch = split.product;
      if (variantRowIds.has(rowId)) {
        const stripped: Partial<ProductRow> = { ...patch };
        let removed = false;
        for (const field of VARIANT_MANAGED_FIELDS) {
          if (field in stripped) {
            delete stripped[field];
            removed = true;
          }
        }
        if (removed) {
          toast.info("Not saved", { description: VARIANT_MANAGED_MESSAGE });
        }
        effectivePatch = stripped;
      }

      const input = toUpdateInput(effectivePatch);
      if (!input) return; // nothing persistable (computed-only / fully stripped)

      const result = await saveProductField(rowId, input);
      if (!result.ok) {
        toast.error("Couldn't save", { description: result.error });
        throw new Error(result.error);
      }
      mergeRow(rowId, effectivePatch);
    },
    [variantRowIds, hasVariantsById, mergeRow],
  );

  /** Image cell → open the full product editor where images are managed. */
  const onOpenImages = React.useCallback(
    (rowId: string) => {
      router.push(`/admin/products/${rowId}`);
    },
    [router],
  );

  if (rows.length === 0) {
    return (
      <EmptyState
        illustration="empty-box"
        title="No products yet"
        description="Products you add will appear here, ready to price and publish."
      />
    );
  }

  const gridProps = {
    gridId: GRID_ID,
    rows: visibleRows,
    columns,
    onSave,
    onOpenImages,
  } as const;

  const sheet = isMobile ? <MobileCardEditor {...gridProps} /> : <DealSheet {...gridProps} />;
  if (sites.length === 0) return sheet;
  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2 text-sm" role="group" aria-label="Site price filter">
        <span className="text-muted-foreground">Show:</span>
        <FilterChip active={siteFilter === null} onClick={() => applyFilter(null)}>
          All products
        </FilterChip>
        {sites.map((s) => (
          <FilterChip key={s.gatewayId} active={siteFilter === s.gatewayId} onClick={() => applyFilter(s.gatewayId)}>
            Missing {s.name} price ({missingCounts.get(s.gatewayId) ?? 0})
          </FilterChip>
        ))}
        {siteFilter ? (
          <span className="text-xs text-muted-foreground">
            Rows stay on screen after you price them; switch the filter again to refresh the list.
          </span>
        ) : null}
      </div>
      <div className="min-h-0 flex-1">{sheet}</div>
    </div>
  );
}

function FilterChip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={
        "rounded-full border px-3 py-1 text-xs font-medium tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring " +
        (active ? "border-primary bg-primary/10 text-primary" : "border-border bg-background text-foreground hover:bg-muted")
      }
    >
      {children}
    </button>
  );
}

function filterBySite(rows: ProductRow[], gatewayId: string | null): ProductRow[] {
  return gatewayId ? rows.filter((r) => r[missingKey(gatewayId)] === true) : rows;
}
