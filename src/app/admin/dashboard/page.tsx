import { Suspense, cache } from "react";
import { isScoped } from "@/server/auth/gateway-scope";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import {
  AlarmClock,
  Boxes,
  ClipboardList,
  FolderTree,
  Inbox,
  PackageX,
  ShoppingBag,
  ShoppingCart,
  UserCheck,
  Users,
  MessageSquareHeart,
} from "lucide-react";

import { prisma } from "@/server/db";
import { compactRupees } from "@/lib/access-board";
import { getCartsWaiting, getEndingSoonSummary } from "@/server/services/access-board";
import { resolveViewer } from "@/server/auth/viewer";
import { isAdmin } from "@/server/types/viewer";
import { AdminShell } from "@/components/shell/AdminShell";
import { PageHeader } from "@/components/common";
import { FadeUp } from "@/components/motion/primitives";
import { PushToggle } from "@/components/admin/PushToggle";
import {
  ActivityFeed,
  AttentionStrip,
  DashboardCharts,
  DashboardChartsSkeleton,
  DashboardInsights,
  DashboardPanel,
  ExpiringList,
  MiniList,
  PanelSkeleton,
  PeriodHero,
  RangeSwitch,
  StatGrid,
  StatGridSkeleton,
  humanizeAudit,
  parseDashboardRange,
  type AttentionItem,
  type DashboardRange,
  type ExpiringGrantItem,
  type StatItem,
} from "@/components/admin/dashboard";
import { getDashboardCharts } from "@/server/services/dashboard-metrics";
import { countFeedbackDue, getFeedbackSettings } from "@/server/services/order-feedback";
import { getDashboardInsights } from "@/server/services/dashboard-insights";

export const metadata: Metadata = {
  title: "Dashboard — MemoryDeals Admin",
  robots: { index: false, follow: false },
};

// Counts and feeds are live and per-request; never cache the admin dashboard.
export const dynamic = "force-dynamic";

const numberFmt = new Intl.NumberFormat("en-IN");
const fmt = (n: number) => numberFmt.format(n);

const DAY_MS = 24 * 60 * 60 * 1000;
const EXPIRING_WINDOW_DAYS = 7;
const MOST_VIEWED_WINDOW_DAYS = 30;

/**
 * Admin dashboard (server component).
 *
 * Authoritative gate: `resolveViewer` resolves a DB-backed viewer and
 * `isAdmin` decides. Middleware bounces sessionless traffic, but a customer
 * session can still reach here — so this re-check is the real lock; non-admins
 * are redirected to the admin login. Only after that do we render the KPI,
 * activity and most-viewed sections, each of which streams in under its own
 * Suspense boundary with a matching skeleton.
 */
/**
 * Shops whose access ends in the next 7 days, counted per SHOP exactly like
 * Admin → Shop access (renewed, removed and blocked shops excluded). Cached
 * per request: the strip, the KPI card and the panel share one query.
 */
const loadEndingSoon = cache(() => getEndingSoonSummary(new Date(), 8));

