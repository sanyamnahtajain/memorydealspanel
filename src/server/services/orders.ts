import { randomBytes } from "node:crypto";

import { MAIN_SWITCHES, type GatewayPricing, type GatewaySwitches } from "@/lib/gateway/config";
import { gatewayContextForCustomer } from "@/server/services/gateways";
import { gatewayUnitPaise } from "@/lib/gateway/pricing";
import { Prisma } from "@prisma/client";
import { prisma } from "@/server/db";
import { assertPaise, formatPaise } from "@/lib/money";
import {
  MAX_CART_LINES,
  MAX_CART_NOTE_LENGTH,
  MAX_QTY_PER_LINE,
  MIN_QTY_PER_LINE,
} from "@/lib/schemas/cart";
import { clampQuantity as clampQty } from "@/lib/quantity";
import {
  sanitizeNote as sanitizeRequirementNote,
  sanitizeAttachments,
} from "@/lib/requirement-notes";
import { autoExtendOnOrder } from "./access";
import { bucketizeCartLines } from "./billing-groups";
import type { BucketedCart } from "@/lib/billing-groups/types";
import {
  lineKey,
  parseOrderBillingSnapshot,
  toOrderBillingSnapshot,
  type OrderBillingSnapshot,
} from "@/lib/billing-groups/snapshot";
import { publicBaseOrEmpty } from "@/server/storage/r2";
import {
  getDeliveryTerms,
  getMinOrderValuePaise,
  getShippingSettings,
} from "@/server/services/store-settings";
import {
  frozenDeliveryChargePaise,
  parseStoredDeliveryDisclosure,
  type DeliveryDisclosure,
} from "@/lib/delivery";
import { refreshShopSummaries } from "@/server/services/shop-summary";
import { AUTO_RENEW_ON_ORDER } from "@/lib/constants";
import {
  previewCoupon,
  redeemCoupon,
  COUPON_FAIL_COPY,
} from "@/server/services/coupons";
import { allocateDiscount } from "@/lib/discount";
import {
  cleanColorName,
  colorProblem,
  colorsForModel,
  modelWithColor,
  resolveEffectiveAllocation,
} from "@/lib/allocation";
import { limit } from "@/server/security/ratelimit";
import { writeAudit } from "@/server/security/audit";
import { notifyAdmins, notifyCustomer } from "@/server/notify/push";
import { orderPlacedText } from "@/lib/notify/copy";
import { withPlacementLock } from "@/server/services/placement-lock";
import type { StockStatus } from "@/lib/schemas/shared";
import {
  computeLineTax,
  determineSupplyType,
  splitTax,
  summariseOrderTax,
  type SupplyType,
  type TaxTreatment,
} from "@/lib/gst";
import {
  resolveEffectiveTax,
  resolveVariantEffectiveTax,
  type EffectiveTax,
  type ProfileTaxDefaults,
} from "@/lib/tax-inherit";
import { getSellerTaxProfile } from "@/server/services/tax-profile";
import { shippingDetailsSchema, shippingIssueMessage, type ShippingDetails } from "@/lib/shipping";

/**
 * Orders service — the anti-cheat heart of Cart & Orders (Phase 12).
 *
 * NO PAYMENT is collected. An Order is a purchase REQUEST the wholesaler
 * fulfils offline. Only APPROVED, unexpired customers may build a cart or place
 * an order; the gate is re-verified here on EVERY read/mutation and again at
 * placement — never trusted from a cart that was built while approved.
 *
 * NON-NEGOTIABLE INVARIANTS (this file is where they are enforced):
 *
 *  1. PRICE IS NEVER TRUSTED FROM THE CLIENT. The cart stores only
 *     { productId, variantId?, quantity }. Unit prices, line totals and the
 *     subtotal are computed HERE from the live product/variant row (the same
 *     price the gated DAL would serve an approved viewer). Any price-shaped
 *     value in a request is structurally absent from the input schemas, so it
 *     never reaches this layer. The Order snapshots the SERVER price.
 *
 *  2. ACCESS RE-CHECKED at placement: approved status + a live (unrevoked,
 *     unexpired) AccessGrant. `assertCanOrder` throws OrderAccessError if the
 *     grant lapsed mid-cart, even though the cart itself survives.
 *
 *  3. IDOR: every query is scoped by `customerId` (supplied ONLY from the
 *     resolved viewer, never the client). `orderNumber` is a random,
 *     non-enumerable public reference; `getOrderForCustomer` still checks
 *     ownership on top of the random id.
 *
 *  4. RATE LIMITING + IDEMPOTENCY: `placeOrder` is capped per hour and per day
 *     per customer and de-duplicates a double-submit (by idempotency key, or by
 *     detecting an identical cart already placed within a short window) so a
 *     retry/two-tab race can't create duplicate orders. The cart is cleared and
 *     the order created in ONE transaction.
 *
 *  5. CAPS/VALIDATION: quantity is clamped to [MOQ, per-line cap]; invalid
 *     lines (inactive/soft-deleted product, missing/inactive variant,
 *     OUT_OF_STOCK) are EXCLUDED and reported — never silently ordered. A max
 *     order-value ceiling and a max distinct-line cap are enforced.
 */

// ---------------------------------------------------------------------------
// Caps & limits
// ---------------------------------------------------------------------------

/** Hard ceiling on a single order's subtotal (₹50,00,000 in paise). */
export const MAX_ORDER_VALUE_PAISE = 50_00_000_00;

/** Placement rate limits, per customer. Strict — placing is a rare action. */
const PLACE_ORDER_PER_HOUR = 10;
const PLACE_ORDER_PER_DAY = 30;

/**
 * Idempotency window (ms): a second placement of an identical cart within this
 * window returns the FIRST order instead of creating a duplicate, even without
 * an explicit key (covers the classic double-click / two-tab race).
 */
const IDEMPOTENCY_WINDOW_MS = 60_000;

/** How the orderNumber is shaped: MD- + 12 uppercase base32 chars. */
const ORDER_NUMBER_BYTES = 8;

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

/** Raised when the viewer is not allowed to cart/order (gate failed). */
export class OrderAccessError extends Error {
  constructor(message = "Your account cannot place orders right now.") {
    super(message);
    this.name = "OrderAccessError";
  }
}

/** Raised when the cart is empty (nothing purchasable remains). */
export class EmptyCartError extends Error {
  constructor(message = "Your cart is empty.") {
    super(message);
    this.name = "EmptyCartError";
  }
}

/** Raised when the customer is placing orders too frequently. */
export class OrderRateLimitError extends Error {
  constructor(message = "Too many orders. Please try again later.") {
    super(message);
    this.name = "OrderRateLimitError";
  }
}

/** Raised when the computed subtotal exceeds the order-value ceiling. */
export class OrderTooLargeError extends Error {
  constructor(message = "This order exceeds the maximum allowed value.") {
    super(message);
    this.name = "OrderTooLargeError";
  }
}

// ---------------------------------------------------------------------------
// Line pricing / validation
// ---------------------------------------------------------------------------

/** Why a cart line cannot be ordered (surfaced to the customer for a re-confirm). */
export type CartLineIssue =
  | "unavailable" // product inactive or soft-deleted
  | "variant-removed" // variant missing or inactive
  | "out-of-stock" // stock is OUT_OF_STOCK
  | "below-moq" // clamped up to the product MOQ
  | "pack-rounded" // rounded up to the pack multiple
  | "breakdown-mismatch" // per-model split missing/stale/short — FATAL
  | "clamped"; // clamped down to the per-line cap

/**
 * A priced, validated cart line. `unitPricePaise`/`lineTotalPaise` are always
 * SERVER values from the live row — the client never contributes a price.
 */
export interface PricedCartLine {
  productId: string;
  variantId: string | null;
  name: string;
  sku: string;
  brand: string | null;
  /** Brand-master id (null for legacy free-text brands) — drives billing groups. */
  brandId: string | null;
  /** Category id — also drives billing groups (src/lib/billing-groups). */
  categoryId: string | null;
  variantLabel: string | null;
  slug: string;
  imageUrl: string | null;
  stockStatus: StockStatus;
  moq: number;
  /** The quantity the customer requested (pre-clamp). */
  requestedQuantity: number;
  /** The effective, clamped quantity that would be ordered. */
  quantity: number;
  unitPricePaise: number;
  lineTotalPaise: number;
  /** True when this line can be part of an order. */
  orderable: boolean;
  /** Non-fatal warnings (e.g. below-moq clamp, low stock) + fatal reasons. */
  issues: CartLineIssue[];
  /** Per-model split with FROZEN names, for allocation lines. */
  breakdown: { modelName: string; qty: number }[] | null;
  /** Customer requirement note (bounded), when the product allows it. */
  note: string | null;
  /** Customer requirement photos ([{url}], our storage only). */
  attachments: { url: string }[];
  /**
   * The resolved effective tax (variant→product→category→profile) for THIS
   * line, or `null` when the GST kill-switch is off. Used to freeze the per-line
   * tax into the order snapshot and to build the live cart tax preview. NON-
   * MONETARY (hsn / rate / treatment) — the paise breakup is derived from it and
   * the server unit price at the point of use, never trusted from the client.
   */
  effectiveTax: EffectiveTax | null;
}

