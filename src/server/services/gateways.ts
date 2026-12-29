import { prisma } from "@/server/db";
import { resetSwrCache, swrCached } from "@/server/cache/swr";
import {
  MAIN_SWITCHES,
  normalizeHost,
  parseEntryCodes,
  parsePriceRules,
  type GatewayBadgeSource,
  type GatewayEntryCode,
  type GatewayPriceRule,
  type GatewayPricing,
  type GatewaySwitches,
} from "@/lib/gateway/config";

/**
 * Server side of gateways (src/lib/gateway/config.ts explains the idea).
 *
 * There are a handful of gateways at most, read on every priced request and in
 * the proxy, so all of them are held in one small stale-while-revalidate cache
 * and looked up in memory by id or host. An admin save resets the cache on the
 * instance that took it; others catch up within the TTL.
 *
 * FAILURE MODE: if the gateway read fails cold, the fallback is "no gateways".
 * For a gateway shop that means it would briefly be priced as main. That is why
 * a gateway shop's rates do NOT depend on this cache alone: resolveViewer loads
 * the shop's own gateway row directly (see loadGatewayForCustomer).
 */

export type GatewayRecord = {
  id: string;
  slug: string;
  name: string;
  host: string;
  isActive: boolean;
  badgeLabel: string;
  /** Shown to this site's shops on product pages and in the cart. */
  notice: string | null;
  /** Welcome line on the shop-code page (null = default wording). */
  welcome: string | null;
  localCities: string[];
  entryCodes: GatewayEntryCode[];
  priceRules: GatewayPriceRule[];
  roundToRupees: number;
  switches: GatewaySwitches;
  defaultAccessDays: number;
};

const CACHE_KEY = "gateways";
const TTL_MS = 30_000;
const COLD_BUDGET_MS = 1_500;

type Row = Awaited<ReturnType<typeof prisma.gateway.findMany>>[number];

export function toGatewayRecord(row: Row): GatewayRecord {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    host: normalizeHost(row.host),
    isActive: row.isActive,
    badgeLabel: row.badgeLabel,
    notice: row.notice?.trim() ? row.notice.trim() : null,
    welcome: row.welcome?.trim() ? row.welcome.trim() : null,
    localCities: row.localCities,
    entryCodes: parseEntryCodes(row.entryCodes),
    priceRules: parsePriceRules(row.priceRules),
    roundToRupees: row.roundToRupees,
    switches: {
      deliveryCharge: row.deliveryCharge,
      billingGroups: row.billingGroups,
      coupons: row.coupons,
      priceOffers: row.priceOffers,
      courierDetails: row.courierDetails ?? false,
    },
    defaultAccessDays: row.defaultAccessDays,
  };
}

/** Every gateway (active or not), cached. Never throws. */
export function listGatewaysCached(): Promise<GatewayRecord[]> {
  return swrCached<GatewayRecord[]>(
    CACHE_KEY,
    async () => (await prisma.gateway.findMany({ orderBy: { createdAt: "asc" } })).map(toGatewayRecord),
    { ttlMs: TTL_MS, coldBudgetMs: COLD_BUDGET_MS, fallback: [], label: "gateways" },
  );
}

export function resetGatewayCache(): void {
  resetSwrCache(CACHE_KEY);
}

/** The ACTIVE gateway served on this host, or null for the main site. */
export async function gatewayForHost(host: string | null | undefined): Promise<GatewayRecord | null> {
  const h = normalizeHost(host);
  if (!h) return null;
  const all = await listGatewaysCached();
  return all.find((g) => g.isActive && g.host === h) ?? null;
}

export async function gatewayById(id: string | null | undefined): Promise<GatewayRecord | null> {
  if (!id) return null;
  const all = await listGatewaysCached();
  return all.find((g) => g.id === id) ?? null;
}

/**
 * A shop's own gateway, read straight from the database (not the cache), so a
 * cold or failed cache can never price a gateway shop at main-site rates. An
 * inactive gateway still prices its shops: switching a gateway off stops new
 * sign-ups, it does not quietly move existing shops onto main rates.
 */
export async function loadGatewayForCustomer(gatewayId: string): Promise<GatewayRecord | null> {
  const cached = await gatewayById(gatewayId);
  if (cached) return cached;
  const row = await prisma.gateway.findUnique({ where: { id: gatewayId } });
  return row ? toGatewayRecord(row) : null;
}

export function pricingOf(g: GatewayRecord | null | undefined): GatewayPricing | null {
  if (!g) return null;
  return { gatewayId: g.id, rules: g.priceRules, roundToRupees: g.roundToRupees };
}

export function switchesOf(g: GatewayRecord | null | undefined): GatewaySwitches {
  return g ? g.switches : MAIN_SWITCHES;
}

/**
 * Pricing and switches for one customer id, for money paths that start from a
 * customer id rather than a viewer (cart, order placement, order edits, admin
 * summaries). One indexed read of the customer's gatewayId.
 */
