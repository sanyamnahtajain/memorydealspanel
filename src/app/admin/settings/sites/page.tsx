import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight, Globe, Plus } from "lucide-react";

import { requirePermissionPage } from "@/server/auth/permissions";
import { PERMISSIONS } from "@/lib/permissions";
import { prisma } from "@/server/db";
import { AdminShell } from "@/components/shell/AdminShell";
import { PageHeader } from "@/components/common";
import { EmptyState } from "@/components/common/EmptyState";
import { buttonVariants } from "@/components/ui/button";

export const metadata: Metadata = {
  title: "Sites — MemoryDeals Admin",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

/**
 * Admin › Settings › Sites: the extra storefronts (gateways) such as
 * Faridabad, each with its own address, codes, rates and team. The main site
 * is not listed: it is everything without a site.
 */
export default async function AdminSitesPage() {
  await requirePermissionPage(PERMISSIONS.SETTINGS_MANAGE);
  const [sites, counts] = await Promise.all([
    prisma.gateway.findMany({ orderBy: { createdAt: "asc" }, select: { id: true, name: true, host: true, isActive: true } }),
    prisma.customer.groupBy({ by: ["gatewayId"], _count: { _all: true } }),
  ]);
  const shopsBy = new Map(counts.map((c) => [c.gatewayId ?? "", c._count._all]));

  return (
    <AdminShell title="Sites">
      <div className="space-y-6">
        <PageHeader
          title="Sites"
          description="Extra storefronts like Faridabad: their own address, shop codes, rates and team, on the same catalogue."
          backHref="/admin/settings"
          backLabel="Settings"
        />
        <Link href="/admin/settings/sites/new" className={buttonVariants({ variant: "default" })}>
          <Plus className="size-4" aria-hidden /> Add a site
        </Link>
        {sites.length === 0 ? (
          <EmptyState
            title="No extra sites yet"
            description="Add one for an area that needs its own rates, like Faridabad."
          />
        ) : (
          <ul className="max-w-3xl divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
            {sites.map((s) => (
              <li key={s.id}>
                <Link
                  href={`/admin/settings/sites/${s.id}`}
                  className="flex min-h-16 items-center gap-3 px-4 py-3 outline-none hover:bg-muted focus-visible:bg-muted"
                >
                  <Globe className="size-5 shrink-0 text-primary" aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">
                      {s.name}
                      {s.isActive ? null : (
                        <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">Off</span>
                      )}
                    </span>
                    <span className="block truncate text-sm text-muted-foreground">
                      {s.host} · {shopsBy.get(s.id) ?? 0} shops
                    </span>
                  </span>
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </AdminShell>
  );
}
