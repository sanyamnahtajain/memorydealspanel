import { cache } from "react";

import { prisma } from "@/server/db";
import { MAX_ORDER_VALUE_PAISE } from "@/server/services/orders";
import {
  parseSlabyBranding,
  type SlabyBrandingConfig,
  type SlabyBrandingInput,
} from "@/lib/slaby/branding";
import { parseSeasonal, type SeasonalSettings } from "@/lib/seasonal";
import { parseShippingSettings, type ShippingSettings } from "@/lib/shipping";
import { parsePopularSearches, type PopularSearches } from "@/lib/search-popular";
import { parseWarrantyPage, type WarrantyPage } from "@/lib/warranty";
import { swrCached } from "@/server/cache/swr";
import {
  parseDeliveryRules,
  resolveDeliveryChargePaise,
  resolveDeliveryDisclosure,
  type DeliveryDisclosure,
  type DeliveryRules,
} from "@/lib/delivery";

/**
 * Store settings service — reads and mutates the singleton `StoreSettings`
 * (key="default") document, following the SellerTaxProfile pattern: exactly
 * one row, upserted on first read, `cache()`d per request.
 *
 * Currently holds the MINIMUM ORDER VALUE (paise). null/0 ⇒ the feature is
 * off and placement behaves exactly as before. Extend this document for
 * future store-wide knobs rather than adding new singletons.
 *
 * Authorization (`settings.manage`), audit, and revalidation live in
 * `@/server/actions/store-settings`; intrinsic validation lives here.
 */

const SETTINGS_KEY = "default";

const SETTINGS_SELECT = {
  id: true,
  key: true,
  minOrderValuePaise: true,
  slabyBranding: true,
  deliveryRules: true,
  cartNotice: true,
  updatedAt: true,
} as const;

export interface StoreSettings {
  id: string;
  key: string;
  minOrderValuePaise: number | null;
  /** Raw JSON — parse with `parseSlabyBranding` (defensive, all-off default). */
  slabyBranding: unknown;
  /** Raw JSON — parse with `parseDeliveryRules` (defensive, off default). */
  deliveryRules: unknown;
  /** Free-text cart notice (order-summary card); null/empty => hidden. */
  cartNotice: string | null;
  updatedAt: Date;
}

/** Thrown when an update carries an out-of-range minimum order value. */
export class InvalidMinOrderValueError extends Error {
  constructor() {
    super(
      "Minimum order value must be a whole amount between ₹0 and the maximum order value.",
    );
    this.name = "InvalidMinOrderValueError";
  }
}

/** Read the singleton, materialising it with defaults on first access. */
export const getStoreSettings = cache(async (): Promise<StoreSettings> => {
  const existing = await prisma.storeSettings.findUnique({
    where: { key: SETTINGS_KEY },
    select: SETTINGS_SELECT,
  });
  if (existing) return existing;
  // `upsert` (not `create`) to be safe against a concurrent first read.
  return prisma.storeSettings.upsert({
    where: { key: SETTINGS_KEY },
    create: { key: SETTINGS_KEY },
    update: {},
    select: SETTINGS_SELECT,
  });
});

/**
 * The effective minimum order value in paise, or null when the feature is off
 * (unset or 0).
 *
 * Reads the row DIRECTLY (not through the `cache()`d getter): order placement
 * must always see the value as of *now* — a React request cache is fine for a
 * page render but must never make an order gate stale.
 */
export async function getMinOrderValuePaise(): Promise<number | null> {
  const row = await prisma.storeSettings.findUnique({
    where: { key: SETTINGS_KEY },
    select: { minOrderValuePaise: true },
  });
  const mov = row?.minOrderValuePaise;
  return typeof mov === "number" && mov > 0 ? mov : null;
}

/**
 * Update the minimum order value. `null` (or 0) disables the minimum. The
 * value is capped by the existing MAX order ceiling so the two can never
 * contradict each other (a minimum above the maximum would brick ordering).
 */
