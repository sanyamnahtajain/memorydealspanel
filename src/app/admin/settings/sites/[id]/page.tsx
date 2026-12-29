import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { requirePermissionPage } from "@/server/auth/permissions";
import { PERMISSIONS } from "@/lib/permissions";
import { prisma } from "@/server/db";
import { loadGatewayForEdit } from "@/server/services/gateways";
import { AdminShell } from "@/components/shell/AdminShell";
import { PageHeader } from "@/components/common";
import { GatewayForm, type GatewayFormInitial } from "@/components/admin/settings/GatewayForm";
import { SiteShopsPanel } from "@/components/admin/settings/SiteShopsPanel";
import { listAreaShopsOnMainSite, listShopsOnSite } from "@/server/services/gateway-moves";
import { getSiteCoverage } from "@/server/services/site-prices";
import { SitePricesCard } from "@/components/admin/site-prices/SitePricesCard";

export const metadata: Metadata = {
  title: "Site — MemoryDeals Admin",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

/** The starting point for a new site: the Faridabad defaults Raghav agreed. */
const NEW_SITE: GatewayFormInitial = {
  name: "",
  slug: "",
  host: "",
  isActive: true,
  badgeLabel: "Local",
  notice: "",
  welcome: "",
  localCities: [],
  entryCodes: [],
  rules: [],
  roundToRupees: 1,
  deliveryCharge: false,
  billingGroups: false,
  coupons: false,
  priceOffers: false,
  courierDetails: false,
  defaultAccessDays: 30,
  teamAdminIds: [],
};

export default async function AdminSitePage({ params }: { params: Promise<{ id: string }> }) {
  await requirePermissionPage(PERMISSIONS.SETTINGS_MANAGE);
  const { id: raw } = await params;
  const isNew = raw === "new";
  if (!isNew && !/^[a-f0-9]{24}$/.test(raw)) notFound();

  const [data, brands, categories, admins] = await Promise.all([
    loadGatewayForEdit(isNew ? null : raw),
    prisma.brand.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.category.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.admin.findMany({
      where: { isActive: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true, role: { select: { isSystem: true, permissions: true } } },
    }),
  ]);
  if (!isNew && !data.gateway) notFound();

  const g = data.gateway;
  const [areaShops, siteShops, coverage] = g
    ? await Promise.all([
        listAreaShopsOnMainSite(g.id),
        listShopsOnSite(g.id),
        // A counting failure must never take the settings page down.
        getSiteCoverage(g.id).catch((error) => {
          console.error("[sites] coverage failed:", error);
          return null;
        }),
      ])
    : [[], [], null];
  const initial: GatewayFormInitial = g
    ? {
        name: g.name,
        slug: g.slug,
        host: g.host,
        isActive: g.isActive,
        badgeLabel: g.badgeLabel,
        notice: g.notice ?? "",
        welcome: g.welcome ?? "",
        localCities: g.localCities,
        entryCodes: g.entryCodes.map((c) => ({ id: c.id, code: c.code, adminId: c.adminId ?? null, label: c.label ?? null })),
        rules: data.rules,
        roundToRupees: g.roundToRupees,
        deliveryCharge: g.switches.deliveryCharge,
        billingGroups: g.switches.billingGroups,
        coupons: g.switches.coupons,
        priceOffers: g.switches.priceOffers,
        courierDetails: g.switches.courierDetails,
        defaultAccessDays: g.defaultAccessDays,
        teamAdminIds: data.teamAdminIds,
      }
    : NEW_SITE;

  // Owners always see everything, so they are not offered as site team.
  const team = admins
    .filter((a) => !(a.role?.isSystem && a.role.permissions.includes("*")))
    .map((a) => ({ id: a.id, name: a.name }));
  // Any active admin can own a code — an Owner who works one area (Raghav,
  // 29 Dec: Vivek and Bittu get full access) still gets "handled by" on the
  // shops that sign up with their code.
  const codeOwners = admins.map((a) => ({ id: a.id, name: a.name }));

  return (
    <AdminShell title={g ? g.name : "New site"}>
      <div className="space-y-6">
        <PageHeader
          title={g ? g.name : "New site"}
          description={g ? g.host : "A storefront with its own address, shop codes, rates and team."}
          backHref="/admin/settings/sites"
          backLabel="Sites"
        />
        <GatewayForm
          id={g ? g.id : null}
          initial={initial}
          brands={brands}
          categories={categories}
          admins={team}
          codeOwners={codeOwners}
          shopCount={data.shopCount}
        />
        {g ? <SitePricesCard gatewayId={g.id} siteName={g.name} coverage={coverage} /> : null}
        {g ? (
          <section className="rounded-xl border bg-card p-4 sm:p-5">
            <h2 className="font-heading text-base font-semibold">Shops on this site</h2>
            <p className="mb-4 text-sm text-muted-foreground">See which shops belong here, and move shops between this site and the main site.</p>
            <SiteShopsPanel gatewayId={g.id} siteName={g.name} siteHost={g.host} areaShops={areaShops} siteShops={siteShops} />
          </section>
        ) : null}
      </div>
    </AdminShell>
  );
}
