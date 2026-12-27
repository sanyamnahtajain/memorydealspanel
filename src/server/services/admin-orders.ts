import { Prisma } from "@prisma/client";
import type { OrderStatus } from "@prisma/client";

import { refreshShopSummaries } from "@/server/services/shop-summary";
import { prisma } from "@/server/db";
import { orderIdsContainingProduct } from "@/server/services/product-buyers";
import { canTransition } from "@/components/storefront/orders/order-status";
import {
  toOrderTaxSnapshot,
  type OrderItemTaxSnapshot,
  type OrderTaxSnapshot,
} from "@/server/services/orders";
import {
  parseOrderBillingSnapshot,
  type OrderBillingSnapshot,
} from "@/lib/billing-groups/snapshot";
import {
  frozenDeliveryChargePaise,
  parseStoredDeliveryDisclosure,
  type DeliveryDisclosure,
} from "@/lib/delivery";
import { retractAutoExtension } from "@/server/services/access";
import {
  parseStoredTracking,
  type OrderTracking,
  type OrderTrackingWrite,
} from "@/lib/tracking";
import { parseStoredShipping, type ShippingDetails } from "@/lib/shipping";

/**
 * Order service layer — reads and status management over the `Order`
 * collection, plus the shared order-snapshot types used by BOTH the admin
 * queue and the customer order-history views.
 *
 * This is transport-agnostic. Authorization (admin permission / customer
 * ownership), validation, rate-limiting, audit and revalidation live in the
 * action layer:
 *   - admin  → `@/server/actions/admin-orders`
 *   - buyer  → `src/app/(storefront)/account/orders/actions.ts`
 *
 * ANTI-CHEAT NOTE: an `Order` is an immutable, server-computed snapshot. Every
 * line's `unitPricePaise` / `lineTotalPaise` was resolved at placement from the
 * viewer-gated DAL, so nothing here trusts (or re-reads) a live catalog price.
 * These reads only ever project the frozen snapshot.
 */

/* ----------------------------------------------------------------------- */
/* Order snapshot shape (Order.items JSON)                                 */
/* ----------------------------------------------------------------------- */

/**
 * One frozen line in an `Order.items` snapshot. Written at placement (C2) and
 * read verbatim here — later catalog edits never mutate a placed order.
 *
 * `productId` / `variantId` are retained ONLY so "reorder" can re-resolve the
 * item against the live, gated catalog (re-checking availability + the current
 * entitled price). They are never used to recompute this order's totals.
 */
export interface OrderItemSnapshot {
  productId: string;
  variantId: string | null;
  /** Product name at placement time. */
  name: string;
  sku: string;
  /** Brand label at placement time (free-text or master name), when known. */
  brand: string | null;
  /** Human variant label, e.g. "20000mAh · Black". Null for simple products. */
  variantLabel: string | null;
  /** Primary image thumbnail at placement, for the history views. */
  imageUrl: string | null;
  quantity: number;
  /** Entitled unit price (paise) frozen at placement. */
  unitPricePaise: number;
  /** quantity × unitPricePaise (paise), frozen at placement. */
  lineTotalPaise: number;
  /**
   * Frozen per-line GST breakup, or undefined for a pre-GST / kill-switch-off
   * order (those lines have no tax and render exactly as before).
   */
  tax?: OrderItemTaxSnapshot;
  /** Frozen per-model split for allocation lines, when present. */
  breakdown?: { modelName: string; qty: number }[];
  /** Frozen customer requirement note, when present. */
  note?: string;
  /** Frozen customer requirement photos, when present. */
  attachments?: { url: string }[];
}

/** Coerce a persisted breakdown array into typed rows, or undefined. */
function parseBreakdown(
  raw: unknown,
): { modelName: string; qty: number }[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const rows: { modelName: string; qty: number }[] = [];
  for (const entry of raw) {
    if (entry === null || typeof entry !== "object") continue;
    const e = entry as Record<string, unknown>;
    if (
      typeof e.modelName === "string" &&
      typeof e.qty === "number" &&
      Number.isSafeInteger(e.qty)
    ) {
      rows.push({ modelName: e.modelName, qty: e.qty });
    }
  }
  return rows.length > 0 ? rows : undefined;
}

