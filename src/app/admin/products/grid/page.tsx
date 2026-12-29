import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeftIcon } from "lucide-react";

import { getViewer } from "@/server/auth/viewer";
import { isAdmin, type ViewerContext } from "@/server/types/viewer";
import { listForAdminGrid } from "@/server/dal/products";
import { listAll } from "@/server/dal/categories";
import { listActiveBrands } from "@/server/services/brands";
import { getSellerTaxProfile } from "@/server/services/tax-profile";
import { AdminShell } from "@/components/shell/AdminShell";
import { PageHeader } from "@/components/common";
import { Button } from "@/components/ui/button";
import { ProductGrid } from "@/components/admin/products-grid/ProductGrid";
import { GridSkeleton } from "@/components/admin/products-grid/GridSkeleton";
import { toProductRow } from "@/components/admin/products-grid/adapters";
import { withSiteFields } from "@/components/admin/products-grid/siteColumns";
import { loadGridSiteColumns } from "@/server/services/site-prices";

export const metadata: Metadata = {
  title: "Bulk edit — MemoryDeals Admin",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

/**
 * Admin bulk-edit grid (server component).
 *
 * Re-checks admin access (a customer session can technically reach this path),
 * loads every non-deleted product WITH prices via the admin-only DAL and the
 * full category list for the colored category select, projects the products
 * into grid rows, and hands them to the client `ProductGrid`. All editing —
 * inline autosave, paste, fill, bulk ops — flows through the DealSheet engine
 * and the `saveProductField` action.
 */
export default async function AdminProductsGridPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const rawFilter = Array.isArray(sp.siteMissing) ? sp.siteMissing[0] : sp.siteMissing;
  const siteFilter = rawFilter && /^[a-f0-9]{24}$/.test(rawFilter) ? rawFilter : null;
  const viewer = await getViewer();
  if (!isAdmin(viewer)) {
    redirect("/admin/login");
  }

  // Stream: the shell + header paint immediately; the (large) catalog read
  // streams into the Suspense boundary behind a spreadsheet skeleton, so
  // navigating to Bulk edit is instant instead of freezing on the prior page.
  // `fill` + the flex column below pin the grid to exactly the visible area:
  // the sheet owns its scrolling (sticky header always in view, horizontal
  // scrollbar at the bottom of the SCREEN), instead of growing content-tall
  // and pushing both to the bottom of a very long page.
  return (
    <AdminShell title="Bulk edit" fill>
      <div className="flex h-full min-h-0 flex-col gap-4">
        <PageHeader
          title="Bulk edit"
          description="Spreadsheet editing across your catalog. Changes autosave."
          actions={
            <Button variant="outline" render={<Link href="/admin/products" />}>
              <ArrowLeftIcon aria-hidden />
              Back to products
            </Button>
          }
        />

        <div className="min-h-0 flex-1">
          <Suspense fallback={<GridSkeleton />}>
            <GridData viewer={viewer} siteFilter={siteFilter} />
          </Suspense>
        </div>
      </div>
    </AdminShell>
  );
}

/**
 * The data-heavy half of the grid, isolated so it can suspend independently of
 * the page shell. Loads every non-deleted product WITH prices via the
 * admin-only DAL plus the category / brand / tax context the editable columns
 * need, projects them into grid rows, and hands them to the client grid.
 */
async function GridData({ viewer, siteFilter }: { viewer: ViewerContext; siteFilter: string | null }) {
  const [products, categories, brands, taxProfile, allSites] = await Promise.all([
    listForAdminGrid(viewer, { all: true }),
    listAll(viewer),
    listActiveBrands(),
    getSellerTaxProfile(),
    // Site price columns are extra: a failure here must not hide the grid.
    loadGridSiteColumns().catch((error) => {
      console.error("[products/grid] site columns failed:", error);
      return [];
    }),
  ]);

  // A team member limited to some sites edits only those sites' prices.
  const own = isAdmin(viewer) ? (viewer.gatewayIds ?? []) : [];
  const sites = own.length > 0 ? allSites.filter((s) => own.includes(s.gatewayId)) : allSites;
  const missing = new Map(sites.map((s) => [s.gatewayId, new Set(s.missingProductIds)]));
  const rows = products.map((p) => withSiteFields(toProductRow(p), sites, missing));

  return (
    <ProductGrid
      rows={rows}
      categories={categories}
      brands={brands}
      gstEnabled={taxProfile.gstEnabled}
      sites={sites.map((s) => ({ gatewayId: s.gatewayId, name: s.name }))}
      initialSiteFilter={siteFilter}
    />
  );
}
