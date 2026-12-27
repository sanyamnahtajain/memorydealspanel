import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { resolveViewer } from "@/server/auth/viewer";
import { canSeePrices, isCustomer } from "@/server/types/viewer";
import { getCustomerOrderByNumber } from "@/server/services/admin-orders";
import { courierLabel, shippingAddressLines } from "@/lib/shipping";
import { listOrderRevisions, toOrderRevisionDTO } from "@/server/services/order-edits";
import { cartCountForViewer } from "@/server/services/cart";
import { APP_NAME } from "@/lib/constants";
import { StorefrontShell } from "@/components/shell/StorefrontShell";
import { PageHeader } from "@/components/common/PageHeader";
import { FadeUp } from "@/components/motion/primitives";
import { OrderDetailView } from "@/components/storefront/orders/OrderDetailView";
import type {
  OrderHistoryDetail,
  OrderHistoryLine,
} from "@/components/storefront/orders/types";
import { toOrderBillingView } from "@/components/orders/billing/types";

export const metadata: Metadata = {
  title: `Order — ${APP_NAME}`,
  robots: { index: false, follow: false },
};

// Per-request session state + gated prices; never cache.
export const dynamic = "force-dynamic";

/**
 * Single order detail (customer).
 *
 * OWNERSHIP / IDOR: the order is fetched by `{ customerId, orderNumber }` where
 * `customerId` comes from the session (never the URL). A guessed orderNumber
 * that isn't the viewer's own resolves to nothing → 404. `adminNote` is never
 * selected on this path.
 *
 * PRICE GATE: prices are attached to the snapshot ONLY when
 * `canSeePrices(viewer)`. A lapsed customer sees the structure with prices
 * locked — no amount ever enters the payload for them.
 */
export default async function OrderDetailPage({
  params,
}: {
  params: Promise<{ orderNumber: string }>;
}) {
  const viewer = await resolveViewer();
  if (!isCustomer(viewer)) {
    redirect(viewer.kind === "admin" ? "/admin/orders" : "/account/login");
  }

  const { orderNumber } = await params;
  const decoded = decodeURIComponent(orderNumber);

  const order = await getCustomerOrderByNumber(viewer.customerId, decoded);
  if (!order) {
    notFound();
  }

  const priced = canSeePrices(viewer);
  const revisions = (await listOrderRevisions(order.id)).map((r) => toOrderRevisionDTO(r, priced));

  const items: OrderHistoryLine[] = order.items.map((line) => ({
    productId: line.productId,
    variantId: line.variantId,
    name: line.name,
    sku: line.sku,
    brand: line.brand,
    variantLabel: line.variantLabel,
    breakdown: line.breakdown ?? null,
    note: line.note ?? null,
    attachments: line.attachments ?? null,
    imageUrl: line.imageUrl,
    quantity: line.quantity,
    unitPricePaise: priced ? line.unitPricePaise : null,
    lineTotalPaise: priced ? line.lineTotalPaise : null,
    // GST amounts are prices — attach ONLY for a priced viewer.
    tax:
      priced && line.tax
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
  }));

  const detail: OrderHistoryDetail = {
    orderNumber: order.orderNumber,
    status: order.status,
    version: order.version,
    editedAt: order.editedAt ? order.editedAt.toISOString() : null,
    itemCount: order.itemCount,
    subtotalPaise: priced ? order.subtotalPaise : null,
    couponCode: order.couponCode,
    discountPaise: priced ? order.discountPaise : 0,
    placedAt: order.placedAt.toISOString(),
    updatedAt: order.updatedAt.toISOString(),
    note: order.note,
    items,
    priced,
    // The whole GST breakup is a price document — gated to a priced viewer.
    tax:
      priced && order.tax
        ? {
            supplyType: order.tax.supplyType,
            sellerStateCode: order.tax.sellerStateCode,
            sellerGstin: order.tax.sellerGstin,
            placeOfSupplyStateCode: order.tax.placeOfSupplyStateCode,
            totalTaxablePaise: order.tax.totalTaxablePaise,
            totalCgstPaise: order.tax.totalCgstPaise,
            totalSgstPaise: order.tax.totalSgstPaise,
            totalIgstPaise: order.tax.totalIgstPaise,
            totalTaxPaise: order.tax.totalTaxPaise,
            roundOffPaise: order.tax.roundOffPaise,
            grandTotalPaise: order.tax.grandTotalPaise,
            hsnSummary: order.tax.hsnSummary.map((r) => ({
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
    // Bucket subtotals/discounts are prices — attach ONLY for a priced viewer.
    billing: priced ? toOrderBillingView(order.billing, order.orderNumber) : null,
    delivery: order.delivery,
    deliveryChargePaise: order.deliveryChargePaise,
    // Courier tracking is not a price — never gated. Null until it ships.
    tracking: order.tracking
      ? {
          courierName: order.tracking.courierName,
          trackingId: order.tracking.trackingId,
          url: order.tracking.url,
        }
      : null,
    revisions,
  };

  const cartCount = await cartCountForViewer(viewer);

  return (
    <StorefrontShell cartCount={cartCount}>
      <div className="mx-auto w-full max-w-3xl py-6 sm:py-8">
        <FadeUp>
          <PageHeader
            title="Order details"
            backHref="/account/orders"
            backLabel="Your orders"
          />
        </FadeUp>
        <div className="mt-6">
          <FadeUp delay={0.05}>
            <OrderDetailView detail={detail} />
          </FadeUp>
          {order.shipping ? (
            <FadeUp delay={0.08}>
              <section className="mt-4 rounded-xl border bg-card p-4 text-sm" aria-labelledby="order-ship-title">
                <h2 id="order-ship-title" className="font-semibold">
                  Delivery to
                </h2>
                <p className="mt-1 font-medium">{order.shipping.shopName}</p>
                <p className="text-muted-foreground">{order.shipping.customerName}</p>
                {shippingAddressLines(order.shipping).map((l) => (
                  <p key={l} className="break-words">
                    {l}
                  </p>
                ))}
                <p className="mt-1 text-muted-foreground">
                  Mobile {order.shipping.mobile}
                  {order.shipping.altMobile ? `, ${order.shipping.altMobile}` : ""} · Courier{" "}
                  {courierLabel(order.shipping)}
                </p>
              </section>
            </FadeUp>
          ) : null}
        </div>
      </div>
    </StorefrontShell>
  );
}