/** The fully-priced cart for a customer, ready to render or place. */
export interface PricedCart {
  lines: PricedCartLine[];
  /** Lines that can be placed. */
  orderableLines: PricedCartLine[];
  /** Lines excluded from placement (unavailable/variant-removed/out-of-stock). */
  blockedLines: PricedCartLine[];
  subtotalPaise: number;
  itemCount: number;
  /** Distinct orderable line count. */
  lineCount: number;
  /**
   * The order-preview GST summary over the ORDERABLE lines, or `null` when the
   * GST kill-switch is off. Computed with the SAME core functions as placement,
   * so the "Place order" grand total the customer sees is exactly what the
   * placed order will freeze. NON-authoritative (a live preview) — placement
   * re-derives it.
   */
  taxPreview: CartTaxPreview | null;
  /**
   * The orderable lines bucketed by the CURRENT billing-group rules, with each
   * bucket's tiered discount (line keys = `lineKey(productId, variantId)`).
   * A cart with no matching groups is one General bucket, zero discount.
   */
  billing: BucketedCart;
  /**
   * The shop's gateway (null = main site) and its feature switches, read ONCE
   * with the prices so placement applies delivery / coupons / groups from the
   * same snapshot the lines were priced under.
   */
  gatewayId: string | null;
  switches: GatewaySwitches;
}

/**
 * A live, gated GST preview of the cart. Only ever produced for a price-
 * authorised viewer with the kill-switch on. All *Paise are integer paise.
 *
 * `supplyType` is `null` when the customer has no place of supply — the split
 * fields are then all 0 and only `totalTaxPaise` (combined) is meaningful; the
 * UI shows a single "GST @X%" line + a prompt to add a GSTIN.
 */
export interface CartTaxPreview {
  supplyType: SupplyType | null;
  totalTaxablePaise: number;
  totalTaxPaise: number;
  totalCgstPaise: number;
  totalSgstPaise: number;
  totalIgstPaise: number;
  roundOffPaise: number;
  /** Final payable incl. GST (and any invoice round-off). */
  grandTotalPaise: number;
}

/**
 * Product row shape we need to price + validate a line (money INCLUDED).
 *
 * The GST columns (`hsnCode`/`gstRateBps`/`taxTreatment` + the joined category
 * defaults, plus the same per-variant columns) are NON-MONETARY metadata; they
 * feed the effective-tax resolver at placement so the frozen order snapshot can
 * carry a rate that a later catalog edit can never alter. When the GST
 * kill-switch is off they are simply never read.
 */
export const CART_PRODUCT_SELECT = {
  id: true,
  name: true,
  slug: true,
  sku: true,
  brand: true,
  brandId: true,
  categoryId: true,
  brandRef: { select: { name: true } },
  price: true,
  moq: true,
  packMultiple: true,
  maxQty: true,
  stockStatus: true,
  status: true,
  deletedAt: true,
  hasVariants: true,
  hsnCode: true,
  gstRateBps: true,
  taxTreatment: true,
  allocation: true,
  category: {
    select: {
      defaultHsnCode: true,
      defaultGstRateBps: true,
      defaultAllocation: true,
    },
  },
  images: { select: { url: true, thumbUrl: true, isPrimary: true } },
  variants: {
    select: {
      id: true,
      sku: true,
      optionValues: true,
      price: true,
      moq: true,
      packMultiple: true,
  maxQty: true,
      stockStatus: true,
      status: true,
      hsnCode: true,
      gstRateBps: true,
      taxTreatment: true,
    },
  },
} satisfies Prisma.ProductSelect;

export type CartProductRow = Prisma.ProductGetPayload<{ select: typeof CART_PRODUCT_SELECT }>;

/** Build a human variant label from its optionValues JSON (e.g. "20000mAh · Black"). */
export function variantLabel(optionValues: Prisma.JsonValue | null | undefined): string | null {
  if (!optionValues || typeof optionValues !== "object" || Array.isArray(optionValues)) {
    return null;
  }
  const parts = Object.values(optionValues as Record<string, unknown>)
    .filter((v): v is string => typeof v === "string" && v.length > 0);
  return parts.length > 0 ? parts.join(" · ") : null;
}

/**
 * Clamp a requested quantity into the valid window (shared helper in
 * src/lib/quantity — MOQ floor + pack-multiple rounding + cap), tracking WHY
 * the value moved so the placement diff can tell the customer.
 */
function clampQuantity(
  requested: number,
  moq: number,
  packMultiple: number | null,
  maxQty: number | null,
): { quantity: number; issues: CartLineIssue[] } {
  const issues: CartLineIssue[] = [];
  const quantity = clampQty(requested, moq, packMultiple, maxQty);
  if (quantity !== requested) {
    const floor = Math.max(moq, MIN_QTY_PER_LINE);
    if (requested < floor) issues.push("below-moq");
    else if (requested > quantity) issues.push("clamped");
    else issues.push("pack-rounded");
  }
  return { quantity, issues };
}

function primaryImageUrl(images: CartProductRow["images"]): string | null {
  const primary = images.find((i) => i.isPrimary) ?? images[0] ?? null;
  return primary ? primary.thumbUrl ?? primary.url : null;
}

// ---------------------------------------------------------------------------
// GST context (kill-switch aware)
// ---------------------------------------------------------------------------

/**
 * The per-placement GST context: the seller identity/state + the inheritance
 * backstop, plus whether the kill-switch is on. `enabled: false` ⇒ every tax
 * resolution short-circuits to `null` and the order behaves EXACTLY as pre-GST.
 */
export interface TaxContext {
  enabled: boolean;
  profile: ProfileTaxDefaults;
  sellerStateCode: string | null;
  sellerGstin: string | null;
  roundingMode: "LINE" | "INVOICE";
}

/**
 * Load the GST context from the (React-`cache()`d) singleton seller profile.
 * Returns `null` when GST is disabled so callers can cheaply skip all tax work.
 */
export async function loadTaxContext(): Promise<TaxContext | null> {
  const p = await getSellerTaxProfile();
  if (!p.gstEnabled) return null;
  return {
    enabled: true,
    profile: {
      defaultHsnCode: p.defaultHsnCode,
      defaultGstRateBps: p.defaultGstRateBps,
      priceEntryMode: p.priceEntryMode,
    },
    sellerStateCode: p.stateCode,
    sellerGstin: p.gstin,
    roundingMode: p.roundingMode,
  };
}

/**
 * Resolve the effective tax for a (product, variant?) pair against the tax
 * context, honouring the full inheritance chain. Returns `null` when GST is off.
 */
function resolveLineEffectiveTax(
  ctx: TaxContext | null,
  product: CartProductRow,
  variant: CartProductRow["variants"][number] | null,
): EffectiveTax | null {
  if (!ctx) return null;
  const productEntity = {
    hsnCode: product.hsnCode,
    gstRateBps: product.gstRateBps,
    taxTreatment: product.taxTreatment,
  };
  const category = product.category
    ? {
        defaultHsnCode: product.category.defaultHsnCode,
        defaultGstRateBps: product.category.defaultGstRateBps,
      }
    : null;
  if (variant) {
    return resolveVariantEffectiveTax({
      variant: {
        hsnCode: variant.hsnCode,
        gstRateBps: variant.gstRateBps,
        taxTreatment: variant.taxTreatment,
      },
      product: productEntity,
      category,
      profile: ctx.profile,
    });
  }
  return resolveEffectiveTax({
    entity: productEntity,
    category,
    profile: ctx.profile,
  });
}

/**
 * Price + validate ONE cart line against its live product/variant row. Returns
 * a fully-priced line; `orderable` is false (with a fatal issue) when the line
 * must be excluded from an order. The unit price is ALWAYS the live server
 * price — the caller's cart carries no price at all.
 */