/** Coerce persisted requirement attachments into typed rows, or undefined. */
function parseAttachments(raw: unknown): { url: string }[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const rows: { url: string }[] = [];
  for (const entry of raw) {
    if (entry === null || typeof entry !== "object") continue;
    const e = entry as Record<string, unknown>;
    if (typeof e.url === "string") rows.push({ url: e.url });
  }
  return rows.length > 0 ? rows : undefined;
}

/** Coerce a persisted per-line GST blob into a typed snapshot, or undefined. */
function parseLineTax(raw: unknown): OrderItemTaxSnapshot | undefined {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const t = raw as Record<string, unknown>;
  const num = (v: unknown): number | null =>
    typeof v === "number" && Number.isSafeInteger(v) ? v : null;
  const gstRateBps = num(t.gstRateBps);
  const taxablePaise = num(t.taxablePaise);
  const taxPaise = num(t.taxPaise);
  const grossPaise = num(t.grossPaise);
  const cgstPaise = num(t.cgstPaise) ?? 0;
  const sgstPaise = num(t.sgstPaise) ?? 0;
  const igstPaise = num(t.igstPaise) ?? 0;
  const treatment =
    t.treatment === "TAX_INCLUSIVE" || t.treatment === "TAX_EXCLUSIVE"
      ? t.treatment
      : null;
  if (
    gstRateBps === null ||
    taxablePaise === null ||
    taxPaise === null ||
    grossPaise === null ||
    treatment === null
  ) {
    return undefined;
  }
  return {
    hsnCode: typeof t.hsnCode === "string" ? t.hsnCode : null,
    gstRateBps,
    treatment,
    taxablePaise,
    taxPaise,
    cgstPaise,
    sgstPaise,
    igstPaise,
    grossPaise,
  };
}

/**
 * Runtime coercion of the `Order.items` JSON blob into a typed, defensively
 * validated snapshot array. A malformed/legacy line is dropped rather than
 * throwing, so a single bad row never blanks an entire order view.
 */
export function parseOrderItems(raw: Prisma.JsonValue): OrderItemSnapshot[] {
  if (!Array.isArray(raw)) return [];
  const out: OrderItemSnapshot[] = [];
  for (const entry of raw) {
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
      continue;
    }
    const o = entry as Record<string, unknown>;
    const productId = typeof o.productId === "string" ? o.productId : null;
    const name = typeof o.name === "string" ? o.name : null;
    const sku = typeof o.sku === "string" ? o.sku : "";
    const quantity =
      typeof o.quantity === "number" && Number.isSafeInteger(o.quantity)
        ? o.quantity
        : null;
    const unitPricePaise =
      typeof o.unitPricePaise === "number" &&
      Number.isSafeInteger(o.unitPricePaise)
        ? o.unitPricePaise
        : null;
    if (productId === null || name === null || quantity === null || unitPricePaise === null) {
      continue;
    }
    const lineTotalPaise =
      typeof o.lineTotalPaise === "number" &&
      Number.isSafeInteger(o.lineTotalPaise)
        ? o.lineTotalPaise
        : unitPricePaise * quantity;
    out.push({
      productId,
      variantId: typeof o.variantId === "string" ? o.variantId : null,
      name,
      sku,
      brand: typeof o.brand === "string" ? o.brand : null,
      variantLabel: typeof o.variantLabel === "string" ? o.variantLabel : null,
      imageUrl: typeof o.imageUrl === "string" ? o.imageUrl : null,
      quantity,
      unitPricePaise,
      lineTotalPaise,
      ...(parseLineTax(o.tax) ? { tax: parseLineTax(o.tax) } : {}),
      ...(parseBreakdown(o.breakdown) ? { breakdown: parseBreakdown(o.breakdown) } : {}),
      ...(typeof o.note === "string" && o.note.trim() !== ""
        ? { note: o.note }
        : {}),
      ...(parseAttachments(o.attachments)
        ? { attachments: parseAttachments(o.attachments) }
        : {}),
    });
  }
  return out;
}

/* ----------------------------------------------------------------------- */
/* Serialized read shapes                                                  */
/* ----------------------------------------------------------------------- */

/** Compact customer summary embedded in admin order rows/detail. */
export interface OrderCustomerSummary {
  id: string;
  businessName: string;
  contactName: string;
  phone: string;
  city: string | null;
  /** The shop's gateway (null = main site), for the "Local" badge. */
  gatewayId?: string | null;
}