export async function gatewayContextForCustomer(customerId: string): Promise<{
  gateway: GatewayRecord | null;
  pricing: GatewayPricing | null;
  switches: GatewaySwitches;
}> {
  const c = await prisma.customer.findUnique({ where: { id: customerId }, select: { gatewayId: true } });
  const gateway = c?.gatewayId ? await loadGatewayForCustomer(c.gatewayId) : null;
  return { gateway, pricing: pricingOf(gateway), switches: switchesOf(gateway) };
}

/** Badge sources for admin lists (every gateway, active or not). */
export async function gatewayBadgeSources(): Promise<GatewayBadgeSource[]> {
  return (await listGatewaysCached()).map((g) => ({ id: g.id, badgeLabel: g.badgeLabel, localCities: g.localCities, name: g.name }));
}

/* ------------------------------------------------------------------ */
/* Admin: Settings › Sites                                             */
/* ------------------------------------------------------------------ */

/** A price rule as the admin form shows it (SKU and target name resolved). */
export type GatewayRuleView = {
  id: string;
  scope: GatewayPriceRule["scope"];
  targetId: string | null;
  sku: string | null;
  targetLabel: string | null;
  kind: GatewayPriceRule["kind"];
  /** Percent, or rupees for a fixed rate. */
  value: number;
};

export type GatewayEditData = {
  gateway: GatewayRecord | null;
  rules: GatewayRuleView[];
  teamAdminIds: string[];
  shopCount: number;
  /** Hand-set product / variant prices on this site (not shown on the form). */
  sitePriceCount: number;
};

/** Everything the edit page needs for one gateway (null id = a new one). */
export async function loadGatewayForEdit(id: string | null): Promise<GatewayEditData> {
  if (!id) return { gateway: null, rules: [], teamAdminIds: [], shopCount: 0, sitePriceCount: 0 };
  const row = await prisma.gateway.findUnique({ where: { id } });
  if (!row) return { gateway: null, rules: [], teamAdminIds: [], shopCount: 0, sitePriceCount: 0 };
  const g = toGatewayRecord(row);
  // Hand-set prices for single products / variants live on each product page,
  // the bulk-edit grid and the Excel import (services/site-prices); a site can
  // hold thousands of them, so the site form shows only the general rules and
  // saveGateway keeps the hand-set prices untouched.
  const formRules = g.priceRules.filter((r) => !isHandSetPrice(r));
  const ids = (scope: string) => formRules.filter((r) => r.scope === scope && r.targetId).map((r) => r.targetId!);
  const [brands, categories, products, variants, team, shopCount] = await Promise.all([
    prisma.brand.findMany({ where: { id: { in: ids("brand") } }, select: { id: true, name: true } }),
    prisma.category.findMany({ where: { id: { in: ids("category") } }, select: { id: true, name: true } }),
    prisma.product.findMany({ where: { id: { in: ids("product") } }, select: { id: true, name: true, sku: true } }),
    prisma.productVariant.findMany({
      where: { id: { in: ids("variant") } },
      select: { id: true, sku: true, product: { select: { name: true } } },
    }),
    prisma.admin.findMany({ where: { gatewayIds: { has: id } }, select: { id: true } }),
    prisma.customer.count({ where: { gatewayId: id } }),
  ]);
  const label = new Map<string, { label: string; sku: string | null }>([
    ...brands.map((b) => [b.id, { label: b.name, sku: null }] as const),
    ...categories.map((c) => [c.id, { label: c.name, sku: null }] as const),
    ...products.map((p) => [p.id, { label: p.name, sku: p.sku }] as const),
    ...variants.map((v) => [v.id, { label: `${v.product.name} (${v.sku})`, sku: v.sku }] as const),
  ]);
  return {
    gateway: g,
    teamAdminIds: team.map((a) => a.id),
    shopCount,
    sitePriceCount: g.priceRules.length - formRules.length,
    rules: formRules.map((r) => {
      const t = r.targetId ? label.get(r.targetId) : undefined;
      return {
        id: r.id,
        scope: r.scope,
        targetId: r.scope === "brand" || r.scope === "category" ? (r.targetId ?? null) : null,
        sku: t?.sku ?? null,
        targetLabel: t?.label ?? (r.scope === "all" ? null : "(item no longer exists)"),
        kind: r.kind,
        value: r.kind === "fixed" ? r.value / 100 : r.value,
      };
    }),
  };
}

export class GatewaySaveError extends Error {}

/** A fixed price on one product or variant: managed outside the site form. */
export function isHandSetPrice(r: GatewayPriceRule): boolean {
  return r.kind === "fixed" && (r.scope === "product" || r.scope === "variant") && !!r.targetId;
}

/**
 * Create or update a gateway from the admin form (already parsed by
 * gatewayFormSchema), resolve SKU rules to ids, set its team, and reset the
 * cache. Owners can never be limited to a gateway.
 */