export function priceLine(
  product: CartProductRow | undefined,
  variantId: string | null,
  requestedQuantity: number,
  ctx: TaxContext | null,
  storedBreakdown: unknown = null,
  modelById: Map<string, { name: string; status: string }> = new Map(),
  storedNote: unknown = null,
  storedAttachments: unknown = null,
  // The shop's gateway price rules (src/lib/gateway/pricing.ts); null = normal
  // rates. The SAME rules cart.ts resolveUnit applies, so cart and order agree.
  pricing: GatewayPricing | null = null,
): PricedCartLine | null {
  // Product vanished entirely (hard-deleted) — drop the line silently; it can
  // no longer be represented. (Soft-delete is handled below as "unavailable".)
  if (!product) {
    return null;
  }

  const base: Omit<PricedCartLine, "unitPricePaise" | "lineTotalPaise" | "orderable" | "quantity" | "issues" | "effectiveTax" | "breakdown"> & {
    quantity: number;
  } = {
    productId: product.id,
    variantId,
    name: product.name,
    sku: product.sku,
    brand: product.brandRef?.name ?? product.brand ?? null,
    brandId: product.brandId ?? null,
    categoryId: product.categoryId ?? null,
    variantLabel: null,
    slug: product.slug,
    imageUrl: primaryImageUrl(product.images),
    stockStatus: product.stockStatus as StockStatus,
    moq: product.moq ?? MIN_QTY_PER_LINE,
    requestedQuantity,
    quantity: requestedQuantity,
    note: sanitizeRequirementNote(
      typeof storedNote === "string" ? storedNote : undefined,
    ),
    attachments: sanitizeAttachments(storedAttachments, publicBaseOrEmpty()),
  };

  const unavailable = product.status !== "ACTIVE" || product.deletedAt !== null;

  // Resolve the priced unit: variant when one is pinned, else the product.
  let unitPricePaise = product.price;
  let stockStatus = product.stockStatus as StockStatus;
  let moq = product.moq ?? MIN_QTY_PER_LINE;
  let packMultiple = product.packMultiple ?? null;
  let maxQty = product.maxQty ?? null;
  let sku = product.sku;
  let vLabel: string | null = null;
  let variantMissing = false;
  let resolvedVariant: CartProductRow["variants"][number] | null = null;

  if (variantId) {
    const variant = product.variants.find((v) => v.id === variantId);
    if (!variant || variant.status !== "ACTIVE") {
      variantMissing = true;
    } else {
      unitPricePaise = variant.price;
      stockStatus = variant.stockStatus as StockStatus;
      moq = variant.moq ?? product.moq ?? MIN_QTY_PER_LINE;
      packMultiple = variant.packMultiple ?? product.packMultiple ?? null;
      maxQty = variant.maxQty ?? product.maxQty ?? null;
      sku = variant.sku;
      vLabel = variantLabel(variant.optionValues);
      resolvedVariant = variant;
    }
  } else if (product.hasVariants) {
    // A variant product with no variant pinned is not orderable as-is.
    variantMissing = true;
  }

  // Gateway rate (e.g. Faridabad +5% on four brands) on the resolved unit.
  unitPricePaise = gatewayUnitPaise(
    unitPricePaise,
    {
      productId: product.id,
      variantId: resolvedVariant?.id ?? null,
      brandId: product.brandId ?? null,
      categoryId: product.categoryId ?? null,
    },
    pricing,
  );

  const { quantity, issues } = clampQuantity(requestedQuantity, moq, packMultiple, maxQty);

  // Effective GST for THIS unit (null when the kill-switch is off). The paise
  // breakup is derived later from this + the SERVER unit price — never trusted.
  const effectiveTax = resolveLineEffectiveTax(ctx, product, resolvedVariant);

  // Guard the server price itself; a corrupt row must never produce a bogus total.
  assertPaise(unitPricePaise, "unitPricePaise");
  const lineTotalPaise = unitPricePaise * quantity;
  assertPaise(lineTotalPaise, "lineTotalPaise");

  const outOfStock = stockStatus === "OUT_OF_STOCK";

  // ---- Allocation lines: the split must be present, live, and EXACT. ------
  // Unlike below-moq (which clamps), any mismatch is FATAL: the split is what
  // the seller packs, and money follows quantity — the server never repairs a
  // per-model distribution on the customer's behalf.
  const allocation = resolveEffectiveAllocation(
    product.allocation,
    product.category?.defaultAllocation,
  );
  // A stored slice is EITHER a master-list model ({ modelId }) or a CUSTOM
  // typed line ({ custom: true, name }) — the buyer's model was missing from
  // the master list. Legacy rows only ever contain the master shape.
  type StoredEntry =
    | { modelId: string; qty: number; color?: string }
    | { custom: true; name: string; qty: number };
  const entries: StoredEntry[] = Array.isArray(storedBreakdown)
    ? (storedBreakdown as { modelId?: unknown; custom?: unknown; name?: unknown; qty?: unknown; color?: unknown }[]).flatMap(
        (e): StoredEntry[] => {
          if (!e || !Number.isSafeInteger(e.qty) || (e.qty as number) <= 0) {
            return [];
          }
          if (typeof e.modelId === "string") {
            const color = typeof e.color === "string" ? cleanColorName(e.color) : "";
            return [{ modelId: e.modelId, qty: e.qty as number, ...(color ? { color } : {}) }];
          }
          if (e.custom === true && typeof e.name === "string" && e.name.trim() !== "") {
            return [{ custom: true, name: e.name.trim(), qty: e.qty as number }];
          }
          return [];
        },
      )
    : [];
  /** The display/snapshot name of one slice — the custom TYPED name survives
   *  onto the frozen order line so admin views and messages render it. */
  const entryName = (e: StoredEntry): string =>
    "custom" in e
      ? e.name
      : modelWithColor(modelById.get(e.modelId)?.name ?? "Unknown model", e.color);
  let breakdownMismatch = false;
  let breakdown: { modelName: string; qty: number }[] | null = null;
  if (allocation?.required) {
    const sum = entries.reduce((acc, e) => acc + e.qty, 0);
    const allowed =
      allocation.modelIds.length > 0 ? new Set(allocation.modelIds) : null;
    // Custom lines pass the model health check by definition: they reference
    // no master row, and a restricted allow-list does not bar free text (the
    // list is incomplete — that is why custom lines exist).
    const modelsOk = entries.every((e) => {
      if ("custom" in e) return true;
      const m = modelById.get(e.modelId);
      return (
        m &&
        m.status === "ACTIVE" &&
        (!allowed || allowed.has(e.modelId)) &&
        // A model that comes in colours needs one of its colours (and one
        // without colours takes none) — a stale colour blocks like a stale model.
        colorProblem(colorsForModel(allocation, e.modelId), e.color) === null
      );
    });
    // The clamp must ALSO not want to change the total — a raise would desync
    // quantity from the split, so it blocks instead of clamping here.
    breakdownMismatch =
      entries.length === 0 ||
      sum !== requestedQuantity ||
      !modelsOk ||
      quantity !== requestedQuantity;
    if (!breakdownMismatch) {
      breakdown = entries.map((e) => ({ modelName: entryName(e), qty: e.qty }));
    }
  } else if (entries.length > 0) {
    // Allocation switched off after the split was captured: keep the split
    // for display/packing, but it no longer gates the order.
    breakdown = entries.map((e) => ({ modelName: entryName(e), qty: e.qty }));
  }

  const fatal: CartLineIssue[] = [];
  if (unavailable) fatal.push("unavailable");
  if (variantMissing) fatal.push("variant-removed");
  if (outOfStock) fatal.push("out-of-stock");
  if (breakdownMismatch) fatal.push("breakdown-mismatch");

  const orderable = fatal.length === 0;

  return {
    ...base,
    sku,
    moq,
    stockStatus,
    variantLabel: vLabel,
    breakdown,
    quantity,
    unitPricePaise,
    lineTotalPaise: orderable ? lineTotalPaise : 0,
    orderable,
    issues: [...fatal, ...issues],
    effectiveTax,
  };
}

// ---------------------------------------------------------------------------
// Access gate
// ---------------------------------------------------------------------------

/**
 * Re-verify — against the LIVE database — that this customer may cart/order:
 * APPROVED status AND a currently-valid AccessGrant (unrevoked, unexpired).
 * Throws OrderAccessError otherwise. Called on every mutation and at placement,
 * so an access grant that lapsed after the cart was built blocks the order.
 */
export async function assertCanOrder(customerId: string): Promise<void> {
  const customer = await prisma.customer.findUnique({
    where: { id: customerId },
    select: { status: true },
  });
  if (!customer || customer.status !== "APPROVED") {
    throw new OrderAccessError();
  }
  const now = new Date();
  const grant = await prisma.accessGrant.findFirst({
    where: {
      customerId,
      revokedAt: null,
      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
    },
    select: { id: true },
  });
  if (!grant) {
    throw new OrderAccessError();
  }
}

// ---------------------------------------------------------------------------
// Cart pricing (shared by the cart page and placeOrder)
// ---------------------------------------------------------------------------

/**
 * Load the customer's cart and price + validate every line SERVER-SIDE.
 *
 * IDOR: scoped to `customerId`. Does NOT itself gate access — callers that
 * mutate/place MUST `assertCanOrder` first; a read for display may choose to
 * lock the UI instead. Returns the priced cart with orderable/blocked split.
 */
