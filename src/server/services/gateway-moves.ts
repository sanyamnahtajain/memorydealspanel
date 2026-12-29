import { prisma } from "@/server/db";
import { normalizeCity } from "@/lib/gateway/config";
import { refreshShopSummaries } from "@/server/services/shop-summary";
import { gatewayById } from "@/server/services/gateways";

/**
 * Moving shops between sites (owner ask, 29 Dec: "give them tools so there is
 * no dependency on us"). A Faridabad shop that signed up on the main site
 * before Faridabad had its own address keeps main-site rates until someone
 * moves it; the team does that from Settings › Sites › <site> without help.
 *
 * Moving only changes Customer.gatewayId (and, optionally, who handles the
 * shop). Everything else already follows that field per request: rates,
 * discounts, delivery, coupons, the notice, and which address the shop is
 * sent to. Past orders keep the prices they were placed at.
 */

export interface SiteShopRow {
  id: string;
  businessName: string;
  contactName: string;
  city: string | null;
  status: string;
  createdAt: string;
}

const MAX_ROWS = 500;
const ROW_SELECT = { id: true, businessName: true, contactName: true, city: true, status: true, createdAt: true } as const;

function toRow(c: { id: string; businessName: string; contactName: string; city: string | null; status: string; createdAt: Date }): SiteShopRow {
  return { ...c, createdAt: c.createdAt.toISOString() };
}

/** Main-site shops whose city is one of this site's area cities. */
export async function listAreaShopsOnMainSite(gatewayId: string): Promise<SiteShopRow[]> {
  const g = await gatewayById(gatewayId);
  if (!g) return [];
  const area = new Set(g.localCities.map(normalizeCity).filter(Boolean));
  if (area.size === 0) return [];
  // Old shops have no gatewayId field at all; `null` alone would miss them (Prisma + Mongo).
  const rows = await prisma.customer.findMany({
    where: { OR: [{ gatewayId: null }, { gatewayId: { isSet: false } }], city: { not: null } },
    select: ROW_SELECT,
    orderBy: { businessName: "asc" },
  });
  return rows.filter((r) => area.has(normalizeCity(r.city))).slice(0, MAX_ROWS).map(toRow);
}

/** Shops that belong to this site. */
export async function listShopsOnSite(gatewayId: string): Promise<SiteShopRow[]> {
  const rows = await prisma.customer.findMany({
    where: { gatewayId },
    select: ROW_SELECT,
    orderBy: { businessName: "asc" },
    take: MAX_ROWS,
  });
  return rows.map(toRow);
}

export class MoveShopsError extends Error {}

/**
 * Move shops to a site (gatewayId) or back to the main site (null). Returns
 * how many shops actually changed. handledByAdminId is set only when given.
 */
export async function moveShopsToSite(
  customerIds: string[],
  gatewayId: string | null,
  handledByAdminId?: string | null,
): Promise<{ moved: number }> {
  const ids = [...new Set(customerIds)];
  if (ids.length === 0) return { moved: 0 };
  if (gatewayId) {
    const g = await gatewayById(gatewayId);
    if (!g) throw new MoveShopsError("That site no longer exists.");
  }
  const notThereYet = gatewayId
    ? { OR: [{ gatewayId: null }, { gatewayId: { isSet: false } }, { gatewayId: { not: gatewayId } }] }
    : { gatewayId: { not: null } };
  const res = await prisma.customer.updateMany({
    where: { id: { in: ids }, ...notThereYet },
    data: {
      gatewayId,
      ...(handledByAdminId !== undefined ? { handledByAdminId } : {}),
    },
  });
  await refreshShopSummaries(ids);
  return { moved: res.count };
}

/**
 * Any shop by mobile number, whatever its city (Raghav, 29 Dec: "9998882138
 * isko shift karna h" — a Delhi-registered number that never shows in the
 * area list). Matches on the last 10 digits; returns at most 5 shops.
 */
export async function findShopsByPhone(raw: string): Promise<(SiteShopRow & { gatewayId: string | null })[]> {
  const digits = raw.replace(/\D/g, "").slice(-10);
  if (digits.length < 10) return [];
  const rows = await prisma.customer.findMany({
    where: { phone: { endsWith: digits } },
    select: { ...ROW_SELECT, gatewayId: true },
    take: 5,
  });
  return rows.map((r) => ({ ...toRow(r), gatewayId: r.gatewayId ?? null }));
}