/** Row shape for the admin orders queue and the customer history list. */
export interface OrderListItem {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  itemCount: number;
  subtotalPaise: number;
  placedAt: Date;
  updatedAt: Date;
  /** When the order entered FULFILLED — the "completed" moment. */
  fulfilledAt: Date | null;
  /** Present only on admin reads. */
  customer?: OrderCustomerSummary;
}

/**
 * The frozen "+N days" auto-extension an order granted at placement, read
 * back for the admin drawer. `retracted` is true once the admin took the
 * days back (the stamp survives on the order for the audit trail).
 */
export interface OrderAccessExtension {
  days: number;
  /** ISO timestamp the grant ran to after this order's extension. */
  expiresAt: string;
  retracted: boolean;
}

/** Defensive read of the frozen Order.accessExtension JSON. */
function parseOrderAccessExtension(raw: unknown): OrderAccessExtension | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const e = raw as Record<string, unknown>;
  if (typeof e.days !== "number" || !Number.isFinite(e.days) || e.days <= 0) {
    return null;
  }
  if (typeof e.expiresAt !== "string") return null;
  return {
    days: e.days,
    expiresAt: e.expiresAt,
    retracted: typeof e.retractedAt === "string",
  };
}

/** Full order detail (snapshot + notes + customer for admin). */
export interface OrderDetail extends OrderListItem {
  /** Optimistic-concurrency token for edits; 1 = as placed (see order-edits). */
  version: number;
  /** When the order was last edited after placement, or null. */
  editedAt: Date | null;
  items: OrderItemSnapshot[];
  note: string | null;
  adminNote: string | null;
  /** Coupon frozen at placement, when one applied. */
  couponCode: string | null;
  /** Order-level discount off the goods subtotal (paise); 0 when none. */
  discountPaise: number;
  /** Frozen order-level GST snapshot, or null for a pre-GST order. */
  tax: OrderTaxSnapshot | null;
  /** Frozen billing-group snapshot, or null for a pre-feature order. */
  billing: OrderBillingSnapshot | null;
  /** Delivery disclosure frozen at placement, or null when none applied. */
  delivery: DeliveryDisclosure | null;
  /**
   * The delivery CHARGE frozen at placement (integer paise); 0 on an order
   * placed before delivery became a real money line, or with it off.
   */
  deliveryChargePaise: number;
  /** The "+N days" access extension this order granted, when it did. */
  accessExtension: OrderAccessExtension | null;
  /**
   * Courier tracking the admin attached after dispatch, or null for every
   * order the parcel hasn't shipped on (and every legacy order).
   */
  tracking: OrderTracking | null;
  /** Courier details the shop gave at checkout (null when the step was off). */
  shipping: ShippingDetails | null;
}

/** The full set of Order GST columns needed to rebuild the frozen snapshot. */
const ORDER_TAX_SELECT = {
  taxApplied: true,
  supplyType: true,
  placeOfSupplyStateCode: true,
  sellerStateCode: true,
  sellerGstin: true,
  totalTaxablePaise: true,
  totalCgstPaise: true,
  totalSgstPaise: true,
  totalIgstPaise: true,
  totalTaxPaise: true,
  roundOffPaise: true,
  grandTotalPaise: true,
  hsnSummary: true,
} satisfies Prisma.OrderSelect;

const CUSTOMER_SUMMARY_SELECT = {
  id: true,
  businessName: true,
  contactName: true,
  phone: true,
  city: true,
  gatewayId: true,
} satisfies Prisma.CustomerSelect;

const LIST_SELECT = {
  id: true,
  orderNumber: true,
  status: true,
  itemCount: true,
  subtotalPaise: true,
  placedAt: true,
  updatedAt: true,
  fulfilledAt: true,
} satisfies Prisma.OrderSelect;

const ADMIN_LIST_SELECT = {
  ...LIST_SELECT,
  customer: { select: CUSTOMER_SUMMARY_SELECT },
} satisfies Prisma.OrderSelect;

type AdminListRow = Prisma.OrderGetPayload<{ select: typeof ADMIN_LIST_SELECT }>;

function toCustomerSummary(
  c: AdminListRow["customer"],
): OrderCustomerSummary {
  return {
    id: c.id,
    businessName: c.businessName,
    contactName: c.contactName,
    phone: c.phone,
    city: c.city ?? null,
    gatewayId: c.gatewayId ?? null,
  };
}

