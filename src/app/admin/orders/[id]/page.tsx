import type { ReactNode } from "react";
import type { Metadata } from "next";
import { orderInScope } from "@/server/auth/gateway-scope";
import { notFound } from "next/navigation";
import { after } from "next/server";

import { requireAdminPage } from "@/server/auth/require-admin-page";
import { assertPermission, can } from "@/server/auth/require-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { writeAudit } from "@/server/security/audit";
import { getOrder } from "@/server/services/admin-orders";
import { objectIdSchema } from "@/lib/schemas/shared";
import { getMessageKit } from "@/server/services/message-templates";
import { AdminShell } from "@/components/shell/AdminShell";
import { PageHeader } from "@/components/common";
import { OrderDetailPanel } from "@/components/admin/orders/OrderDetailPanel";
import { OrderPdfDownloadButton } from "@/components/admin/orders/OrderPdfDownloadButton";
import { OrderShippingCard } from "@/components/admin/orders/OrderShippingCard";
import { OrderShippingEditor } from "@/components/admin/orders/OrderShippingEditor";
import { MapPin } from "lucide-react";
import { prisma } from "@/server/db";
import { OTHER_COURIER, parseStoredShipping, type ShippingDetails } from "@/lib/shipping";
import { getShippingSettings } from "@/server/services/store-settings";
import type { OrderDetailDTO } from "@/server/actions/admin-orders";
import { orderRevisionsForAdmin } from "@/server/actions/admin-orders";
import { canAdminEditOrder } from "@/lib/order-edits";
import { toOrderBillingView } from "@/components/orders/billing/types";