export async function updateMinOrderValue(
  minOrderValuePaise: number | null,
): Promise<StoreSettings> {
  if (minOrderValuePaise !== null) {
    if (
      !Number.isSafeInteger(minOrderValuePaise) ||
      minOrderValuePaise < 0 ||
      minOrderValuePaise > MAX_ORDER_VALUE_PAISE
    ) {
      throw new InvalidMinOrderValueError();
    }
  }
  const value =
    minOrderValuePaise && minOrderValuePaise > 0 ? minOrderValuePaise : null;
  return prisma.storeSettings.upsert({
    where: { key: SETTINGS_KEY },
    create: { key: SETTINGS_KEY, minOrderValuePaise: value },
    update: { minOrderValuePaise: value },
    select: SETTINGS_SELECT,
  });
}

/** Longest cart notice we accept — plenty for a few sentences of copy. */
export const MAX_CART_NOTICE_CHARS = 500;

/**
 * The cart notice: free-text copy the owner shows under the cart's order
 * summary (e.g. which brands are billed WITH GST and how to ask for a GST
 * bill). Trimmed; null/empty means the cart shows nothing. Direct read so an
 * admin edit reflects on the next cart view.
 */
export async function getCartNotice(): Promise<string | null> {
  const row = await prisma.storeSettings.findUnique({
    where: { key: SETTINGS_KEY },
    select: { cartNotice: true },
  });
  const text = row?.cartNotice?.trim();
  return text ? text : null;
}

export class InvalidCartNoticeError extends Error {
  constructor() {
    super(
      `Cart notice must be at most ${MAX_CART_NOTICE_CHARS} characters.`,
    );
    this.name = "InvalidCartNoticeError";
  }
}

/** Update the cart notice. Empty/whitespace clears it (the cart hides it). */
export async function updateCartNotice(
  cartNotice: string | null,
): Promise<StoreSettings> {
  const trimmed = cartNotice?.trim() ?? "";
  if (trimmed.length > MAX_CART_NOTICE_CHARS) {
    throw new InvalidCartNoticeError();
  }
  const value = trimmed === "" ? null : trimmed;
  return prisma.storeSettings.upsert({
    where: { key: SETTINGS_KEY },
    create: { key: SETTINGS_KEY, cartNotice: value },
    update: { cartNotice: value },
    select: SETTINGS_SELECT,
  });
}

/**
 * The resolved "Built with Slaby" branding config. Direct read (not the
 * request-cached getter) so an admin toggle reflects on the very next render;
 * absent/malformed JSON resolves to everything-off.
 */
export async function getSlabyBranding(): Promise<SlabyBrandingConfig> {
  const row = await prisma.storeSettings.findUnique({
    where: { key: SETTINGS_KEY },
    select: { slabyBranding: true },
  });
  return parseSlabyBranding(row?.slabyBranding);
}

/** Replace the Slaby branding config (validated by the action's zod schema). */
export async function updateSlabyBranding(
  input: SlabyBrandingInput,
): Promise<StoreSettings> {
  return prisma.storeSettings.upsert({
    where: { key: SETTINGS_KEY },
    create: { key: SETTINGS_KEY, slabyBranding: input },
    update: { slabyBranding: input },
    select: SETTINGS_SELECT,
  });
}

/**
 * The resolved delivery rules. DIRECT read (not the request-cached getter):
 * order placement freezes the disclosure, so it must see the value as of now.
 */
export async function getDeliveryRules(): Promise<DeliveryRules> {
  const row = await prisma.storeSettings.findUnique({
    where: { key: SETTINGS_KEY },
    select: { deliveryRules: true },
  });
  return parseDeliveryRules(row?.deliveryRules);
}

/** The disclosure the storefront/PDF must show, or null when off. */
export async function getDeliveryDisclosure(
  goodsPaise = 0,
): Promise<DeliveryDisclosure | null> {
  return resolveDeliveryDisclosure(await getDeliveryRules(), goodsPaise);
}

/**
 * The full delivery terms in ONE read: what to SHOW (`disclosure`) and what to
 * CHARGE (`chargePaise`). Placement and the cart both need both, and they must
 * come from the same snapshot of the rules — never two separate reads that an
 * admin edit could land between.
 */
export interface DeliveryTerms {
  disclosure: DeliveryDisclosure | null;
  /** Integer paise added to the total; 0 when delivery is off. */
  chargePaise: number;
}