function toAdminListItem(row: AdminListRow): OrderListItem {
  return {
    id: row.id,
    orderNumber: row.orderNumber,
    status: row.status,
    itemCount: row.itemCount,
    subtotalPaise: row.subtotalPaise,
    placedAt: row.placedAt,
    updatedAt: row.updatedAt,
    fulfilledAt: row.fulfilledAt ?? null,
    customer: toCustomerSummary(row.customer),
  };
}

/* ----------------------------------------------------------------------- */
/* Admin: list / count / detail                                            */
/* ----------------------------------------------------------------------- */

export interface ListOrdersFilter {
  /** Restrict to a single status. */
  status?: OrderStatus;
  /** Case-insensitive match on business/contact name, phone, or orderNumber. */
  customer?: string;
  /** Only orders whose frozen lines include this product (follow-up view). */
  productId?: string;
  /** Max rows to return. */
  take?: number;
  /** Rows to skip (offset pagination). */
  skip?: number;
  /** Gateway scope of the admin asking (src/server/auth/gateway-scope.ts orderScopeWhere). */
  scope?: Prisma.OrderWhereInput;
}

/** Build the admin WHERE clause shared by list + count so they stay in sync. */
function buildAdminWhere(
  filter: Pick<ListOrdersFilter, "status" | "customer" | "scope">,
  /** Pre-resolved ids when filtering by product (JSON lines are not filterable in Prisma on Mongo). */
  orderIds?: string[],
): Prisma.OrderWhereInput {
  const where: Prisma.OrderWhereInput = {};
  if (filter.status) {
    where.status = filter.status;
  }
  if (orderIds) {
    where.id = { in: orderIds };
  }
  const q = filter.customer?.trim();
  if (q) {
    where.OR = [
      { orderNumber: { contains: q, mode: "insensitive" } },
      {
        customer: {
          is: {
            OR: [
              { businessName: { contains: q, mode: "insensitive" } },
              { contactName: { contains: q, mode: "insensitive" } },
              { phone: { contains: q, mode: "insensitive" } },
            ],
          },
        },
      },
    ];
  }
  if (filter.scope && Object.keys(filter.scope).length > 0) {
    where.AND = [filter.scope];
  }
  return where;
}

/** List orders for the admin queue, newest first, with customer summaries. */
export async function listOrders(
  filter: ListOrdersFilter = {},
): Promise<OrderListItem[]> {
  const orderIds = filter.productId ? await orderIdsContainingProduct(filter.productId) : undefined;
  const rows = await prisma.order.findMany({
    where: buildAdminWhere(filter, orderIds),
    select: ADMIN_LIST_SELECT,
    orderBy: { placedAt: "desc" },
    take: filter.take,
    skip: filter.skip,
  });
  return rows.map(toAdminListItem);
}

/** Count orders matching the same filter (for pagination). */
export async function countOrders(
  filter: Pick<ListOrdersFilter, "status" | "customer" | "productId" | "scope"> = {},
): Promise<number> {
  const orderIds = filter.productId ? await orderIdsContainingProduct(filter.productId) : undefined;
  return prisma.order.count({ where: buildAdminWhere(filter, orderIds) });
}

/** Aggregate order counts per status (for the queue header + new-badge). */
export async function orderStatusCounts(
  scope: Prisma.OrderWhereInput = {},
): Promise<Record<OrderStatus, number>> {
  const grouped = await prisma.order.groupBy({
    by: ["status"],
    where: scope,
    _count: { _all: true },
  });
  const counts: Record<OrderStatus, number> = {
    PLACED: 0,
    CONFIRMED: 0,
    PROCESSING: 0,
    DISPATCHED: 0,
    FULFILLED: 0,
    CANCELLED: 0,
  };
  for (const g of grouped) {
    counts[g.status] = g._count._all;
  }
  return counts;
}

/** New-orders badge count (freshly PLACED, awaiting the wholesaler). */
export async function newOrderCount(): Promise<number> {
  return prisma.order.count({ where: { status: "PLACED" } });
}

/**
 * Full order detail for the admin drawer. Reads the frozen snapshot + both
 * notes + the customer summary. Admin-only (authorization at the action layer).
 */
