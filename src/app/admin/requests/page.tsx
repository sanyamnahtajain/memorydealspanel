import type { Metadata } from "next";
import { customerScopeWhere, gatewayPickFor } from "@/server/auth/gateway-scope";
import { listGatewaysCached } from "@/server/services/gateways";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import type { Prisma } from "@prisma/client";

import { prisma } from "@/server/db";
import { getAccessReviews } from "@/server/services/access-review";
import { getViewer } from "@/server/auth/viewer";
import { isAdmin } from "@/server/types/viewer";
import { PAGE_SIZES } from "@/lib/constants";
import { AdminShell } from "@/components/shell/AdminShell";
import { PageHeader } from "@/components/common";
import {
  RecentActivityPanel,
  RecentActivityPanelSkeleton,
} from "@/components/admin/audit/RecentActivityPanel";
import {
  RequestsTabs,
  type DecidedRequest,
  type RenewalItem,
} from "@/components/admin/requests/RequestsTabs";
import type { PendingRequest } from "@/components/admin/requests/ApprovalSwipeDeck";

export const metadata: Metadata = {
  title: "Access requests — MemoryDeals Admin",
  robots: { index: false, follow: false },
};

// Admin review surface — always live so the queue reflects the latest state.
export const dynamic = "force-dynamic";

/** Decided requests shown per page in the history tab. */
const DECIDED_PAGE_SIZE = PAGE_SIZES.admin;

/** URL param carrying the decided-tab page (kept separate from any future
 * pending-tab paging so switching tabs never clobbers the other's page). */
const DECIDED_PAGE_PARAM = "dpage";

/**
 * Admin access-requests queue (server component).
 *
 * Re-checks admin (middleware bounces sessionless traffic, but a customer
 * session could still reach here), then loads pending requests for the review
 * deck and the most recent decided requests for the history tab. Each request
 * carries its customer's contact details so the client surface never needs a
 * second round-trip.
 */
