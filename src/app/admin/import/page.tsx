import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getViewer } from "@/server/auth/viewer";
import { isAdmin } from "@/server/types/viewer";
import { AdminShell } from "@/components/shell/AdminShell";
import { PageHeader } from "@/components/common";
import { ImportTabs } from "@/components/admin/import/ImportTabs";

export const metadata: Metadata = {
  title: "Import — MemoryDeals Admin",
  robots: { index: false, follow: false },
};

// Admin management surface — always live, never cached.
export const dynamic = "force-dynamic";

/**
 * Bulk product import (PRD F-A19) — server shell.
 *
 * Re-checks admin access (middleware bounces sessionless traffic, but a
 * customer session can still reach here), then renders the client
 * `ImportWizard`. All parsing, validation and commit run through admin-gated
 * server actions; nothing about the catalog is fetched here.
 */
export default async function AdminImportPage() {
  const viewer = await getViewer();
  if (!isAdmin(viewer)) {
    redirect("/admin/login");
  }
  // Store-wide tool: not for a team member limited to one area.
  if ((viewer.gatewayIds ?? []).length > 0) redirect("/admin/access");

  return (
    <AdminShell title="Import">
      <div className="mx-auto max-w-4xl space-y-6">
        <PageHeader
          title="Import"
          description="Bulk-add products from a spreadsheet, or attach product photos in one pass by naming each file after its product id or SKU."
        />
        <details className="rounded-lg border border-border bg-muted/30 px-4 py-3 text-sm">
          <summary className="cursor-pointer font-medium">Site prices (for example Faridabad) in a sheet</summary>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-muted-foreground">
            <li>Add a column named after the site, like &ldquo;Faridabad price&rdquo;, in rupees. Each filled cell sets that site&rsquo;s price for the row&rsquo;s SKU.</li>
            <li>An empty cell leaves the price as it is. &ldquo;-&rdquo; or 0 removes it.</li>
            <li>Products with variants are priced per variant SKU. A sheet with only SKU and site-price columns changes prices only.</li>
          </ul>
        </details>
        <ImportTabs />
      </div>
    </AdminShell>
  );
}