export async function priceCartForCustomer(customerId: string): Promise<PricedCart> {
  const cartItems = await prisma.cartItem.findMany({
    where: { customerId },
    orderBy: { createdAt: "asc" },
    take: MAX_CART_LINES,
    select: {
      productId: true,
      variantId: true,
      quantity: true,
      breakdown: true,
      note: true,
      attachments: true,
    },
  });

  // Load the GST context once (null when the kill-switch is off). Fetched even
  // for an empty cart is wasteful, so short-circuit that case first.
  if (cartItems.length === 0) {
    return {
      lines: [],
      orderableLines: [],
      blockedLines: [],
      subtotalPaise: 0,
      itemCount: 0,
      lineCount: 0,
      taxPreview: null,
      billing: await bucketizeCartLines([]),
      gatewayId: null,
      switches: MAIN_SWITCHES,
    };
  }

  const [ctx, placeOfSupply, gw] = await Promise.all([
    loadTaxContext(),
    resolvePlaceOfSupply(customerId),
    gatewayContextForCustomer(customerId),
  ]);

  const productIds = [...new Set(cartItems.map((c) => c.productId))];
  const allModelIds = [
    ...new Set(
      cartItems.flatMap((c) =>
        Array.isArray(c.breakdown)
          ? (c.breakdown as { modelId?: unknown }[])
              .map((e) => e?.modelId)
              .filter((id): id is string => typeof id === "string")
          : [],
      ),
    ),
  ];
  const [products, modelRows] = await Promise.all([
    prisma.product.findMany({
      where: { id: { in: productIds } },
      select: CART_PRODUCT_SELECT,
    }),
    allModelIds.length
      ? prisma.deviceModel.findMany({
          where: { id: { in: allModelIds } },
          select: { id: true, name: true, status: true },
        })
      : Promise.resolve([]),
  ]);
  const byId = new Map(products.map((p) => [p.id, p]));
  const modelById = new Map(
    modelRows.map((m) => [m.id, { name: m.name, status: m.status as string }]),
  );

  const lines: PricedCartLine[] = [];
  for (const item of cartItems) {
    const line = priceLine(
      byId.get(item.productId),
      item.variantId,
      item.quantity,
      ctx,
      item.breakdown,
      modelById,
      item.note,
      item.attachments,
      gw.pricing,
    );
    if (line) lines.push(line);
  }

  const orderableLines = lines.filter((l) => l.orderable);
  const blockedLines = lines.filter((l) => !l.orderable);
  const subtotalPaise = orderableLines.reduce((sum, l) => sum + l.lineTotalPaise, 0);
  const itemCount = orderableLines.reduce((sum, l) => sum + l.quantity, 0);

  // Billing groups: bucket the orderable lines under the CURRENT rules.
  const billing = await bucketizeCartLines(
    orderableLines.map((l) => ({
      key: lineKey(l.productId, l.variantId),
      brandId: l.brandId,
      categoryId: l.categoryId,
      lineTotalPaise: l.lineTotalPaise,
    })),
    { enabled: gw.switches.billingGroups },
  );

  // GST preview over the orderable lines (null when the kill-switch is off),
  // on the group-DISCOUNTED line values — the same base placement taxes.
  const computed = computeOrderTax(
    applyGroupDiscountToLines(orderableLines, billing),
    ctx,
    placeOfSupply,
  );
  const taxPreview: CartTaxPreview | null = computed
    ? {
        supplyType: computed.order.supplyType,
        totalTaxablePaise: computed.order.totalTaxablePaise,
        totalTaxPaise: computed.order.totalTaxPaise,
        totalCgstPaise: computed.order.totalCgstPaise,
        totalSgstPaise: computed.order.totalSgstPaise,
        totalIgstPaise: computed.order.totalIgstPaise,
        roundOffPaise: computed.order.roundOffPaise,
        grandTotalPaise: computed.order.grandTotalPaise,
      }
    : null;

  return {
    lines,
    orderableLines,
    blockedLines,
    subtotalPaise,
    itemCount,
    lineCount: orderableLines.length,
    taxPreview,
    billing,
    gatewayId: gw.gateway?.id ?? null,
    switches: gw.switches,
  };
}

/** Per-line billing-group discount share, keyed by `lineKey`. */
function groupDiscountByLine(billing: BucketedCart): Map<string, number> {
  const map = new Map<string, number>();
  for (const bucket of billing.buckets) {
    for (const line of bucket.lines) map.set(line.key, line.discountPaise);
  }
  return map;
}

/** The same lines with each total reduced by its billing-group discount share. */
export function applyGroupDiscountToLines(
  lines: PricedCartLine[],
  billing: BucketedCart,
): PricedCartLine[] {
  if (billing.groupDiscountPaise === 0) return lines;
  const byLine = groupDiscountByLine(billing);
  return lines.map((l) => ({
    ...l,
    lineTotalPaise: l.lineTotalPaise - (byLine.get(lineKey(l.productId, l.variantId)) ?? 0),
  }));
}

/**
 * Coupon-eligible view of the lines: post-group-discount totals, and ZERO for
 * lines in a bucket whose group forbids coupon stacking (they're invisible to
 * the coupon, so its eligible subtotal excludes them).
 */
export function couponLinesFor(
  lines: PricedCartLine[],
  billing: BucketedCart,
): { productId: string; lineTotalPaise: number }[] {
  const byLine = groupDiscountByLine(billing);
  const noStack = new Set<string>();
  for (const bucket of billing.buckets) {
    if (!bucket.couponStacking) for (const line of bucket.lines) noStack.add(line.key);
  }
  return lines.map((l) => {
    const key = lineKey(l.productId, l.variantId);
    return {
      productId: l.productId,
      lineTotalPaise: noStack.has(key) ? 0 : l.lineTotalPaise - (byLine.get(key) ?? 0),
    };
  });
}

/**
 * The customer's place of supply for GST: the GSTIN-derived state wins for a
 * registered buyer, else the explicit billing state. `null` when neither is set
 * (the buyer hasn't provided a GSTIN) — supply type is then undetermined and the
 * tax is shown combined, with a prompt to add a GSTIN. IDOR-safe: `customerId`
 * comes only from the resolved viewer.
 */
export async function resolvePlaceOfSupply(customerId: string): Promise<string | null> {
  const customer = await prisma.customer.findUnique({
    where: { id: customerId },
    select: { gstStateCode: true, placeOfSupplyStateCode: true },
  });
  if (!customer) return null;
  return customer.gstStateCode ?? customer.placeOfSupplyStateCode ?? null;
}

// ---------------------------------------------------------------------------
// Order snapshot items
// ---------------------------------------------------------------------------

/**
 * The frozen per-line GST breakup stored inside an `Order.items` line. Present
 * ONLY when GST was enabled at placement; absent (undefined) for a pre-GST /
 * kill-switch-off order so those orders keep their exact historical shape.
 *
 * `lineTotalPaise` on the snapshot is `qty × unitPrice` (the taxable base for an
 * exclusive price, or the gross for an inclusive one — matching `subtotalPaise`,
 * which is unchanged). These GST fields are ADDITIVE and computed off the same
 * server figures via {@link computeLineTax}; `taxablePaise + taxPaise ===
 * grossPaise` holds exactly. The rate is FROZEN — a later catalog change never
 * mutates a placed order.
 */
export interface OrderItemTaxSnapshot {
  hsnCode: string | null;
  /** Rate in basis points frozen at placement (1800 = 18%). */
  gstRateBps: number;
  treatment: TaxTreatment;
  /** GST-exclusive taxable base for the whole line (qty applied). */
  taxablePaise: number;
  /** Total GST for the whole line. */
  taxPaise: number;
  /** CGST for the line (0 for INTER / combined). */
  cgstPaise: number;
  /** SGST for the line (0 for INTER / combined). */
  sgstPaise: number;
  /** IGST for the line (0 for INTRA / combined). */
  igstPaise: number;
  /** Landed, tax-inclusive amount for the whole line. */
  grossPaise: number;
}

/** One snapshotted line stored on the Order (immune to later catalog changes). */
export interface OrderItemSnapshot {
  productId: string;
  variantId: string | null;
  name: string;
  sku: string;
  brand: string | null;
  /** Brand-master id at placement; absent on pre-feature orders / legacy brands. */
  brandId?: string;
  variantLabel: string | null;
  slug: string;
  imageUrl: string | null;
  quantity: number;
  unitPricePaise: number;
  lineTotalPaise: number;
  /** Frozen per-line GST breakup; absent when GST was off at placement. */
  tax?: OrderItemTaxSnapshot;
  /** Frozen per-model split (names, not ids) for allocation lines. */
  breakdown?: { modelName: string; qty: number }[];
  /** Customer requirement note, frozen at placement. */
  note?: string;
  /** Customer requirement photos, frozen at placement. */
  attachments?: { url: string }[];
}

export function toSnapshot(line: PricedCartLine, tax?: OrderItemTaxSnapshot): OrderItemSnapshot {
  return {
    productId: line.productId,
    variantId: line.variantId,
    name: line.name,
    sku: line.sku,
    brand: line.brand,
    variantLabel: line.variantLabel,
    slug: line.slug,
    imageUrl: line.imageUrl,
    quantity: line.quantity,
    unitPricePaise: line.unitPricePaise,
    lineTotalPaise: line.lineTotalPaise,
    ...(line.brandId ? { brandId: line.brandId } : {}),
    ...(tax ? { tax } : {}),
    ...(line.breakdown && line.breakdown.length > 0
      ? { breakdown: line.breakdown }
      : {}),
    ...(line.note ? { note: line.note } : {}),
    ...(line.attachments.length > 0 ? { attachments: line.attachments } : {}),
  };
}

// ---------------------------------------------------------------------------
// Order tax computation — the single source of truth shared by the live cart
// preview and the frozen placement snapshot. Given the orderable lines and the
// GST context, it computes the per-line breakup + the order-level totals with
// the SAME core functions, so preview and placement agree to the paisa.
// ---------------------------------------------------------------------------

/** The order-level tax totals + supply context frozen onto an Order. */
export interface OrderTaxSnapshot {
  supplyType: SupplyType | null;
  sellerStateCode: string | null;
  sellerGstin: string | null;
  placeOfSupplyStateCode: string | null;
  totalTaxablePaise: number;
  totalCgstPaise: number;
  totalSgstPaise: number;
  totalIgstPaise: number;
  totalTaxPaise: number;
  roundOffPaise: number;
  grandTotalPaise: number;
  hsnSummary: HsnSummaryRow[];
}

