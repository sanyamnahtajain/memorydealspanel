import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { prisma } from "@/server/db";
import { resolveViewer } from "@/server/auth/viewer";
import { canSeePrices, isCustomer, viewerSwitches } from "@/server/types/viewer";
import { DELIVERY_RULES_OFF } from "@/lib/delivery";
import { getCart, cartCountForViewer } from "@/server/services/cart";
import { listActiveBillingGroupConfigs } from "@/server/services/billing-groups";
import type { GroupRules } from "@/components/storefront/billing/bucket-math";
import { getDeliveryRules, getCartNotice, getDeliveryTerms, getMinOrderValuePaise, getShippingSettings } from "@/server/services/store-settings";
import { parseStoredShipping, prefillShipping } from "@/lib/shipping";
import { gatewayById } from "@/server/services/gateways";
import type { DeliveryStep } from "@/components/storefront/cart/DeliveryDetailsSheet";
import { APP_NAME } from "@/lib/constants";
import { StorefrontShell } from "@/components/shell/StorefrontShell";
import { PageHeader } from "@/components/common/PageHeader";
import { EmptyState } from "@/components/common/EmptyState";
import { Button } from "@/components/ui/button";
import { FadeUp } from "@/components/motion/primitives";
import { CartView, type CartLineData } from "./CartView";

/**
 * Cart page (customer-only).
 *
 * SECURITY & GATE:
 *  - IDOR: `getCart` is scoped to the resolved customer viewer — this page can
 *    only ever show the CURRENT customer's own cart (id from the session, never
 *    the URL).
 *  - AUTH: anon/admin viewers are redirected to /account/login. A logged-in but
 *    NOT-approved (pending/expired/blocked) customer sees their saved cart but
 *    the price + place controls are locked — access is re-checked server-side
 *    on every mutation and again at placement, so the lock can't be bypassed.
 *  - PRICE GATE: line prices are computed by `getCart` ONLY when the viewer is
 *    price-authorised; otherwise every `unitPricePaise` is null and no amount is
 *    embedded on the page.
 */
export const metadata: Metadata = {
  title: `Your cart — ${APP_NAME}`,
  robots: { index: false, follow: false },
};

// Per-request session + gated prices; never cache.
export const dynamic = "force-dynamic";