export default async function AdminDashboardPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const viewer = await resolveViewer();
  if (!isAdmin(viewer)) {
    redirect("/admin/login");
  }
  // The dashboard shows store-wide sales and every shop. A team member limited
  // to one area (e.g. Faridabad) works from their scoped Shop access list.
  if (isScoped(viewer)) {
    redirect("/admin/access");
  }

  const range = parseDashboardRange((await searchParams).range);

  // Cheap, unstreamed: the counts that mean work today. They power the
  // Requests nav badge and the "needs attention" strip, so they are read
  // before anything streams.
  const [pendingRequestCount, toConfirmCount, outOfStockCount, endingSoon, carts, feedbackDue, feedbackOn] =
    await Promise.all([
      prisma.accessRequest.count({ where: { status: "PENDING" } }),
      prisma.order.count({ where: { status: "PLACED" } }),
      prisma.product.count({
        where: { deletedAt: null, status: "ACTIVE", stockStatus: "OUT_OF_STOCK" },
      }),
      loadEndingSoon(),
      getCartsWaiting(),
      countFeedbackDue(viewer),
      getFeedbackSettings().then((f) => f.enabled),
    ]);

  const attention: AttentionItem[] = [
    {
      key: "requests",
      label: pendingRequestCount === 1 ? "request to review" : "requests to review",
      value: fmt(pendingRequestCount),
      href: "/admin/requests",
      icon: <Inbox aria-hidden />,
      urgent: pendingRequestCount > 0,
    },
    {
      key: "orders",
      label: toConfirmCount === 1 ? "order to confirm" : "orders to confirm",
      value: fmt(toConfirmCount),
      href: "/admin/orders?status=PLACED",
      icon: <ShoppingBag aria-hidden />,
      urgent: toConfirmCount > 0,
    },
    {
      key: "carts",
      label: `in ${fmt(carts.shops)} ${carts.shops === 1 ? "cart" : "carts"} waiting`,
      value: compactRupees(carts.valuePaise),
      href: "/admin/access?view=carts",
      icon: <ShoppingCart aria-hidden />,
      urgent: false,
    },
    // Feedback (owner asked for it in the "out of stock" spot): shops whose
    // order went out a few days ago and haven't been asked how it went.
    ...(feedbackOn
      ? [
          {
            key: "feedback",
            label: feedbackDue === 1 ? "shop to ask for feedback" : "shops to ask for feedback",
            value: fmt(feedbackDue),
            href: "/admin/feedback",
            icon: <MessageSquareHeart aria-hidden />,
            urgent: feedbackDue > 0,
          },
        ]
      : []),
    {
      key: "stock",
      label: "out of stock",
      value: fmt(outOfStockCount),
      href: "/admin/products?stock=OUT_OF_STOCK",
      icon: <PackageX aria-hidden />,
      urgent: outOfStockCount > 0,
    },
    {
      key: "expiring",
      label: `${endingSoon.total === 1 ? "shop" : "shops"} ending in ${EXPIRING_WINDOW_DAYS}d${
        endingSoon.due > 0 ? ` · ${fmt(endingSoon.due)} follow-up${endingSoon.due === 1 ? "" : "s"} due` : ""
      }`,
      value: fmt(endingSoon.total),
      href: endingSoon.due > 0 ? "/admin/access?view=due" : "/admin/access?view=tomorrow",
      icon: <AlarmClock aria-hidden />,
      urgent: endingSoon.due > 0,
    },
  ];

  return (
    <AdminShell
      title="Dashboard"
      badges={{ "/admin/requests": pendingRequestCount }}
    >
      <div className="space-y-6">
        <PageHeader
          title="Dashboard"
          description="Trade, customers, stock and activity at a glance."
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <RangeSwitch value={range} />
              <PushToggle />
            </div>
          }
        />

        {/* Needs attention — instant (counts read above), one row of tappable
            chips that scrolls sideways on a phone. */}
        <FadeUp>
          <AttentionStrip items={attention} />
        </FadeUp>

        {/* Today / this week / this month, then the windowed trade insights.
            One streamed section: both come from the same order read. */}
        <Suspense fallback={<InsightsSkeleton />}>
          <InsightsSection days={range} />
        </Suspense>

        <Suspense fallback={<StatGridSkeleton count={6} columns={3} />}>
          <KpiSection />
        </Suspense>

        <Suspense fallback={<DashboardChartsSkeleton count={6} />}>
          <ChartsSection days={range} />
        </Suspense>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Suspense fallback={<PanelSkeleton rows={6} />}>
            <ExpiringSection />
          </Suspense>
          <Suspense fallback={<PanelSkeleton rows={5} />}>
            <MostViewedSection />
          </Suspense>
        </div>

        <Suspense fallback={<PanelSkeleton rows={6} />}>
          <ActivitySection />
        </Suspense>
      </div>
    </AdminShell>
  );
}

/* ------------------------------------------------------------------ */
/* KPI cards                                                           */
/* ------------------------------------------------------------------ */

async function KpiSection() {
  const [
    activeProducts,
    inactiveProducts,
    categoryCount,
    approvedCustomers,
    pendingCustomers,
    pendingRequests,
    endingSoon,
  ] = await Promise.all([
    prisma.product.count({ where: { deletedAt: null, status: "ACTIVE" } }),
    prisma.product.count({ where: { deletedAt: null, status: "INACTIVE" } }),
    prisma.category.count(),
    prisma.customer.count({ where: { status: "APPROVED" } }),
    prisma.customer.count({ where: { status: "PENDING" } }),
    prisma.accessRequest.count({ where: { status: "PENDING" } }),
    loadEndingSoon(),
  ]);

  const totalProducts = activeProducts + inactiveProducts;

  const items: StatItem[] = [
    {
      key: "products",
      label: "Products",
      value: fmt(totalProducts),
      icon: <Boxes aria-hidden />,
      deltaLabel: `${fmt(activeProducts)} active · ${fmt(inactiveProducts)} inactive`,
    },
    {
      key: "categories",
      label: "Categories",
      value: fmt(categoryCount),
      icon: <FolderTree aria-hidden />,
    },
    {
      key: "approved-customers",
      label: "Approved customers",
      value: fmt(approvedCustomers),
      icon: <UserCheck aria-hidden />,
    },
    {
      key: "pending-customers",
      label: "Pending customers",
      value: fmt(pendingCustomers),
      icon: <Users aria-hidden />,
    },
    {
      key: "pending-requests",
      label: "Access requests",
      value: fmt(pendingRequests),
      icon: <ClipboardList aria-hidden />,
    },
    {
      key: "expiring",
      label: `Shops ending in ${EXPIRING_WINDOW_DAYS}d`,
      value: fmt(endingSoon.total),
      icon: <AlarmClock aria-hidden />,
    },
  ];

  return <StatGrid items={items} columns={3} dense />;
}