/** One HSN summary row (grouped by hsn + rate) frozen onto the order. */
export interface HsnSummaryRow {
  hsnCode: string | null;
  gstRateBps: number;
  taxablePaise: number;
  taxPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
}

/** Result of {@link computeOrderTax}: per-line breakups + order-level totals. */
export interface ComputedOrderTax {
  perLine: (OrderItemTaxSnapshot | undefined)[];
  order: OrderTaxSnapshot;
}

/**
 * Compute the whole-order GST breakup from the orderable lines + the GST
 * context. For each line the whole-line amount (`unitPrice × qty`) is run
 * through {@link computeLineTax} at the line's FROZEN effective rate/treatment,
 * then split by the order's supply type.
 *
 * Supply type is derived ONCE from the seller state vs. the customer's place of
 * supply. When it is `null` (no place of supply) the tax is still computed
 * (combined) so the grand total is correct, but NOT split — cgst/sgst/igst stay
 * 0 and only `totalTaxPaise` carries the combined GST.
 *
 * Returns `null` when GST is off (no context) so callers keep the pre-GST path.
 */
export function computeOrderTax(
  lines: PricedCartLine[],
  ctx: TaxContext | null,
  placeOfSupplyStateCode: string | null,
): ComputedOrderTax | null {
  if (!ctx) return null;

  const supplyType = determineSupplyType(ctx.sellerStateCode, placeOfSupplyStateCode);

  // Per-line breakup at each line's frozen rate/treatment.
  const perLine = lines.map((line): OrderItemTaxSnapshot | undefined => {
    const eff = line.effectiveTax;
    if (!eff) return undefined;
    const base = computeLineTax({
      amountPaise: line.lineTotalPaise,
      gstRateBps: eff.gstRateBps,
      treatment: eff.treatment,
    });
    const split =
      supplyType === null
        ? { cgstPaise: 0, sgstPaise: 0, igstPaise: 0 }
        : splitTax(base.taxPaise, supplyType);
    return {
      hsnCode: eff.hsnCode,
      gstRateBps: eff.gstRateBps,
      treatment: eff.treatment,
      taxablePaise: base.taxablePaise,
      taxPaise: base.taxPaise,
      cgstPaise: split.cgstPaise,
      sgstPaise: split.sgstPaise,
      igstPaise: split.igstPaise,
      grossPaise: base.grossPaise,
    };
  });

  // Order-level totals + HSN summary. When a supply type is known we reuse
  // summariseOrderTax (per-line split → drift-free totals). When it is unknown
  // we sum the combined tax ourselves (no split) so the grand total is still
  // correct; the invoice round-off is applied identically either way.
  const order = supplyType === null
    ? summariseCombined(perLine, ctx, placeOfSupplyStateCode)
    : (() => {
        const s = summariseOrderTax(
          perLine
            .filter((t): t is OrderItemTaxSnapshot => t !== undefined)
            .map((t) => ({
              taxablePaise: t.taxablePaise,
              taxPaise: t.taxPaise,
              grossPaise: t.grossPaise,
              gstRateBps: t.gstRateBps,
              hsnCode: t.hsnCode,
            })),
          { supplyType, roundingMode: ctx.roundingMode },
        );
        return {
          supplyType,
          sellerStateCode: ctx.sellerStateCode,
          sellerGstin: ctx.sellerGstin,
          placeOfSupplyStateCode,
          totalTaxablePaise: s.totalTaxablePaise,
          totalCgstPaise: s.totalCgstPaise,
          totalSgstPaise: s.totalSgstPaise,
          totalIgstPaise: s.totalIgstPaise,
          totalTaxPaise: s.totalTaxPaise,
          roundOffPaise: s.roundOffPaise,
          grandTotalPaise: s.grandTotalPaise,
          hsnSummary: s.hsnSummary,
        } satisfies OrderTaxSnapshot;
      })();

  return { perLine, order };
}

/**
 * Combined-tax summary for the `supplyType === null` case (customer has no
 * place of supply): sum the per-line taxable/tax/gross with NO CGST/SGST/IGST
 * split, group the HSN rows, and apply the invoice round-off identically.
 */
function summariseCombined(
  perLine: (OrderItemTaxSnapshot | undefined)[],
  ctx: TaxContext,
  placeOfSupplyStateCode: string | null,
): OrderTaxSnapshot {
  const roundingMode = ctx.roundingMode;
  let totalTaxablePaise = 0;
  let totalTaxPaise = 0;
  let totalGrossPaise = 0;
  const groups = new Map<string, HsnSummaryRow>();

  for (const t of perLine) {
    if (!t) continue;
    totalTaxablePaise += t.taxablePaise;
    totalTaxPaise += t.taxPaise;
    totalGrossPaise += t.grossPaise;
    const key = `${t.hsnCode ?? ""}|${t.gstRateBps}`;
    const existing = groups.get(key);
    if (existing) {
      existing.taxablePaise += t.taxablePaise;
      existing.taxPaise += t.taxPaise;
    } else {
      groups.set(key, {
        hsnCode: t.hsnCode,
        gstRateBps: t.gstRateBps,
        taxablePaise: t.taxablePaise,
        taxPaise: t.taxPaise,
        cgstPaise: 0,
        sgstPaise: 0,
        igstPaise: 0,
      });
    }
  }

  let roundOffPaise = 0;
  let grandTotalPaise = totalGrossPaise;
  if (roundingMode === "INVOICE") {
    grandTotalPaise = Math.round(totalGrossPaise / 100) * 100;
    roundOffPaise = grandTotalPaise - totalGrossPaise;
  }

  return {
    supplyType: null,
    sellerStateCode: ctx.sellerStateCode,
    sellerGstin: ctx.sellerGstin,
    placeOfSupplyStateCode,
    totalTaxablePaise,
    totalCgstPaise: 0,
    totalSgstPaise: 0,
    totalIgstPaise: 0,
    totalTaxPaise,
    roundOffPaise,
    grandTotalPaise,
    hsnSummary: [...groups.values()],
  };
}

// ---------------------------------------------------------------------------
// Order DTO (customer-facing)
// ---------------------------------------------------------------------------

export interface CustomerOrder {
  id: string;
  orderNumber: string;
  status: string;
  items: OrderItemSnapshot[];
  subtotalPaise: number;
  itemCount: number;
  note: string | null;
  /** Coupon frozen at placement, when one applied. */
  couponCode: string | null;
  /** Order-level discount off the goods subtotal (integer paise). */
  discountPaise: number;
  placedAt: Date;
  /**
   * The frozen order-level GST snapshot, or `null` when GST was off at
   * placement (pre-GST parity: subtotalPaise is the total). Read verbatim — a
   * later catalog / profile change never mutates it.
   */
  tax: OrderTaxSnapshot | null;
  /** Frozen billing-group snapshot, or `null` for a pre-feature order. */
  billing: OrderBillingSnapshot | null;
  /** Frozen delivery disclosure, or `null` when the feature was off. */
  delivery: DeliveryDisclosure | null;
  /**
   * The delivery CHARGE frozen at placement (integer paise). 0 for an order
   * placed before delivery became a real money line, or with delivery off —
   * such an order's totals are then identical to what they always were.
   */
  deliveryChargePaise: number;
}

/**
 * The order's PAYABLE total: goods (incl. GST and net of every discount) plus
 * the delivery charge. The single formula every surface uses — cart, order
 * confirmation, order history, admin panel and the PDF — so they can never
 * disagree by a paisa.
 *
 * `grandTotalPaise` is the frozen goods total; it is null on an order with no
 * GST and no discount, where the goods total IS the subtotal.
 */
export function orderPayablePaise(order: {
  subtotalPaise: number;
  grandTotalPaise?: number | null;
  deliveryChargePaise?: number | null;
}): number {
  const goods = order.grandTotalPaise ?? order.subtotalPaise;
  return goods + frozenDeliveryChargePaise(order.deliveryChargePaise);
}

/** A random, non-enumerable public order reference, e.g. "MD-4F8K2Q7ZX1AB". */
function generateOrderNumber(): string {
  // base32 (Crockford-ish): uppercase A–Z + 2–9, no ambiguous chars.
  const alphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
  const bytes = randomBytes(ORDER_NUMBER_BYTES);
  let out = "";
  for (const b of bytes) {
    out += alphabet[b % alphabet.length];
  }
  return `MD-${out}`;
}

// ---------------------------------------------------------------------------
// placeOrder — the transactional anti-cheat heart
// ---------------------------------------------------------------------------

export interface PlaceOrderInput {
  /** Optional free-text note (length-capped, plain text). */
  note?: string;
  /**
   * Optional idempotency key from the client. When supplied, a repeat call with
   * the same key returns the FIRST order instead of creating a duplicate.
   */
  idempotencyKey?: string;
  /** Optional coupon code — validated + atomically redeemed server-side. */
  couponCode?: string;
  /**
   * Courier details from the checkout step (src/lib/shipping.ts). Required
   * when the store has the step on AND the shop's site asks for it; ignored
   * otherwise. Validated here, never trusted from the client.
   */
  shipping?: unknown;
}