export async function saveGateway(
  id: string | null,
  form: import("@/lib/gateway/form").GatewayForm,
): Promise<{ id: string }> {
  const main = normalizeHost(process.env.NEXT_PUBLIC_SITE_URL?.replace(/^https?:\/\//, "").replace(/\/.*$/, ""));
  const admin = normalizeHost(process.env.ADMIN_HOST);
  if (form.host === main || form.host === admin || form.host === `www.${main}` || `www.${form.host}` === main) {
    throw new GatewaySaveError("That web address is the main site or the admin. Use a separate address, e.g. fbd.thememorydeals.com.");
  }

  // Resolve SKU rules to product / variant ids.
  const skus = form.priceRules.filter((r) => r.scope === "product" || r.scope === "variant").map((r) => r.sku!.trim());
  const [products, variants] = await Promise.all([
    skus.length ? prisma.product.findMany({ where: { sku: { in: skus } }, select: { id: true, sku: true } }) : [],
    skus.length ? prisma.productVariant.findMany({ where: { sku: { in: skus } }, select: { id: true, sku: true } }) : [],
  ]);
  const productBySku = new Map(products.map((p) => [p.sku.toUpperCase(), p.id]));
  const variantBySku = new Map(variants.map((v) => [v.sku.toUpperCase(), v.id]));
  const priceRules: GatewayPriceRule[] = form.priceRules.map((r) => {
    let targetId: string | null = null;
    if (r.scope === "brand" || r.scope === "category") targetId = r.targetId;
    if (r.scope === "product" || r.scope === "variant") {
      const key = r.sku!.trim().toUpperCase();
      targetId = (r.scope === "product" ? productBySku : variantBySku).get(key) ?? null;
      if (!targetId) throw new GatewaySaveError(`No ${r.scope} has the SKU "${r.sku}".`);
    }
    return {
      id: r.id,
      scope: r.scope,
      targetId,
      kind: r.kind,
      value: r.kind === "fixed" ? Math.round(r.value * 100) : r.value,
    };
  });
  // Round-trip through the parser so only rules the price engine accepts are stored.
  const formStored = parsePriceRules(priceRules);
  if (formStored.length !== priceRules.length) throw new GatewaySaveError("One of the price rules is not valid.");
  // Keep the hand-set product / variant prices (not shown on the form), unless
  // the form itself now carries a rule for that same product or variant.
  const formTargets = new Set(formStored.filter((r) => r.targetId).map((r) => `${r.scope}:${r.targetId}`));
  const existing = id ? await prisma.gateway.findUnique({ where: { id }, select: { priceRules: true } }) : null;
  const handSet = parsePriceRules(existing?.priceRules).filter((r) => isHandSetPrice(r) && !formTargets.has(`${r.scope}:${r.targetId}`));
  const stored = [...handSet, ...formStored];

  const data = {
    name: form.name,
    slug: form.slug,
    host: form.host,
    isActive: form.isActive,
    badgeLabel: form.badgeLabel,
    notice: form.notice ? form.notice : null,
    welcome: form.welcome ? form.welcome : null,
    localCities: form.localCities,
    entryCodes: form.entryCodes.map((c) => ({
      id: c.id,
      code: c.code.trim().toUpperCase(),
      adminId: c.adminId,
      label: c.label,
    })),
    priceRules: stored,
    roundToRupees: form.roundToRupees,
    deliveryCharge: form.deliveryCharge,
    billingGroups: form.billingGroups,
    coupons: form.coupons,
    priceOffers: form.priceOffers,
    courierDetails: form.courierDetails,
    defaultAccessDays: form.defaultAccessDays,
  };

  let savedId: string;
  try {
    savedId = id
      ? (await prisma.gateway.update({ where: { id }, data, select: { id: true } })).id
      : (await prisma.gateway.create({ data, select: { id: true } })).id;
  } catch (error) {
    if (error instanceof Error && /Unique constraint|duplicate key/i.test(error.message)) {
      throw new GatewaySaveError("Another site already uses that short key or web address.");
    }
    throw error;
  }

  // Team: exactly the chosen admins carry this gateway id (owners excluded).
  const chosen = await prisma.admin.findMany({
    where: { id: { in: form.teamAdminIds } },
    select: { id: true, gatewayIds: true, role: { select: { isSystem: true, permissions: true } } },
  });
  const owners = chosen.filter((a) => a.role?.isSystem && a.role.permissions.includes("*"));
  if (owners.length > 0) throw new GatewaySaveError("An owner account always sees every shop and cannot be limited to one site.");
  const current = await prisma.admin.findMany({ where: { gatewayIds: { has: savedId } }, select: { id: true, gatewayIds: true } });
  const want = new Set(form.teamAdminIds);
  await Promise.all([
    ...current
      .filter((a) => !want.has(a.id))
      .map((a) => prisma.admin.update({ where: { id: a.id }, data: { gatewayIds: a.gatewayIds.filter((g) => g !== savedId) } })),
    ...chosen
      .filter((a) => !a.gatewayIds.includes(savedId))
      .map((a) => prisma.admin.update({ where: { id: a.id }, data: { gatewayIds: [...a.gatewayIds, savedId] } })),
  ]);

  resetGatewayCache();
  return { id: savedId };
}