export async function getOrder(id: string): Promise<OrderDetail | null> {
  const row = await prisma.order.findUnique({
    where: { id },
    select: {
      ...ADMIN_LIST_SELECT,
      ...ORDER_TAX_SELECT,
      items: true,
      version: true,
      editedAt: true,
      note: true,
      adminNote: true,
      couponCode: true,
      discountPaise: true,
      groupDiscountPaise: true,
      billingGroups: true,
      deliveryDisclosure: true,
      deliveryChargePaise: true,
      accessExtension: true,
      tracking: true,
      shippingDetails: true,
    },
  });
  if (!row) return null;
  return {
    ...toAdminListItem(row),
    version: row.version ?? 1,
    editedAt: row.editedAt ?? null,
    items: parseOrderItems(row.items),
    note: row.note ?? null,
    adminNote: row.adminNote ?? null,
    couponCode: row.couponCode ?? null,
    discountPaise: row.discountPaise ?? 0,
    tax: toOrderTaxSnapshot(row),
    billing: parseOrderBillingSnapshot(row.billingGroups),
    delivery: parseStoredDeliveryDisclosure(row.deliveryDisclosure),
    deliveryChargePaise: frozenDeliveryChargePaise(row.deliveryChargePaise),
    accessExtension: parseOrderAccessExtension(row.accessExtension),
    tracking: parseStoredTracking(row.tracking),
    shipping: parseStoredShipping(row.shippingDetails),
  };
}

/* ----------------------------------------------------------------------- */
/* Admin: status transitions + notes                                       */
/* ----------------------------------------------------------------------- */

/**
 * The transition table lives in the client-safe `order-status` module (so the
 * custom admin status control can import it too); the service re-exports it and
 * enforces it authoritatively here.
 */
export {
  ORDER_STATUS_TRANSITIONS,
  canTransition,
} from "@/components/storefront/orders/order-status";

/**
 * Apply an admin status change, guarded by the transition table so an order
 * can't be moved backwards or out of a terminal state. Returns the previous
 * status (for audit) + the customer id (for the notification), or `null` when
 * the order doesn't exist or the transition is illegal.
 */
/** Statuses that come before the parcel leaves (moving back clears dispatchedAt). */
const BEFORE_DISPATCH = new Set<OrderStatus>(["PLACED", "CONFIRMED", "PROCESSING"]);

export async function setOrderStatus(
  id: string,
  next: OrderStatus,
): Promise<
  | { ok: true; from: OrderStatus; customerId: string; orderNumber: string }
  | { ok: false; reason: "not-found" | "illegal" }
> {
  const current = await prisma.order.findUnique({
    where: { id },
    select: { status: true, customerId: true, orderNumber: true, dispatchedAt: true },
  });
  if (!current) return { ok: false, reason: "not-found" };
  if (!canTransition(current.status, next)) {
    return { ok: false, reason: "illegal" };
  }
  await prisma.order.update({
    where: { id },
    data: {
      status: next,
      // The "completed" moment, stamped on the transition INTO FULFILLED.
      // updatedAt can't serve this — it moves on any later edit (tracking,
      // notes) and would silently rewrite history.
      ...(next === "FULFILLED" ? { fulfilledAt: new Date() } : {}),
      // ...and CLEARED when an order leaves FULFILLED. Staff can now move an
      // order backwards to fix a mistake, and an order that is no longer
      // complete must not keep showing a completed date.
      ...(current.status === "FULFILLED" && next !== "FULFILLED"
        ? { fulfilledAt: null }
        : {}),
      // The day it went out (feedback counts from here). Stamped once on the
      // way INTO DISPATCHED; cleared if staff move it back before dispatch.
      ...(next === "DISPATCHED" && !current.dispatchedAt ? { dispatchedAt: new Date() } : {}),
      ...(BEFORE_DISPATCH.has(next) && current.dispatchedAt ? { dispatchedAt: null } : {}),
    },
  });
  await refreshShopSummaries([current.customerId]);
  return {
    ok: true,
    from: current.status,
    customerId: current.customerId,
    orderNumber: current.orderNumber,
  };
}

/**
 * Save the courier tracking record onto an order. The input is the already-
 * validated {@link OrderTrackingWrite} shape (validation lives with the schema
 * in `@/lib/tracking`; authorization/audit in the action layer).
 *
 * Returns `firstTime: true` when the order had no usable tracking before this
 * save — that's the (only) save that pushes a notification to the buyer, so an
 * admin fixing a typo never re-pings the customer.
 */
export async function setOrderTracking(
  id: string,
  tracking: OrderTrackingWrite,
): Promise<
  | { ok: true; customerId: string; orderNumber: string; firstTime: boolean }
  | { ok: false; reason: "not-found" }
