import type { Metadata } from "next";

import { gatewayPickFor, orderScopeWhere } from "@/server/auth/gateway-scope";
import { gatewayBadgeSources, listGatewaysCached } from "@/server/services/gateways";
import { gatewayBadgeFor } from "@/lib/gateway/config";
import { GatewayPick } from "@/components/admin/gateway/GatewayPick";
import { requireAdminPage } from "@/server/auth/require-admin-page";
import { assertPermission } from "@/server/auth/require-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { PAGE_SIZES } from "@/lib/constants";
import { objectIdSchema } from "@/lib/schemas/shared";
import { prisma } from "@/server/db";
import {
  countOrders,
  listOrders,
  orderStatusCounts,
} from "@/server/services/admin-orders";
import { AdminShell } from "@/components/shell/AdminShell";
import { PageHeader } from "@/components/common";
import { OrderQueueTable } from "@/components/admin/orders/OrderQueueTable";
import { OrderAbuseView } from "@/components/admin/orders/OrderAbuseView";
import type { OrderRowDTO } from "@/server/actions/admin-orders";
import type { OrderStatus } from "@prisma/client";
import { ORDER_STATUSES } from "@/components/storefront/orders/order-status";

export const metadata: Metadata = {
  title: "Orders — MemoryDeals Admin",
  robots: { index: false, follow: false },
};

// Admin surface — always live so new orders + status changes reflect at once.
export const dynamic = "force-dynamic";

// Imported, not re-listed: a second copy of this list is exactly how a new
// status ends up filterable in one place and invisible in another.

function parseStatus(value: string | undefined): OrderStatus | undefined {
  return value && (ORDER_STATUSES as string[]).includes(value)
    ? (value as OrderStatus)
    : undefined;
}

const PAGE_SIZE = PAGE_SIZES.admin;

export default async function AdminOrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; q?: string; page?: string; product?: string; gw?: string }>;
}) {
  const viewer = await requireAdminPage();
  // Reads are gated on the customers-view capability (orders are a customer
  // artefact; there's no dedicated orders permission in the catalog yet).
  await assertPermission(viewer, PERMISSIONS.CUSTOMERS_VIEW);

  const params = await searchParams;
  const status = parseStatus(params.status);
  const search = params.q?.trim() || undefined;
  // Follow-up view: only orders whose lines include one product. The chip
  // needs the product's name, so resolve it (and drop a bad/unknown id).
  const productParam = objectIdSchema.safeParse(params.product);
  const productRow = productParam.success
    ? await prisma.product.findFirst({
        where: { id: productParam.data },
        select: { id: true, name: true, sku: true },
      })
    : null;
  const productId = productRow?.id;
  const parsedPage = Number(params.page ?? "1");
  const page =
    Number.isFinite(parsedPage) && parsedPage > 0 ? Math.trunc(parsedPage) : 1;

  // Gateway scope (Vivek and Bittu: Faridabad orders only) + the switch.
  const gateways = await listGatewaysCached();
  const { pick, options: gwOptions } = gatewayPickFor(viewer, gateways, params.gw);
  const scope = orderScopeWhere(viewer, pick);
  const [items, filteredTotal, counts, badges] = await Promise.all([
    listOrders({
      status,
      customer: search,
      productId,
      scope,
      take: PAGE_SIZE,
      skip: (page - 1) * PAGE_SIZE,
    }),
    countOrders({ status, customer: search, productId, scope }),
    orderStatusCounts(scope),
    gatewayBadgeSources(),
  ]);

  const rows: OrderRowDTO[] = items.map((o) => ({
    id: o.id,
    orderNumber: o.orderNumber,
    status: o.status,
    fulfilledAt: o.fulfilledAt ? o.fulfilledAt.toISOString() : null,
    itemCount: o.itemCount,
    subtotalPaise: o.subtotalPaise,
    placedAt: o.placedAt.toISOString(),
    updatedAt: o.updatedAt.toISOString(),
    customer: o.customer
      ? {
          id: o.customer.id,
          businessName: o.customer.businessName,
          contactName: o.customer.contactName,
          phone: o.customer.phone,
          city: o.customer.city,
          badge: gatewayBadgeFor(badges, { gatewayId: o.customer.gatewayId ?? null, city: o.customer.city }),
        }
      : null,
  }));

  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const pageCount = Math.max(1, Math.ceil(filteredTotal / PAGE_SIZE));

  const newCount = counts.PLACED;
  const description =
    newCount > 0
      ? `${newCount} new ${newCount === 1 ? "order" : "orders"} awaiting confirmation — ${total} total.`
      : `${total} ${total === 1 ? "order" : "orders"} — purchase requests to fulfil offline.`;

  return (
    <AdminShell title="Orders" badges={{ "/admin/orders": newCount }}>
      <div className="space-y-6">
        <PageHeader title="Orders" description={description} />

        <GatewayPick
          options={gwOptions}
          active={pick}
          hrefFor={(v) => {
            const q = new URLSearchParams();
            if (status) q.set("status", status);
            if (v !== "all") q.set("gw", v);
            const qs = q.toString();
            return qs ? `/admin/orders?${qs}` : "/admin/orders";
          }}
        />
        <OrderQueueTable
          rows={rows}
          counts={counts}
          activeStatus={status ?? null}
          search={search ?? ""}
          product={productRow}
          page={page}
          pageCount={pageCount}
          total={filteredTotal}
          pageSize={PAGE_SIZE}
        />

        <div className="max-w-md">
          <OrderAbuseView />
        </div>
      </div>
    </AdminShell>
  );
}