export type PlaceOrderResult =
  | { ok: true; order: CustomerOrder; deduped: boolean; excluded: PricedCartLine[] }
  | {
      ok: false;
      error: "empty" | "access" | "rate-limit" | "too-large" | "below-minimum" | "coupon" | "shipping";
      message: string;
      excluded?: PricedCartLine[];
    };

/** In-memory idempotency ledger (key -> orderNumber) for the fallback path. */
const globalForOrders = globalThis as unknown as {
  __memorydealsOrderIdempotency: Map<string, { orderNumber: string; at: number }> | undefined;
};
function idempotencyLedger(): Map<string, { orderNumber: string; at: number }> {
  return (globalForOrders.__memorydealsOrderIdempotency ??= new Map());
}

function sanitizeNote(note: string | undefined): string | null {
  if (typeof note !== "string") return null;
  const trimmed = note.trim().slice(0, MAX_CART_NOTE_LENGTH);
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Place an order (a purchase request). See the file header for the full
 * invariant list. Steps:
 *   1. re-check access (approved + live grant);
 *   2. load + price the cart server-side; reject if empty;
 *   3. exclude invalid lines and report them (never silently order);
 *   4. enforce the max order-value ceiling;
 *   5. rate-limit (per hour/day) + idempotency (key or identical-cart dedup);
 *   6. in ONE transaction: create the Order (random number, server snapshot)
 *      and clear the cart;
 *   7. notify admins (push + Notification row).
 *
 * `customerId` is supplied ONLY from the resolved viewer (never the client).
 */
export async function placeOrder(
  customerId: string,
  input: PlaceOrderInput = {},
): Promise<PlaceOrderResult> {
  // Serialise all placements for THIS customer (invariant #4). A double-click /
  // two-tab race would otherwise let two calls pass the identical-cart dedup
  // check before either commits and each create an Order. Under the lock the
  // second call only runs after the first has committed + cleared the cart, so
  // it dedups (identical cart) or sees an empty cart — never a duplicate.
  return withPlacementLock(customerId, () => placeOrderLocked(customerId, input));
}

/** The body of `placeOrder`, run under the per-customer placement lock. */
async function placeOrderLocked(
  customerId: string,
  input: PlaceOrderInput,
): Promise<PlaceOrderResult> {
  // (1) Access re-check — throws OrderAccessError if the grant lapsed mid-cart.
  try {
    await assertCanOrder(customerId);
  } catch {
    return { ok: false, error: "access", message: new OrderAccessError().message };
  }

  const note = sanitizeNote(input.note);
  const key = typeof input.idempotencyKey === "string" ? input.idempotencyKey.slice(0, 100) : undefined;

  // (5a) Idempotency by explicit key — return the first order for a repeat.
  if (key) {
    const prior = idempotencyLedger().get(`${customerId}:${key}`);
    if (prior && Date.now() - prior.at < IDEMPOTENCY_WINDOW_MS * 60) {
      const existing = await prisma.order.findFirst({
        where: { customerId, orderNumber: prior.orderNumber },
      });
      if (existing) {
        return { ok: true, order: toCustomerOrder(existing), deduped: true, excluded: [] };
      }
    }
  }

  // (2) Load + price the cart SERVER-SIDE.
  const cart = await priceCartForCustomer(customerId);

  // (2) Empty (nothing at all).
  if (cart.lines.length === 0) {
    return { ok: false, error: "empty", message: new EmptyCartError().message };
  }

  // (3) Nothing orderable (everything blocked) — treat as empty, report why.
  if (cart.orderableLines.length === 0) {
    return {
      ok: false,
      error: "empty",
      message: "None of the items in your cart can be ordered right now.",
      excluded: cart.blockedLines,
    };
  }

  // (3b) Courier details — asked on the last step when the store has it on
  // and the shop's site wants it. Refused (not silently dropped) when missing
  // or invalid, so a stale tab can never place an order without an address.
  let shipping: ShippingDetails | null = null;
  if (cart.switches.courierDetails) {
    const settings = await getShippingSettings();
    if (settings.enabled) {
      const parsed = input.shipping
        ? shippingDetailsSchema(settings.couriers, settings.required).safeParse(input.shipping)
        : null;
      if (!parsed) {
        return {
          ok: false,
          error: "shipping",
          message: "Please fill in the delivery details.",
          excluded: cart.blockedLines,
        };
      }
      if (!parsed.success) {
        return {
          ok: false,
          error: "shipping",
          message: shippingIssueMessage(parsed.error.issues),
          excluded: cart.blockedLines,
        };
      }
      shipping = parsed.data;
    }
  }

  // (4) Max order-value ceiling.
  if (cart.subtotalPaise > MAX_ORDER_VALUE_PAISE) {
    return {
      ok: false,
      error: "too-large",
      message: new OrderTooLargeError().message,
      excluded: cart.blockedLines,
    };
  }

  // (4a1) Billing groups — bucket discount, decided by the CURRENT rules and
  // frozen onto the order below. Runs FIRST: the coupon then sees the
  // post-group-discount totals (and nothing from a no-stacking bucket).
  const billing = cart.billing;
  const groupDiscountPaise = billing.groupDiscountPaise;
  const billingSnapshot = toOrderBillingSnapshot(billing);

  // (4a2) Coupon PREVIEW (no claim yet) — resolves the prospective discount so
  // the minimum-order gate below runs on the DISCOUNTED goods subtotal. The
  // atomic redemption claim happens after the cheap gates, just before the
  // order is created.
  let couponCode: string | null = null;
  let prospectiveDiscountPaise = 0;
  const couponLines = couponLinesFor(cart.orderableLines, billing);
  // A gateway with coupons switched off has no codes: a code sent anyway (stale
  // tab, crafted request) is refused, never silently applied.
  if (input.couponCode && !cart.switches.coupons) {
    return {
      ok: false,
      error: "coupon",
      message: COUPON_FAIL_COPY.NOT_FOUND,
      excluded: cart.blockedLines,
    };
  }
  if (input.couponCode) {
    const quote = await previewCoupon(input.couponCode, couponLines);
    if (!quote.ok) {
      return {
        ok: false,
        error: "coupon",
        message: COUPON_FAIL_COPY[quote.reason],
        excluded: cart.blockedLines,
      };
    }
    couponCode = quote.code;
    prospectiveDiscountPaise = quote.discountPaise;
  }

  // (4b) Configurable minimum order value (StoreSettings singleton). Checked
  // SERVER-SIDE at placement — the cart UI shows the shortfall, but the
  // authoritative gate is here so a stale client can never place below it.
  // Runs on the DISCOUNTED goods subtotal (a coupon can't cheat the floor).
  // Delivery (owner request): the disclosure AND the charge, resolved from the
  // CURRENT rules in one read and frozen onto the order below, so historical
  // orders keep the terms + amount they were placed under even after the admin
  // edits the rules.
  const minOrderValuePaise = await getMinOrderValuePaise();
  // MINIMUM ORDER VALUE compares against GOODS (after both discounts), NOT the
  // payable total — that is the pre-existing meaning and it is deliberately
  // kept: the delivery charge must never help a small cart clear the floor.
  const gatedSubtotalPaise =
    cart.subtotalPaise - groupDiscountPaise - prospectiveDiscountPaise;

  if (minOrderValuePaise !== null && gatedSubtotalPaise < minOrderValuePaise) {
    const shortfall = minOrderValuePaise - gatedSubtotalPaise;
    return {
      ok: false,
      error: "below-minimum",
      message: `Add ${formatPaise(shortfall)} more to place an order (minimum ${formatPaise(minOrderValuePaise)}).`,
      excluded: cart.blockedLines,
    };
  }


  // (5b) Identical-cart dedup within a short window (double-click / two-tab).
  const recent = await prisma.order.findFirst({
    where: { customerId, placedAt: { gt: new Date(Date.now() - IDEMPOTENCY_WINDOW_MS) } },
    orderBy: { placedAt: "desc" },
  });
  if (recent && sameCart(recent, cart.orderableLines, cart.subtotalPaise)) {
    return { ok: true, order: toCustomerOrder(recent), deduped: true, excluded: cart.blockedLines };
  }

  // (5c) Rate limits — strict per-hour and per-day caps.
  const hour = await limit(customerId, { points: PLACE_ORDER_PER_HOUR, window: 3600 }, "place-order-h");
  if (!hour.ok) {
    return { ok: false, error: "rate-limit", message: new OrderRateLimitError().message };
  }
  const day = await limit(customerId, { points: PLACE_ORDER_PER_DAY, window: 86_400 }, "place-order-d");
  if (!day.ok) {
    return { ok: false, error: "rate-limit", message: new OrderRateLimitError().message };
  }

  // Delivery — resolved from the discounted goods subtotal, because a
  // value-banded rule charges on that amount.
  //
  // Placed after the minimum-order gate and the dedup/rate-limit guards so a
  // cart that will be rejected never pays for the read, and so this `await`
  // sits outside the window the identical-cart check is protecting.
  //
  // Frozen onto the order below, so history keeps the terms AND the amount it
  // was placed under even after the admin reprices a band.
  // A gateway with delivery switched off (e.g. Faridabad) charges and
  // discloses nothing.
  const { disclosure: deliveryDisclosure, chargePaise: deliveryChargePaise } =
    cart.switches.deliveryCharge
      ? await getDeliveryTerms(gatedSubtotalPaise)
      : { disclosure: null, chargePaise: 0 };

  // GST snapshot — FROZEN at placement. Re-resolve the context + the customer's
  // place of supply and compute the whole-order breakup with the same core
  // functions as the live preview, so the placed order matches to the paisa.
  // `computed` is null when the kill-switch is off ⇒ every tax field stays null
  // and the order behaves exactly as pre-GST.
  // Coupon REDEMPTION — the atomic exhaustion claim (fail-closed: claimed
  // before the order exists; never rolled back, so a crash can only retire a
  // code early, never hand out an unclaimed discount).
  let discountPaise = 0;
  let couponScope: string[] = [];
  if (couponCode) {
    const claim = await redeemCoupon(couponCode, couponLines, customerId);
    if (!claim.ok) {
      return {
        ok: false,
        error: "coupon",
        message: COUPON_FAIL_COPY[claim.reason],
        excluded: cart.blockedLines,
      };
    }
    discountPaise = claim.discountPaise;
    couponScope = claim.scopeProductIds;
  }

  const [ctx, placeOfSupply] = await Promise.all([
    loadTaxContext(),
    resolvePlaceOfSupply(customerId),
  ]);
  // GST runs on the DISCOUNTED line values: first each line's billing-group
  // share (already allocated per line by the engine), then the coupon's
  // order-level discount split proportionally (integer-exact, largest
  // remainder) across its ELIGIBLE lines — ineligible lines keep their full
  // taxable value. A scoped coupon (e.g. six specific products in a 20-line
  // cart) spreads across those lines only.
  const groupedLines = applyGroupDiscountToLines(cart.orderableLines, billing);
  const scopeSet = couponScope.length > 0 ? new Set(couponScope) : null;
  const discountAlloc =
    discountPaise > 0
      ? allocateDiscount(
          couponLines.map((cl) =>
            scopeSet === null || scopeSet.has(cl.productId) ? cl.lineTotalPaise : 0,
          ),
          discountPaise,
        )
      : null;
  const taxLines = discountAlloc
    ? groupedLines.map((l, i) => ({
        ...l,
        lineTotalPaise: l.lineTotalPaise - discountAlloc[i],
      }))
    : groupedLines;
  // GST × DELIVERY — DELIBERATE ASSUMPTION, DO NOT "FIX" WITHOUT THE OWNER.
  // The delivery charge is NOT in `taxLines`: it stays OUT of the taxable base
  // and is added AFTER the tax computation, untaxed. We do not invent a GST
  // rate for freight — the correct treatment (composite supply at the goods
  // rate, a separate 5%/18% freight rate, or out of scope) depends on the
  // owner's business and his accountant's advice, and guessing it would put a
  // wrong tax figure on a proforma. When he decides, the charge becomes a
  // synthetic line here with its own frozen rate; until then it is untaxed.
  const computed = computeOrderTax(taxLines, ctx, placeOfSupply);

  const items = cart.orderableLines.map((line, i) =>
    toSnapshot(line, computed?.perLine[i]),
  );

  // (6) ONE transaction: create the order (server-priced snapshot) and clear the
  // cart. Both blocked and ordered lines are removed so a placed cart empties
  // cleanly and dead items don't keep re-warning on the next visit.
  //
  // The per-customer lock above serialises same-instance placements, so a
  // write-conflict on cartItem.deleteMany can only arise from a genuinely
  // cross-instance race. We retry a bounded number of times: on a conflict the
  // losing call re-checks the recently-committed identical cart and dedups to
  // the winner's order instead of surfacing a scary error on an order that
  // effectively succeeded.
  let order: OrderRow;
  const orderNumber = generateOrderNumber();
  try {
    order = await placeOrderTransaction(
      customerId,
      orderNumber,
      items,
      cart,
      note,
      computed?.order ?? null,
      couponCode,
      discountPaise,
      groupDiscountPaise,
      billingSnapshot,
      deliveryDisclosure,
      deliveryChargePaise,
      shipping,
    );
  } catch (error) {
    if (isWriteConflict(error)) {
      const winner = await prisma.order.findFirst({
        where: { customerId, placedAt: { gt: new Date(Date.now() - IDEMPOTENCY_WINDOW_MS) } },
        orderBy: { placedAt: "desc" },
      });
      if (winner && sameCart(winner, cart.orderableLines, cart.subtotalPaise)) {
        return { ok: true, order: toCustomerOrder(winner), deduped: true, excluded: cart.blockedLines };
      }
    }
    throw error;
  }

  if (key) {
    idempotencyLedger().set(`${customerId}:${key}`, { orderNumber, at: Date.now() });
  }

  // (7) Notify admins — fire-and-forget; must never fail the placement.
  void notifyAdminsOfOrder(order.orderNumber, cart.itemCount, cart.subtotalPaise, cart.gatewayId).catch((err) => {
    console.error("[orders] admin notification failed:", err);
  });

  // (7b) Confirm to the BUYER that we have their order. They have just paid
  // nothing and been redirected, so an alert on their own phone is the only
  // proof the request landed. Locked-on topic; fire-and-forget like the above.
  void notifyCustomer(customerId, "order.placed", {
    ...orderPlacedText(order.orderNumber, cart.itemCount),
    url: `/account/orders/${order.orderNumber}`,
    tag: `order.placed:${order.orderNumber}`,
  }).catch((err) => {
    console.error("[orders] customer notification failed:", err);
  });

  // (8) Auto-renew access (owner request): an active buyer whose finite access
  // expires within 30 days gets +30 days on placing an order. Fire-and-forget
  // and only ever EXTENDS a live grant — it can never fail or shorten anything.
  // ANTI-ABUSE: the extension is STAMPED ONTO THE ORDER so the admin sees that
  // this order granted time, and cancelling it can roll the 30 days back
  // (payment isn't taken at placement, so a junk order must not farm access).
  void autoExtendOnOrder(customerId)
    .then(async (outcome) => {
      if (!outcome.extended) return;
      await prisma.order
        .update({
          where: { id: order.id },
          data: {
            accessExtension: {
              days: AUTO_RENEW_ON_ORDER.EXTEND_DAYS,
              previousExpiresAt: outcome.previousExpiresAt.toISOString(),
              expiresAt: outcome.expiresAt.toISOString(),
            },
          },
        })
        .catch((err) =>
          console.error("[orders] failed to stamp access extension:", err),
        );
      await writeAudit({
        actorType: "system",
        actorId: "auto-renew-on-order",
        action: "access.autoExtend",
        entity: "Customer",
        entityId: customerId,
        diff: {
          orderNumber,
          previousExpiresAt: outcome.previousExpiresAt.toISOString(),
          expiresAt: outcome.expiresAt.toISOString(),
        },
      });
    })
    .catch((err) => {
      console.error("[orders] access auto-renewal failed:", err);
    })
    // Last, so it sees both the new order and the new end date.
    .finally(() => refreshShopSummaries([customerId]));
  void writeAudit({
    actorType: "customer",
    actorId: customerId,
    action: "order.place",
    entity: "Order",
    entityId: order.id,
    diff: { orderNumber, subtotalPaise: cart.subtotalPaise, itemCount: cart.itemCount },
  });

  return {
    ok: true,
    order: toCustomerOrder(order),
    deduped: false,
    excluded: cart.blockedLines,
  };
}

/**
 * Create the Order (server-priced snapshot) and clear the cart in ONE
 * transaction. Extracted so the retry wrapper in `placeOrderLocked` can re-run
 * it (with a fresh orderNumber the caller supplies) on a cross-instance
 * write-conflict.
 */
function placeOrderTransaction(
  customerId: string,
  orderNumber: string,
  items: OrderItemSnapshot[],
  cart: PricedCart,
  note: string | null,
  tax: OrderTaxSnapshot | null,
  couponCode: string | null = null,
  discountPaise = 0,
  groupDiscountPaise = 0,
  billingSnapshot: OrderBillingSnapshot | null = null,
  deliveryDisclosure: DeliveryDisclosure | null = null,
  deliveryChargePaise = 0,
  shipping: ShippingDetails | null = null,
): Promise<OrderRow> {
  const totalDiscountPaise = discountPaise + groupDiscountPaise;
  // The order-level GST columns. When `tax` is null (kill-switch off) they are
  // ALL left at their schema defaults/null and `taxApplied` is false — the order
  // is byte-for-byte a pre-GST order (subtotalPaise remains the effective total).
  const taxFields: Partial<Prisma.OrderUncheckedCreateInput> = tax
    ? {
        taxApplied: true,
        supplyType: tax.supplyType,
        sellerStateCode: tax.sellerStateCode,
        sellerGstin: tax.sellerGstin,
        placeOfSupplyStateCode: tax.placeOfSupplyStateCode,
        totalTaxablePaise: tax.totalTaxablePaise,
        totalCgstPaise: tax.supplyType === "INTRA" ? tax.totalCgstPaise : null,
        totalSgstPaise: tax.supplyType === "INTRA" ? tax.totalSgstPaise : null,
        totalIgstPaise: tax.supplyType === "INTER" ? tax.totalIgstPaise : null,
        totalTaxPaise: tax.totalTaxPaise,
        roundOffPaise: tax.roundOffPaise,
        grandTotalPaise: tax.grandTotalPaise,
        hsnSummary: tax.hsnSummary as unknown as Prisma.InputJsonValue,
      }
    : {};

  return prisma.$transaction(async (tx) => {
    const created = await tx.order.create({
      data: {
        orderNumber,
        customerId,
        status: "PLACED",
        items: items as unknown as Prisma.InputJsonValue,
        subtotalPaise: cart.subtotalPaise,
        itemCount: cart.itemCount,
        note,
        // Coupon frozen at placement (explicit null — absent ≠ null on Mongo).
        couponCode,
        discountPaise: discountPaise > 0 ? discountPaise : null,
        // Billing groups — the bucket discount total + the frozen bucket
        // snapshot. Both OMITTED (absent, not null) when there's nothing, so
        // such orders stay byte-for-byte pre-feature.
        ...(groupDiscountPaise > 0 ? { groupDiscountPaise } : {}),
        ...(billingSnapshot
          ? { billingGroups: billingSnapshot as unknown as Prisma.InputJsonValue }
          : {}),
        // Delivery frozen at placement (both OMITTED — absent, not null — when
        // off, so such an order stays byte-for-byte pre-feature). The CHARGE is
        // stored on its own: `subtotalPaise` remains pure goods, and
        // `grandTotalPaise` below remains the goods total (incl. GST), so the
        // frozen GST breakup still reconciles as taxable + tax. The payable
        // total is `(grandTotalPaise ?? subtotalPaise) + deliveryChargePaise`,
        // computed identically by every read path.
        ...(deliveryDisclosure
          ? { deliveryDisclosure: deliveryDisclosure as unknown as Prisma.InputJsonValue }
          : {}),
        ...(deliveryChargePaise > 0 ? { deliveryChargePaise } : {}),
        // Gateway the lines were priced under (omitted for main-site orders).
        ...(cart.gatewayId ? { gatewayId: cart.gatewayId } : {}),
        // Courier details frozen for THIS parcel (omitted when the step is off).
        ...(shipping ? { shippingDetails: shipping as unknown as Prisma.InputJsonValue } : {}),
        // Pre-GST orders have no tax grand total; with ANY discount the
        // effective total is no longer the subtotal, so freeze it here.
        ...(tax === null && totalDiscountPaise > 0
          ? { grandTotalPaise: cart.subtotalPaise - totalDiscountPaise }
          : {}),
        ...taxFields,
      },
    });
    await tx.cartItem.deleteMany({ where: { customerId } });
    // Remember the details so the next order starts filled in.
    if (shipping) {
      await tx.customer.update({
        where: { id: customerId },
        data: { shippingDetails: shipping as unknown as Prisma.InputJsonValue },
      });
    }
    return created;
  });
}

/**
 * True for a Mongo/Prisma transaction write-conflict or deadlock — the abort a
 * concurrent placement can trigger on the shared cart delete. Prisma surfaces it
 * as P2034 (or, on some driver paths, a raw "write conflict" message).
 */
function isWriteConflict(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2034") return true;
  }
  const message = error instanceof Error ? error.message : String(error);
  return /write conflict|deadlock/i.test(message);
}