> {
  const current = await prisma.order.findUnique({
    where: { id },
    select: { customerId: true, orderNumber: true, tracking: true },
  });
  if (!current) return { ok: false, reason: "not-found" };
  const firstTime = parseStoredTracking(current.tracking) === null;
  await prisma.order.update({
    where: { id },
    data: {
      tracking: {
        ...(tracking.courierName ? { courierName: tracking.courierName } : {}),
        ...(tracking.trackingId ? { trackingId: tracking.trackingId } : {}),
        ...(tracking.url ? { url: tracking.url } : {}),
      } satisfies Prisma.InputJsonValue,
    },
  });
  return {
    ok: true,
    customerId: current.customerId,
    orderNumber: current.orderNumber,
    firstTime,
  };
}

/** Set (or clear, with null) the private admin note on an order. */
export async function setAdminNote(
  id: string,
  note: string | null,
): Promise<boolean> {
  const trimmed = note && note.trim() !== "" ? note.trim() : null;
  const result = await prisma.order.updateMany({
    where: { id },
    data: { adminNote: trimmed },
  });
  return result.count > 0;
}

/* ----------------------------------------------------------------------- */
/* Admin: retract an order's auto-extension (anti-abuse)                    */
/* ----------------------------------------------------------------------- */

export type RetractOrderAccessExtensionResult =
  | { ok: true; expiresAt: Date | null }
  | {
      ok: false;
      reason: "NOT_FOUND" | "NO_EXTENSION" | "ALREADY_RETRACTED" | "NO_FINITE_GRANT";
    };

/**
 * Take back the "+N days" a specific order granted at placement: rolls the
 * customer's live finite grant back via {@link retractAutoExtension}, then
 * stamps `retractedAt` onto the order's frozen extension record so the drawer
 * shows it as removed and a second click can't double-retract.
 */
export async function retractOrderAccessExtension(
  orderId: string,
): Promise<RetractOrderAccessExtensionResult> {
  const row = await prisma.order.findUnique({
    where: { id: orderId },
    select: { id: true, customerId: true, accessExtension: true },
  });
  if (!row) return { ok: false, reason: "NOT_FOUND" };

  const raw = row.accessExtension;
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, reason: "NO_EXTENSION" };
  }
  const ext = raw as Record<string, unknown>;
  const days =
    typeof ext.days === "number" && Number.isFinite(ext.days) && ext.days > 0
      ? ext.days
      : null;
  if (days === null || typeof ext.expiresAt !== "string") {
    return { ok: false, reason: "NO_EXTENSION" };
  }
  if (typeof ext.retractedAt === "string") {
    return { ok: false, reason: "ALREADY_RETRACTED" };
  }

  const result = await retractAutoExtension(row.customerId, days);
  if (!result.ok) return { ok: false, reason: result.reason };

  await prisma.order.update({
    where: { id: orderId },
    data: {
      accessExtension: {
        ...ext,
        retractedAt: new Date().toISOString(),
      } as Prisma.InputJsonValue,
    },
  });
  return { ok: true, expiresAt: result.expiresAt };
}

/* ----------------------------------------------------------------------- */
/* Admin: abuse view (orders-per-customer)                                 */
/* ----------------------------------------------------------------------- */

export interface CustomerOrderVolume {
  customer: OrderCustomerSummary;
  /** Total orders ever placed by this customer. */
  totalOrders: number;
  /** Orders placed in the trailing 24h (velocity signal). */
  last24h: number;
  /** Sum of subtotals across all their orders (paise). */
  totalValuePaise: number;
  /** Most recent placement. */
  lastPlacedAt: Date;
}

/**
 * Abuse / velocity view: the busiest customers by order volume, with a
 * trailing-24h count to surface rapid repeat placement. Ordered by 24h
 * velocity then lifetime volume so suspicious spikes float to the top.
 */