export const metadata: Metadata = {
  title: "Order",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function AdminOrderDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const viewer = await requireAdminPage();
  await assertPermission(viewer, PERMISSIONS.CUSTOMERS_VIEW);

  const { id } = await params;
  const parsed = objectIdSchema.safeParse(id);
  if (!parsed.success) {
    notFound();
  }

  // A scoped admin (e.g. Faridabad team) only opens orders of their own shops.
  if (!(await orderInScope(viewer, parsed.data))) {
    notFound();
  }
  const detail = await getOrder(parsed.data);
  if (!detail) {
    notFound();
  }

  // Opening an order (with buyer contact + full snapshot) is an explicit,
  // audited admin access — but the admin must not WAIT for the audit write.
  // It used to be awaited inline, adding a full round-trip to Atlas before a
  // single byte of HTML was sent, which is most of why this page felt slow
  // from the queue. after() still writes the record; it just runs once the
  // response has been flushed.
  after(async () => {
    try {
      await writeAudit({
        actorType: "admin",
        actorId: viewer.adminId,
        action: "order.view",
        entity: "Order",
        entityId: detail.id,
      });
    } catch (error) {
      // An audit failure must never take the page down with it.
      console.error("[admin/orders] order.view audit failed:", error);
    }
  });

  const revisions = await orderRevisionsForAdmin(detail.id);

  const order: OrderDetailDTO = {
    id: detail.id,
    orderNumber: detail.orderNumber,
    status: detail.status,
    version: detail.version,
    editedAt: detail.editedAt ? detail.editedAt.toISOString() : null,
    editable: canAdminEditOrder(detail.status),
    itemCount: detail.itemCount,
    subtotalPaise: detail.subtotalPaise,
    couponCode: detail.couponCode,
    discountPaise: detail.discountPaise,
    delivery: detail.delivery,
    deliveryChargePaise: detail.deliveryChargePaise,
    accessExtension: detail.accessExtension,
    tracking: detail.tracking,
    placedAt: detail.placedAt.toISOString(),
    updatedAt: detail.updatedAt.toISOString(),
    fulfilledAt: detail.fulfilledAt ? detail.fulfilledAt.toISOString() : null,
    customer: detail.customer
      ? {
          id: detail.customer.id,
          businessName: detail.customer.businessName,
          contactName: detail.customer.contactName,
          phone: detail.customer.phone,
          city: detail.customer.city,
        }
      : null,
    items: detail.items.map((line) => ({
      productId: line.productId,
      variantId: line.variantId,
      name: line.name,
      sku: line.sku,
      brand: line.brand,
      variantLabel: line.variantLabel,
      imageUrl: line.imageUrl,
      quantity: line.quantity,
      unitPricePaise: line.unitPricePaise,
      lineTotalPaise: line.lineTotalPaise,
      breakdown: line.breakdown ?? null,
      note: line.note ?? null,
      attachments: line.attachments ?? null,
      tax: line.tax
        ? {
            hsnCode: line.tax.hsnCode,
            gstRateBps: line.tax.gstRateBps,
            taxInclusive: line.tax.treatment === "TAX_INCLUSIVE",
            taxablePaise: line.tax.taxablePaise,
            taxPaise: line.tax.taxPaise,
            cgstPaise: line.tax.cgstPaise,
            sgstPaise: line.tax.sgstPaise,
            igstPaise: line.tax.igstPaise,
            grossPaise: line.tax.grossPaise,
          }
        : null,
    })),
    note: detail.note,
    adminNote: detail.adminNote,
    tax: detail.tax
      ? {
          supplyType: detail.tax.supplyType,
          sellerStateCode: detail.tax.sellerStateCode,
          sellerGstin: detail.tax.sellerGstin,
          placeOfSupplyStateCode: detail.tax.placeOfSupplyStateCode,
          totalTaxablePaise: detail.tax.totalTaxablePaise,
          totalCgstPaise: detail.tax.totalCgstPaise,
          totalSgstPaise: detail.tax.totalSgstPaise,
          totalIgstPaise: detail.tax.totalIgstPaise,
          totalTaxPaise: detail.tax.totalTaxPaise,
          roundOffPaise: detail.tax.roundOffPaise,
          grandTotalPaise: detail.tax.grandTotalPaise,
          hsnSummary: detail.tax.hsnSummary.map((r) => ({
            hsnCode: r.hsnCode,
            gstRateBps: r.gstRateBps,
            taxablePaise: r.taxablePaise,
            taxPaise: r.taxPaise,
            cgstPaise: r.cgstPaise,
            sgstPaise: r.sgstPaise,
            igstPaise: r.igstPaise,
          })),
        }
      : null,
    billing: toOrderBillingView(detail.billing, detail.orderNumber),
  };

  // Delivery details: the team can add or fix them (needs Edit customers).
  // The settings also give the courier slip's paper (Print slip's default).
  const shippingSettings = await getShippingSettings();
  let editor: ReactNode = null;
  if (await can(viewer, PERMISSIONS.CUSTOMERS_EDIT)) {
    const [{ couriers }, shop] = await Promise.all([
      Promise.resolve(shippingSettings),
      detail.customer
        ? prisma.customer.findUnique({ where: { id: detail.customer.id }, select: { shippingDetails: true } })
        : Promise.resolve(null),
    ]);
    const c = detail.customer;
    const initial: ShippingDetails = detail.shipping ??
      parseStoredShipping(shop?.shippingDetails) ?? {
        shopName: c?.businessName ?? "",
        customerName: c?.contactName ?? "",
        address: "",
        landmark: "",
        city: c?.city ?? "",
        state: "",
        pin: "",
        mobile: (c?.phone ?? "").replace(/\D/g, "").slice(-10),
        altMobile: "",
        courier: couriers[0] ?? OTHER_COURIER,
        courierOther: "",
      };
    editor = (
      <OrderShippingEditor orderId={order.id} initial={initial} couriers={couriers} mode={detail.shipping ? "edit" : "add"} />
    );
  }

  return (
    <AdminShell title={`Order #${order.orderNumber}`}>
      <div className="space-y-6">
        <PageHeader
          title={`Order #${order.orderNumber}`}
          backHref="/admin/orders"
          backLabel="Orders"
          actions={<OrderPdfDownloadButton orderId={order.id} />}
        />
        {detail.shipping ? (
          <OrderShippingCard
            orderId={order.id}
            shipping={detail.shipping}
            action={editor}
            slipSize={shippingSettings.slipSize}
          />
        ) : (
          <section className="flex flex-col gap-3 rounded-xl border border-dashed bg-card p-4 sm:flex-row sm:items-center">
            <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
              <MapPin className="size-4" aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="text-sm font-semibold">No delivery address on this order</h2>
              <p className="text-xs text-muted-foreground">Add the address and PIN so the bill and courier slip show it.</p>
            </div>
            {editor}
          </section>
        )}
        <OrderDetailPanel order={order} revisions={revisions} kit={await getMessageKit()} />
      </div>
    </AdminShell>
  );
}