export async function getDeliveryTerms(
  /**
   * The order's GOODS value after every discount, in paise. Value-banded
   * rules charge on this; a flat rule ignores it, so omitting it keeps the
   * pre-ladder behaviour exactly.
   */
  goodsPaise = 0,
): Promise<DeliveryTerms> {
  const rules = await getDeliveryRules();
  return {
    disclosure: resolveDeliveryDisclosure(rules, goodsPaise),
    chargePaise: resolveDeliveryChargePaise(rules, goodsPaise),
  };
}

/** Replace the delivery rules (validated by the action's zod schema). */
export async function updateDeliveryRules(input: DeliveryRules): Promise<StoreSettings> {
  return prisma.storeSettings.upsert({
    where: { key: SETTINGS_KEY },
    create: { key: SETTINGS_KEY, deliveryRules: input },
    update: { deliveryRules: input },
    select: SETTINGS_SELECT,
  });
}

/**
 * The seasonal-look settings (winter snow etc. — see src/lib/seasonal.ts).
 * Direct read; the root layout wraps it in a short swr cache so it costs
 * nothing per request. Absent/malformed JSON => "auto".
 */
export async function getSeasonal(): Promise<SeasonalSettings> {
  const row = await prisma.storeSettings.findUnique({
    where: { key: SETTINGS_KEY },
    select: { seasonal: true },
  });
  return parseSeasonal(row?.seasonal);
}

export async function updateSeasonal(input: SeasonalSettings): Promise<{ id: string }> {
  return prisma.storeSettings.upsert({
    where: { key: SETTINGS_KEY },
    create: { key: SETTINGS_KEY, seasonal: { ...input } },
    update: { seasonal: { ...input } },
    select: { id: true },
  });
}

/**
 * Courier details settings (src/lib/shipping.ts): whether checkout asks for the
 * delivery address + courier, the courier list, the charge note and the slip's
 * sender block. Absent/malformed → defaults (step off).
 */
export async function getShippingSettings(): Promise<ShippingSettings> {
  const row = await prisma.storeSettings.findUnique({
    where: { key: SETTINGS_KEY },
    select: { shipping: true },
  });
  return parseShippingSettings(row?.shipping);
}

export async function updateShippingSettings(input: ShippingSettings): Promise<{ id: string }> {
  return prisma.storeSettings.upsert({
    where: { key: SETTINGS_KEY },
    create: { key: SETTINGS_KEY, shipping: { ...input } },
    update: { shipping: { ...input } },
    select: { id: true },
  });
}

/** Warranty & replacement page settings (src/lib/warranty.ts), straight from the DB (admin). */
export async function getWarrantyPage(): Promise<WarrantyPage> {
  const row = await prisma.storeSettings.findUnique({ where: { key: SETTINGS_KEY }, select: { warranty: true } });
  return parseWarrantyPage(row?.warranty);
}

/**
 * The same settings for the storefront — read on every product page, so cached
 * stale-first for a minute (saving resets "warranty-page"). Fails to the OFF
 * default: a slow settings read can never block a product page.
 */
export async function getWarrantyPageCached(): Promise<WarrantyPage> {
  try {
    return await swrCached<WarrantyPage>("warranty-page", getWarrantyPage, {
      ttlMs: 60_000,
      coldBudgetMs: 800,
      fallback: parseWarrantyPage(null),
      label: "warranty-page",
    });
  } catch {
    return parseWarrantyPage(null);
  }
}

export async function updateWarrantyPage(input: WarrantyPage): Promise<{ id: string }> {
  return prisma.storeSettings.upsert({
    where: { key: SETTINGS_KEY },
    create: { key: SETTINGS_KEY, warranty: { ...input } },
    update: { warranty: { ...input } },
    select: { id: true },
  });
}

/** Popular searches for the search box (src/lib/search-popular.ts). */
export async function getPopularSearches(): Promise<PopularSearches> {
  const row = await prisma.storeSettings.findUnique({ where: { key: SETTINGS_KEY }, select: { search: true } });
  return parsePopularSearches(row?.search);
}

export async function updatePopularSearches(input: PopularSearches): Promise<{ id: string }> {
  return prisma.storeSettings.upsert({
    where: { key: SETTINGS_KEY },
    create: { key: SETTINGS_KEY, search: { ...input } },
    update: { search: { ...input } },
    select: { id: true },
  });
}