export async function orderVolumeByCustomer(
  limit = 20,
): Promise<CustomerOrderVolume[]> {
  const now = Date.now();
  const dayAgo = new Date(now - 24 * 60 * 60 * 1000);

  const grouped = await prisma.order.groupBy({
    by: ["customerId"],
    _count: { _all: true },
    _sum: { subtotalPaise: true },
    _max: { placedAt: true },
    orderBy: { _count: { customerId: "desc" } },
    take: Math.max(1, Math.min(100, limit)),
  });
  if (grouped.length === 0) return [];

  const customerIds = grouped.map((g) => g.customerId);
  const [customers, recent] = await Promise.all([
    prisma.customer.findMany({
      where: { id: { in: customerIds } },
      select: CUSTOMER_SUMMARY_SELECT,
    }),
    prisma.order.groupBy({
      by: ["customerId"],
      where: { customerId: { in: customerIds }, placedAt: { gte: dayAgo } },
      _count: { _all: true },
    }),
  ]);

  const byId = new Map(customers.map((c) => [c.id, c]));
  const recentById = new Map(recent.map((r) => [r.customerId, r._count._all]));

  const rows: CustomerOrderVolume[] = [];
  for (const g of grouped) {
    const c = byId.get(g.customerId);
    if (!c) continue; // customer deleted — skip
    rows.push({
      customer: toCustomerSummary(c),
      totalOrders: g._count._all,
      last24h: recentById.get(g.customerId) ?? 0,
      totalValuePaise: g._sum.subtotalPaise ?? 0,
      lastPlacedAt: g._max.placedAt ?? new Date(0),
    });
  }
  rows.sort(
    (a, b) => b.last24h - a.last24h || b.totalOrders - a.totalOrders,
  );
  return rows;
}

/* ----------------------------------------------------------------------- */
/* Customer-scoped reads (order history — IDOR-safe)                       */
/* ----------------------------------------------------------------------- */

/**
 * List a SINGLE customer's orders, newest first. The `customerId` MUST come
 * from the resolved viewer session (never the URL) — this is the IDOR gate.
 */
export async function listCustomerOrders(
  customerId: string,
  options: { take?: number; skip?: number } = {},
): Promise<OrderListItem[]> {
  const rows = await prisma.order.findMany({
    where: { customerId },
    select: LIST_SELECT,
    orderBy: { placedAt: "desc" },
    take: options.take,
    skip: options.skip,
  });
  return rows.map((row) => ({
    id: row.id,
    orderNumber: row.orderNumber,
    status: row.status,
    fulfilledAt: row.fulfilledAt ?? null,
    itemCount: row.itemCount,
    subtotalPaise: row.subtotalPaise,
    placedAt: row.placedAt,
    updatedAt: row.updatedAt,
  }));
}

/** Count a single customer's orders (pagination). */
export async function countCustomerOrders(customerId: string): Promise<number> {
  return prisma.order.count({ where: { customerId } });
}

/**
 * Fetch one order by its public `orderNumber`, SCOPED to the owning customer.
 * Ownership is enforced in the WHERE clause (customerId + orderNumber), so a
 * customer can never read another customer's order even by guessing a number.
 * Returns the frozen snapshot + the buyer-visible note (never `adminNote`).
 */
export async function getCustomerOrderByNumber(
  customerId: string,
  orderNumber: string,
): Promise<Omit<OrderDetail, "customer" | "adminNote"> | null> {
  const row = await prisma.order.findFirst({
    where: { customerId, orderNumber },
    select: {
      ...LIST_SELECT,
      ...ORDER_TAX_SELECT,
      items: true,
      version: true,
      editedAt: true,
      note: true,
      couponCode: true,
      discountPaise: true,
      billingGroups: true,
      deliveryDisclosure: true,
      deliveryChargePaise: true,
      accessExtension: true,
      tracking: true,
      shippingDetails: true,
    },
  });
  if (!row) return null;
  return {
    id: row.id,
    version: row.version ?? 1,
    editedAt: row.editedAt ?? null,
    orderNumber: row.orderNumber,
    status: row.status,
    fulfilledAt: row.fulfilledAt ?? null,
    itemCount: row.itemCount,
    subtotalPaise: row.subtotalPaise,
    placedAt: row.placedAt,
    updatedAt: row.updatedAt,
    items: parseOrderItems(row.items),
    note: row.note ?? null,
    couponCode: row.couponCode ?? null,
    discountPaise: row.discountPaise ?? 0,
    tax: toOrderTaxSnapshot(row),
    billing: parseOrderBillingSnapshot(row.billingGroups),
    delivery: parseStoredDeliveryDisclosure(row.deliveryDisclosure),
    deliveryChargePaise: frozenDeliveryChargePaise(row.deliveryChargePaise),
    accessExtension: parseOrderAccessExtension(row.accessExtension),
    tracking: parseStoredTracking(row.tracking),
    shipping: parseStoredShipping(row.shippingDetails),
  };
}
