import type { Metadata } from "next";
import { getAccessReviews } from "@/server/services/access-review";
import type { AccessReview, AccessReviewLevel } from "@/lib/access-review";
import { redirect } from "next/navigation";
import { Suspense } from "react";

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
  listCustomers,
  countCustomers,
  customerStatusCounts,
  type CustomerListItem,
} from "@/server/services/customers";
import { customerStatusSchema, type CustomerStatus } from "@/lib/schemas/shared";
import { CustomerTable } from "@/components/admin/customers/CustomerTable";
import { GatewayPick } from "@/components/admin/gateway/GatewayPick";
import { customerScopeWhere, gatewayPickFor } from "@/server/auth/gateway-scope";
import { gatewayBadgeSources, listGatewaysCached } from "@/server/services/gateways";
import { gatewayBadgeFor, type GatewayBadgeSource } from "@/lib/gateway/config";

export const metadata: Metadata = {
  title: "Customers — MemoryDeals Admin",
  robots: { index: false, follow: false },
};

// Admin surface — always live so status changes reflect immediately.
export const dynamic = "force-dynamic";

function parseStatus(value: string | undefined): CustomerStatus | undefined {
  const parsed = customerStatusSchema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

/** Serialisable row shape handed to the client table (Dates -> ISO strings). */
export interface CustomerRowData {
  id: string;
  businessName: string;
  contactName: string;
  phone: string;
  email: string | null;
  gstNumber: string | null;
  city: string | null;
  status: CustomerStatus;
  notes: string | null;
  priceAccess: boolean;
  expiresAt: string | null;
  lastLoginAt: string | null;
  createdAt: string;
  /** Real (non-cancelled) orders and their lifetime payable value, paise. */
  ordersTotal: number;
  valueTotalPaise: number;
  /** Approval verdict (lib/access-review) — the same light as Requests. */
  reviewLevel: AccessReviewLevel | null;
  /** "Local" badge for gateway / local-area shops (null = none). */
  badge: string | null;
}

function toRow(
  c: CustomerListItem,
  review: AccessReview | undefined,
  badges: GatewayBadgeSource[],
): CustomerRowData {
  return {
    badge: gatewayBadgeFor(badges, c),
    ordersTotal: review?.history.ordersTotal ?? 0,
    valueTotalPaise: review?.history.valueTotalPaise ?? 0,
    reviewLevel: review?.level ?? null,
    id: c.id,
    businessName: c.businessName,
    contactName: c.contactName,
    phone: c.phone,
    email: c.email,
    gstNumber: c.gstNumber,
    city: c.city,
    status: c.status,
    notes: c.notes,
    priceAccess: c.priceAccess,
    expiresAt: c.expiresAt ? c.expiresAt.toISOString() : null,
    lastLoginAt: c.lastLoginAt ? c.lastLoginAt.toISOString() : null,
    createdAt: c.createdAt.toISOString(),
  };
}

/** Customers per page in the admin table. */
const CUSTOMERS_PAGE_SIZE = PAGE_SIZES.admin;

export default async function AdminCustomersPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; q?: string; page?: string; gw?: string }>;
}) {
  const viewer = await getViewer();
  if (!isAdmin(viewer)) {
    redirect("/admin/login");
  }

  const params = await searchParams;
  const status = parseStatus(params.status);
  const search = params.q?.trim() || undefined;
  const parsedPage = Number(params.page ?? "1");
  const page =
    Number.isFinite(parsedPage) && parsedPage > 0 ? Math.trunc(parsedPage) : 1;

  // Gateway scope (Vivek and Bittu see only Faridabad) + the Main / Faridabad
  // switch for admins who see everything.
  const gateways = await listGatewaysCached();
  const { pick, options: gwOptions } = gatewayPickFor(viewer, gateways, params.gw);
  const scope = customerScopeWhere(viewer, pick);
  const [customers, filteredTotal, counts, badges] = await Promise.all([
    listCustomers({
      status,
      search,
      scope,
      take: CUSTOMERS_PAGE_SIZE,
      skip: (page - 1) * CUSTOMERS_PAGE_SIZE,
    }),
    countCustomers({ status, search, scope }),
    customerStatusCounts(scope),
    gatewayBadgeSources(),
  ]);

  // Orders + lifetime value + verdict for this page's rows: one batched pass.
  const reviews = await getAccessReviews(customers.map((c) => c.id));
  const rows = customers.map((c) => toRow(c, reviews.get(c.id), badges));
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const pageCount = Math.max(1, Math.ceil(filteredTotal / CUSTOMERS_PAGE_SIZE));

  return (
    <AdminShell title="Customers">
      <div className="space-y-6">
        <PageHeader
          title="Customers"
          description={`${total} ${total === 1 ? "customer" : "customers"} — manage access, expiry, and details.`}
        />
        <GatewayPick
          options={gwOptions}
          active={pick}
          hrefFor={(v) => {
            const q = new URLSearchParams();
            if (status) q.set("status", status);
            if (search) q.set("q", search);
            if (v !== "all") q.set("gw", v);
            const qs = q.toString();
            return qs ? `/admin/customers?${qs}` : "/admin/customers";
          }}
        />
        <CustomerTable
          rows={rows}
          counts={counts}
          activeStatus={status ?? null}
          search={search ?? ""}
          page={page}
          pageCount={pageCount}
          total={filteredTotal}
          pageSize={CUSTOMERS_PAGE_SIZE}
        />

        {/* Module-level recent activity — subtle, admin-only, streams in. */}
        <div className="max-w-md">
          <Suspense fallback={<RecentActivityPanelSkeleton />}>
            <RecentActivityPanel entity="Customer" />
          </Suspense>
        </div>
      </div>
    </AdminShell>
  );
}