export default async function AdminRequestsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const viewer = await getViewer();
  if (!isAdmin(viewer)) {
    redirect("/admin/login");
  }

  const params = await searchParams;
  const rawDecidedPage = params[DECIDED_PAGE_PARAM];
  const decidedPageParam = Number(
    (Array.isArray(rawDecidedPage) ? rawDecidedPage[0] : rawDecidedPage) ?? "1",
  );
  const decidedPage =
    Number.isFinite(decidedPageParam) && decidedPageParam > 0
      ? Math.trunc(decidedPageParam)
      : 1;

  // Free-text search + a decided-status filter, both driven by the URL so they
  // survive refreshes and are shareable. The search runs SERVER-SIDE across the
  // requester's customer fields and is applied to EVERY tab — so a needle stays
  // findable in a 100-row haystack, including in the *paginated* Decided list
  // (a client-only filter would only ever see the current page).
  const rawQuery = params.q;
  const query = (Array.isArray(rawQuery) ? rawQuery[0] : (rawQuery ?? "")).trim();

  const rawDs = params.ds;
  const dsParam = (Array.isArray(rawDs) ? rawDs[0] : (rawDs ?? "")).toLowerCase();
  const decidedStatus: "all" | "approved" | "rejected" =
    dsParam === "approved" ? "approved" : dsParam === "rejected" ? "rejected" : "all";

  // Gateway scope: Vivek and Bittu see only Faridabad requests; admins who see
  // everything can narrow with the Main / Faridabad switch (?gw=).
  const rawGw = params.gw;
  const { pick: gwPick } = gatewayPickFor(
    viewer,
    await listGatewaysCached(),
    Array.isArray(rawGw) ? rawGw[0] : rawGw,
  );
  const scopeWhere = customerScopeWhere(viewer, gwPick);
  const searchWhere: Prisma.CustomerWhereInput = query
    ? {
        OR: [
          { businessName: { contains: query, mode: "insensitive" } },
          { contactName: { contains: query, mode: "insensitive" } },
          { phone: { contains: query, mode: "insensitive" } },
          { city: { contains: query, mode: "insensitive" } },
          { gstNumber: { contains: query, mode: "insensitive" } },
        ],
      }
    : {};
  const customerWhere: Prisma.CustomerWhereInput | undefined =
    Object.keys(scopeWhere).length || query ? { ...scopeWhere, ...searchWhere } : undefined;

  const withSearch = (
    where: Prisma.AccessRequestWhereInput,
  ): Prisma.AccessRequestWhereInput =>
    customerWhere ? { ...where, customer: customerWhere } : where;

  const decidedStatuses: ("APPROVED" | "REJECTED")[] =
    decidedStatus === "approved"
      ? ["APPROVED"]
      : decidedStatus === "rejected"
        ? ["REJECTED"]
        : ["APPROVED", "REJECTED"];

  const decidedWhere: Prisma.AccessRequestWhereInput = withSearch({
    status: { in: decidedStatuses },
  });

  const [pendingRows, snoozedRows, decidedRows, decidedTotal] = await Promise.all([
    prisma.accessRequest.findMany({
      where: withSearch({ status: "PENDING" }),
      // Newest first (owner request) — with hundreds queued, the fresh ones
      // must be on top, not a scroll away.
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        customerId: true,
        renewal: true,
        // A "connect my Google sign-in" request — the admin is the one who
        // authorises the link, so the queue must say so.
        linkGoogleEmail: true,
        createdAt: true,
        customer: {
          select: {
            businessName: true,
            contactName: true,
            phone: true,
            gstNumber: true,
            city: true,
          },
        },
      },
    }),
    prisma.accessRequest.findMany({
      where: withSearch({ status: "SNOOZED" }),
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        customerId: true,
        renewal: true,
        // A "connect my Google sign-in" request — the admin is the one who
        // authorises the link, so the queue must say so.
        linkGoogleEmail: true,
        createdAt: true,
        customer: {
          select: {
            businessName: true,
            contactName: true,
            phone: true,
            gstNumber: true,
            city: true,
          },
        },
      },
    }),
    prisma.accessRequest.findMany({
      where: decidedWhere,
      orderBy: [{ decidedAt: "desc" }, { createdAt: "desc" }],
      skip: (decidedPage - 1) * DECIDED_PAGE_SIZE,
      take: DECIDED_PAGE_SIZE,
      select: {
        id: true,
        customerId: true,
        status: true,
        reason: true,
        decidedAt: true,
        createdAt: true,
        customer: {
          select: {
            businessName: true,
            contactName: true,
            phone: true,
            gstNumber: true,
            city: true,
          },
        },
      },
    }),
    prisma.accessRequest.count({ where: decidedWhere }),
  ]);

  const decidedPageCount = Math.max(1, Math.ceil(decidedTotal / DECIDED_PAGE_SIZE));

  // ---- Renewals (owner request): who needs access renewed? -----------------
  // Two states in one queue: APPROVED customers whose EFFECTIVE live access
  // lapses within the window ("expiring"), and customers already EXPIRED.
  // Effective expiry = never, if ANY live grant is unlimited; else the LATEST
  // live expiry — so a customer with a fresh long grant never shows here.
  const RENEWAL_WINDOW_DAYS = 14;
  const now = new Date();
  const renewalWindowEnd = new Date(now.getTime() + RENEWAL_WINDOW_DAYS * 86_400_000);
  const renewalCustomerSelect = {
    businessName: true,
    contactName: true,
    phone: true,
    city: true,
  } as const;

  // Order + approval history for the queue (owner request): an admin must
  // see "approved twice, never ordered" BEFORE tapping Approve. Started now so
  // it runs alongside the renewal queries instead of after them.
  const queueReviewsPromise = getAccessReviews([
    ...pendingRows.map((r) => r.customerId),
    ...snoozedRows.map((r) => r.customerId),
  ]);

  const [liveGrants, expiredGrants] = await Promise.all([
    prisma.accessGrant.findMany({
      where: {
        revokedAt: null,
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
        customer: { status: "APPROVED", ...(customerWhere ?? {}) },
      },
      select: { customerId: true, expiresAt: true, customer: { select: renewalCustomerSelect } },
    }),
    // Latest lapsed grant per EXPIRED customer (distinct on the sorted rows).
    prisma.accessGrant.findMany({
      where: { customer: { status: "EXPIRED", ...(customerWhere ?? {}) } },
      orderBy: { expiresAt: "desc" },
      distinct: ["customerId"],
      take: 200,
      select: { customerId: true, expiresAt: true, customer: { select: renewalCustomerSelect } },
    }),
  ]);

  type EffectiveRow = { expiresAt: Date | null; customer: (typeof liveGrants)[number]["customer"] };
  const effectiveByCustomer = new Map<string, EffectiveRow>();
  for (const g of liveGrants) {
    const prev = effectiveByCustomer.get(g.customerId);
    if (!prev) {
      effectiveByCustomer.set(g.customerId, { expiresAt: g.expiresAt, customer: g.customer });
    } else if (prev.expiresAt !== null) {
      // Unlimited (null) wins; otherwise keep the LATEST expiry.
      prev.expiresAt =
        g.expiresAt === null || g.expiresAt > prev.expiresAt ? g.expiresAt : prev.expiresAt;
    }
  }

  const renewals: RenewalItem[] = [
    ...[...effectiveByCustomer.entries()]
      .filter(
        (e): e is [string, EffectiveRow & { expiresAt: Date }] =>
          e[1].expiresAt !== null && e[1].expiresAt <= renewalWindowEnd,
      )
      .sort((a, b) => a[1].expiresAt.getTime() - b[1].expiresAt.getTime())
      .map(([customerId, row]) => ({
        customerId,
        businessName: row.customer.businessName,
        contactName: row.customer.contactName,
        phone: row.customer.phone,
        city: row.customer.city ?? null,
        expiresAt: row.expiresAt.toISOString(),
        state: "expiring" as const,
      })),
    ...expiredGrants.map((g) => ({
      customerId: g.customerId,
      businessName: g.customer.businessName,
      contactName: g.customer.contactName,
      phone: g.customer.phone,
      city: g.customer.city ?? null,
      expiresAt: g.expiresAt ? g.expiresAt.toISOString() : null,
      state: "expired" as const,
    })),
  ];

  // Renewal rows reuse the queue's reviews; only the rest is fetched.
  const reviews = await queueReviewsPromise;
  const renewalOnly = [
    ...renewals.map((r) => r.customerId),
    // Decided history shows orders + lifetime value too (owner request).
    ...decidedRows.map((r) => r.customerId),
  ].filter((id) => !reviews.has(id));
  for (const [id, review] of await getAccessReviews(renewalOnly)) reviews.set(id, review);
  for (const item of renewals) item.review = reviews.get(item.customerId) ?? null;

  const pending: PendingRequest[] = pendingRows.map((row) => ({
    id: row.id,
    customerId: row.customerId,
    renewal: row.renewal,
    linkGoogleEmail: row.linkGoogleEmail ?? null,
    businessName: row.customer.businessName,
    contactName: row.customer.contactName,
    phone: row.customer.phone,
    gstNumber: row.customer.gstNumber ?? null,
    city: row.customer.city ?? null,
    createdAt: row.createdAt.toISOString(),
    review: reviews.get(row.customerId) ?? null,
  }));

  const snoozed: PendingRequest[] = snoozedRows.map((row) => ({
    id: row.id,
    customerId: row.customerId,
    renewal: row.renewal,
    linkGoogleEmail: row.linkGoogleEmail ?? null,
    businessName: row.customer.businessName,
    contactName: row.customer.contactName,
    phone: row.customer.phone,
    gstNumber: row.customer.gstNumber ?? null,
    city: row.customer.city ?? null,
    createdAt: row.createdAt.toISOString(),
    review: reviews.get(row.customerId) ?? null,
  }));

  // Which decided shops can see prices RIGHT NOW (and until when) — so the
  // admin can remove access from the row itself (owner request).
  const decidedLive = await prisma.accessGrant.findMany({
    where: {
      customerId: { in: decidedRows.map((r) => r.customerId) },
      revokedAt: null,
      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      customer: { status: "APPROVED" },
    },
    select: { customerId: true, expiresAt: true },
  });
  const liveUntil = new Map<string, string | null>();
  for (const g of decidedLive) {
    const prev = liveUntil.get(g.customerId);
    if (prev === null) continue; // already unlimited
    const iso = g.expiresAt ? g.expiresAt.toISOString() : null;
    liveUntil.set(g.customerId, iso === null || prev === undefined || iso > prev ? iso : prev);
  }

  const decided: DecidedRequest[] = decidedRows.map((row) => ({
    customerId: row.customerId,
    liveAccess: liveUntil.has(row.customerId),
    liveUntil: liveUntil.get(row.customerId) ?? null,
    id: row.id,
    businessName: row.customer.businessName,
    contactName: row.customer.contactName,
    phone: row.customer.phone,
    gstNumber: row.customer.gstNumber ?? null,
    city: row.customer.city ?? null,
    // `status` is narrowed by the `in` filter above.
    status: row.status as "APPROVED" | "REJECTED",
    reason: row.reason ?? null,
    decidedAt: row.decidedAt ? row.decidedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    review: reviews.get(row.customerId) ?? null,
  }));

  // The sidebar badge + header describe the REAL backlog, so during an active
  // search (which narrows `pending`) fetch the true pending count separately.
  const pendingCount = query
    ? await prisma.accessRequest.count({
        where: Object.keys(scopeWhere).length ? { status: "PENDING", customer: scopeWhere } : { status: "PENDING" },
      })
    : pending.length;

  return (
    <AdminShell
      title="Requests"
      badges={pendingCount > 0 ? { "/admin/requests": pendingCount } : undefined}
    >
      <div className="space-y-6">
        <PageHeader
          title="Access requests"
          description={
            pendingCount > 0
              ? `${pendingCount} ${pendingCount === 1 ? "request is" : "requests are"} waiting for review.`
              : "No requests are waiting for review."
          }
        />
        <RequestsTabs
          pending={pending}
          snoozed={snoozed}
          decided={decided}
          decidedPage={decidedPage}
          decidedPageCount={decidedPageCount}
          decidedTotal={decidedTotal}
          decidedPageSize={DECIDED_PAGE_SIZE}
          decidedPageParam={DECIDED_PAGE_PARAM}
          query={query}
          decidedStatus={decidedStatus}
          renewals={renewals}
        />

        {/* Recent access decisions & grants — audited under the Customer
            entity. Subtle, admin-only, streams in behind a skeleton. */}
        <div className="max-w-md">
          <Suspense fallback={<RecentActivityPanelSkeleton />}>
            <RecentActivityPanel
              entity="Customer"
              title="Recent access activity"
            />
          </Suspense>
        </div>
      </div>
    </AdminShell>
  );
}