/* ------------------------------------------------------------------ */
/* Insights charts (streamed, admin-guarded aggregations)              */
/* ------------------------------------------------------------------ */

async function ChartsSection({ days }: { days: DashboardRange }) {
  // Admin-guarded aggregation loader; every dataset resolves in parallel.
  const data = await getDashboardCharts(days);
  return <DashboardCharts data={data} />;
}

/* ------------------------------------------------------------------ */
/* Business insights (streamed, admin-guarded; one order read)         */
/* ------------------------------------------------------------------ */

async function InsightsSection({ days }: { days: DashboardRange }) {
  const data = await getDashboardInsights(days);
  return (
    <div className="space-y-8">
      <PeriodHero periods={data.trade.periods} />
      <DashboardInsights data={data} />
    </div>
  );
}

function InsightsSkeleton() {
  return (
    <div className="space-y-8" aria-hidden>
      <StatGridSkeleton count={3} columns={3} />
      <StatGridSkeleton count={6} columns={3} />
      <DashboardChartsSkeleton count={2} />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Expiring access grants (next 7 days)                                */
/* ------------------------------------------------------------------ */

async function ExpiringSection() {
  const now = new Date();
  const { rows, total, due } = await loadEndingSoon();

  const items: ExpiringGrantItem[] = rows.map((shop) => ({
    id: shop.customerId,
    businessName: shop.businessName,
    subtitle: shop.city ? `${shop.contactName} · ${shop.city}` : shop.contactName,
    expiresAt: shop.expiresAt,
    href: `/admin/customers?q=${encodeURIComponent(shop.businessName)}`,
  }));

  const description =
    total > rows.length
      ? `Soonest ${rows.length} of ${fmt(total)} shops whose access ends this week.`
      : "Shops whose access ends this week.";

  return (
    <DashboardPanel
      title={`Ending in ${EXPIRING_WINDOW_DAYS} days`}
      description={due > 0 ? `${description} ${fmt(due)} follow-up${due === 1 ? "" : "s"} due today.` : description}
      action={{ label: "Shop access", href: due > 0 ? "/admin/access?view=due" : "/admin/access?view=tomorrow" }}
    >
      <ExpiringList items={items} now={now.getTime()} />
    </DashboardPanel>
  );
}

/* ------------------------------------------------------------------ */
/* Recent activity                                                     */
/* ------------------------------------------------------------------ */

async function ActivitySection() {
  const rows = await prisma.auditLog.findMany({
    orderBy: { createdAt: "desc" },
    take: 10,
    select: {
      id: true,
      actorType: true,
      actorId: true,
      action: true,
      entity: true,
      entityId: true,
      createdAt: true,
    },
  });

  const items = rows.map(humanizeAudit);

  // Captured once at request time; `new Date()` keeps this render-pure per lint.
  const now = new Date().getTime();

  return (
    <DashboardPanel
      title="Recent activity"
      description="Latest admin and system actions."
    >
      <ActivityFeed items={items} now={now} />
    </DashboardPanel>
  );
}

/* ------------------------------------------------------------------ */
/* Most viewed products (last 30d)                                     */
/* ------------------------------------------------------------------ */

async function MostViewedSection() {
  const since = new Date(new Date().getTime() - MOST_VIEWED_WINDOW_DAYS * DAY_MS);

  // Aggregate page views per product in the window, then hydrate the top 5.
  const grouped = await prisma.pageView.groupBy({
    by: ["productId"],
    where: { createdAt: { gte: since } },
    _count: { productId: true },
    orderBy: { _count: { productId: "desc" } },
    take: 5,
  });

  const productIds = grouped.map((g) => g.productId);
  const products = productIds.length
    ? await prisma.product.findMany({
        where: { id: { in: productIds } },
        select: {
          id: true,
          name: true,
          sku: true,
          images: true,
        },
      })
    : [];

  const byId = new Map(products.map((p) => [p.id, p]));

  const items = grouped
    .map((g) => {
      const product = byId.get(g.productId);
      if (!product) return null;
      const primary =
        product.images.find((img) => img.isPrimary) ?? product.images[0];
      return {
        id: product.id,
        title: product.name,
        subtitle: product.sku,
        metric: fmt(g._count.productId),
        metricLabel: g._count.productId === 1 ? "view" : "views",
        imageUrl: primary?.thumbUrl ?? primary?.url ?? null,
        href: `/admin/products/${product.id}`,
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  return (
    <DashboardPanel
      title="Most viewed"
      description={`Top products over the last ${MOST_VIEWED_WINDOW_DAYS} days.`}
      action={{ label: "All products", href: "/admin/products" }}
    >
      <MiniList
        items={items}
        emptyTitle="No views yet"
        emptyDescription="Product views from the storefront will rank here."
      />
    </DashboardPanel>
  );
}