/** True when a just-placed order matches the pending cart (for dedup). */
function sameCart(
  order: { subtotalPaise: number; items: Prisma.JsonValue },
  lines: PricedCartLine[],
  subtotalPaise: number,
): boolean {
  if (order.subtotalPaise !== subtotalPaise) return false;
  const items = Array.isArray(order.items) ? (order.items as unknown as OrderItemSnapshot[]) : [];
  if (items.length !== lines.length) return false;
  const key = (p: string, v: string | null, q: number) => `${p}:${v ?? ""}:${q}`;
  const orderKeys = new Set(items.map((i) => key(i.productId, i.variantId, i.quantity)));
  return lines.every((l) => orderKeys.has(key(l.productId, l.variantId, l.quantity)));
}

async function notifyAdminsOfOrder(
  orderNumber: string,
  itemCount: number,
  subtotalPaise: number,
  gatewayId: string | null = null,
): Promise<void> {
  // The Notification row IS the admin live feed (see src/lib/admin-events.ts):
  // the SSE stream tails this collection and AdminLiveEvents renders
  // "order.placed" as the full-screen ringing takeover. Keep the type string
  // exactly as that registry expects.
  await prisma.notification.create({
    data: {
      type: "order.placed",
      payload: { orderNumber, itemCount, subtotalPaise, ...(gatewayId ? { gatewayId } : {}) } as Prisma.InputJsonValue,
    },
  });
  // The loud one: `admin.order.placed` is a locked-on topic with the LONG ring
  // and requireInteraction, so a phone in a noisy shop cannot miss it.
  await notifyAdmins("admin.order.placed", {
    title: "New order request",
    body: `Order ${orderNumber} — ${itemCount} item${itemCount === 1 ? "" : "s"} · ${formatPaise(subtotalPaise)}`,
    url: "/admin/orders",
  }, { shop: { gatewayId } });
}