export default async function CartPage() {
  const viewer = await resolveViewer();
  if (!isCustomer(viewer)) {
    redirect(viewer.kind === "admin" ? "/admin" : "/account/login");
  }

  const cart = await getCart(viewer);
  const canOrder = canSeePrices(viewer);
  // MOV drives the shortfall banner — an AMOUNT, so only for a priced viewer.
  const minOrderValuePaise = cart.priced ? await getMinOrderValuePaise() : null;
  // Header cart badge — count only for an approved customer, else undefined.
  const cartCount = await cartCountForViewer(viewer);
  // Delivery (owner request) — the terms AND the charge, from one read of the
  // rules. Shown to every customer, priced or not: it is a store-wide charge,
  // not a catalog price, so it is never gated. It is ADDED to the cart total.
  // The rules themselves go to the client so a value-banded charge tracks the
  // cart live; the server value is the first paint and the fallback. These are
  // published shipping terms, not anything gated.
  // A gateway with delivery switched off (e.g. Faridabad) shows and charges
  // nothing: the same "off" rules the server uses at placement.
  const switches = viewerSwitches(viewer);
  const deliveryRules = switches.deliveryCharge ? await getDeliveryRules() : DELIVERY_RULES_OFF;
  const delivery = switches.deliveryCharge
    ? await getDeliveryTerms(cart.subtotalPaise ?? 0)
    : { disclosure: null, chargePaise: 0 };
  // Owner's billing notice (Settings → Ordering); null hides it.
  const storeNotice = await getCartNotice();
  // A site's own notice (e.g. Faridabad: prices without GST) comes first.
  const siteNotice = viewer.gatewayId ? ((await gatewayById(viewer.gatewayId))?.notice ?? null) : null;
  const cartNotice = [siteNotice, storeNotice].filter(Boolean).join("\n\n") || null;

  // Courier details step (src/lib/shipping.ts): only for a shop that can order,
  // when the store has it on and the shop's site asks for it. Prefilled from
  // the shop's last order, or its sign-up details the first time.
  let deliveryStep: DeliveryStep | null = null;
  if (canOrder && switches.courierDetails) {
    const shipping = await getShippingSettings();
    if (shipping.enabled) {
      const shop = await prisma.customer.findUnique({
        where: { id: viewer.customerId },
        select: { businessName: true, contactName: true, phone: true, city: true, shippingDetails: true },
      });
      if (shop) {
        deliveryStep = {
          couriers: shipping.couriers,
          chargeNote: shipping.chargeNote,
          required: shipping.required,
          initial: prefillShipping(parseStoredShipping(shop.shippingDetails), shop, shipping.couriers),
        };
      }
    }
  }

  // Billing-group tiers (ids + tiers ONLY — no matcher/brand data) so the
  // client can re-run each bucket's tier math across optimistic quantity
  // changes. Only for a priced viewer whose cart was actually bucketed.
  const groupRules: GroupRules[] = cart.billing && switches.billingGroups
    ? (await listActiveBillingGroupConfigs()).flatMap((g) =>
        g.rules
          .filter((r) => r.kind === "tieredPercent")
          .map((r) => ({ groupId: g.id, tiers: r.tiers })),
      )
    : [];

  // Resolve slugs for detail links (C1's CartLine omits slug). Only real
  // product ids; a vanished product simply has no slug (non-linked line).
  const productIds = [...new Set(cart.lines.map((l) => l.productId))];
  const slugRows = productIds.length
    ? await prisma.product.findMany({
        where: { id: { in: productIds } },
        select: { id: true, slug: true },
      })
    : [];
  const slugById = new Map(slugRows.map((r) => [r.id, r.slug]));

  const lines: CartLineData[] = cart.lines.map((l) => ({
    productId: l.productId,
    variantId: l.variantId,
    name: l.name,
    sku: l.sku,
    slug: slugById.get(l.productId) ?? null,
    brand: l.brand,
    variantLabel: l.variantLabel,
    imageUrl: l.imageUrl,
    quantity: l.quantity,
    moq: l.moq,
    packMultiple: l.packMultiple,
    maxQty: l.maxQty,
    allocationRequired: l.allocationRequired,
    minPerModel: l.minPerModel,
    breakdown: l.breakdown,
    allowRequirementNotes: l.allowRequirementNotes,
    note: l.note,
    attachments: l.attachments,
    stockStatus: l.stockStatus,
    unitPricePaise: l.unitPricePaise,
    lineTotalPaise: l.lineTotalPaise,
    available: l.available,
    issues: l.issues,
    // NON-MONETARY rate + treatment so the client can keep the GST preview live
    // across optimistic quantity changes. Amounts are re-derived client-side
    // with the same integer formula; the server re-freezes at placement.
    gstRateBps: l.tax?.gstRateBps ?? null,
    taxInclusive: l.tax?.taxInclusive ?? false,
  }));

  return (
    <StorefrontShell cartCount={cartCount}>
      <div className="mx-auto w-full max-w-5xl py-6 pb-28 sm:py-8 lg:pb-8">
        <FadeUp>
          <PageHeader
            title="Your cart"
            description={
              lines.length > 0
                ? "Review your items and place a purchase request. No payment is taken now."
                : "Items you add while browsing gather here."
            }
            backHref="/account"
            backLabel="Account"
          />
        </FadeUp>

        <div className="mt-6">
          {lines.length === 0 ? (
            <FadeUp delay={0.05}>
              <EmptyState
                illustration="empty-box"
                title="Your cart is empty"
                description="Browse the catalogue and add products to build a purchase request."
                action={
                  <>
                    <Button render={<Link href="/categories" />}>
                      Browse categories
                    </Button>
                    <Button render={<Link href="/search" />} variant="outline">
                      Search products
                    </Button>
                  </>
                }
              />
            </FadeUp>
          ) : (
            <FadeUp delay={0.05}>
              <CartView
                initialLines={lines}
                initialSubtotalPaise={cart.subtotalPaise}
                priced={cart.priced}
                canOrder={canOrder}
                initialTax={cart.tax}
                minOrderValuePaise={minOrderValuePaise}
                initialBilling={cart.billing}
                groupRules={groupRules}
                deliveryDisclosure={delivery.disclosure}
                cartNotice={cartNotice}
                deliveryChargePaise={delivery.chargePaise}
                deliveryRules={deliveryRules}
                deliveryStep={deliveryStep}
              />
            </FadeUp>
          )}
        </div>
      </div>
    </StorefrontShell>
  );
}