// ---------------------------------------------------------------------------
// Order reads (ownership-checked)
// ---------------------------------------------------------------------------

type OrderRow = Prisma.OrderGetPayload<Record<string, never>>;

/**
 * The Order columns {@link toOrderTaxSnapshot} reads. Declared structurally so a
 * partial Prisma select (admin/customer detail reads) satisfies it without the
 * full row.
 */
export interface OrderTaxColumns {
  taxApplied: boolean;
  supplyType: SupplyType | null;
  sellerStateCode: string | null;
  sellerGstin: string | null;
  placeOfSupplyStateCode: string | null;
  totalTaxablePaise: number | null;
  totalCgstPaise: number | null;
  totalSgstPaise: number | null;
  totalIgstPaise: number | null;
  totalTaxPaise: number | null;
  roundOffPaise: number | null;
  grandTotalPaise: number | null;
  hsnSummary: Prisma.JsonValue;
  subtotalPaise: number;
}

/**
 * Rebuild the frozen {@link OrderTaxSnapshot} from a persisted Order row.
 * Returns `null` when `taxApplied` is false (a pre-GST / kill-switch-off order),
 * so those orders present exactly as before. The stored HSN summary JSON is
 * coerced defensively.
 */
export function toOrderTaxSnapshot(order: OrderTaxColumns): OrderTaxSnapshot | null {
  if (!order.taxApplied) return null;
  const hsnSummary: HsnSummaryRow[] = Array.isArray(order.hsnSummary)
    ? (order.hsnSummary as unknown as HsnSummaryRow[])
    : [];
  return {
    supplyType: order.supplyType ?? null,
    sellerStateCode: order.sellerStateCode ?? null,
    sellerGstin: order.sellerGstin ?? null,
    placeOfSupplyStateCode: order.placeOfSupplyStateCode ?? null,
    totalTaxablePaise: order.totalTaxablePaise ?? 0,
    totalCgstPaise: order.totalCgstPaise ?? 0,
    totalSgstPaise: order.totalSgstPaise ?? 0,
    totalIgstPaise: order.totalIgstPaise ?? 0,
    totalTaxPaise: order.totalTaxPaise ?? 0,
    roundOffPaise: order.roundOffPaise ?? 0,
    grandTotalPaise: order.grandTotalPaise ?? order.subtotalPaise,
    hsnSummary,
  };
}

function toCustomerOrder(order: OrderRow): CustomerOrder {
  const items = Array.isArray(order.items)
    ? (order.items as unknown as OrderItemSnapshot[])
    : [];
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    status: order.status,
    items,
    subtotalPaise: order.subtotalPaise,
    itemCount: order.itemCount,
    note: order.note,
    couponCode: order.couponCode ?? null,
    discountPaise: order.discountPaise ?? 0,
    placedAt: order.placedAt,
    tax: toOrderTaxSnapshot(order),
    billing: parseOrderBillingSnapshot(order.billingGroups),
    delivery: parseStoredDeliveryDisclosure(order.deliveryDisclosure),
    deliveryChargePaise: frozenDeliveryChargePaise(order.deliveryChargePaise),
  };
}

/**
 * Fetch a single order by its (random) orderNumber, ownership-checked against
 * `customerId`. Returns null when it doesn't exist OR belongs to someone else —
 * the two are indistinguishable to the caller, so a guessed number leaks
 * nothing. `customerId` comes ONLY from the resolved viewer.
 */
export async function getOrderForCustomer(
  customerId: string,
  orderNumber: string,
): Promise<CustomerOrder | null> {
  if (typeof orderNumber !== "string" || orderNumber.length === 0 || orderNumber.length > 40) {
    return null;
  }
  const order = await prisma.order.findFirst({
    where: { orderNumber, customerId },
  });
  return order ? toCustomerOrder(order) : null;
}

/** List a customer's orders (newest first), ownership-scoped. For the account UI. */
export async function listOrdersForCustomer(
  customerId: string,
  options: { skip?: number; take?: number } = {},
): Promise<CustomerOrder[]> {
  const take = Math.min(Math.max(options.take ?? 20, 1), 100);
  const skip = Math.max(options.skip ?? 0, 0);
  const orders = await prisma.order.findMany({
    where: { customerId },
    orderBy: { placedAt: "desc" },
    skip,
    take,
  });
  return orders.map(toCustomerOrder);
}
