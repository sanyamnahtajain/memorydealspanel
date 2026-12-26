import type { Prisma } from "@prisma/client";
import { prisma } from "@/server/db";
import { ejIds } from "@/server/lib/ejson";
import { UserFacingError } from "@/lib/user-facing-error";
import type { AdminViewer, ViewerContext } from "@/server/types/viewer";

/**
 * Admin gateway scope: which shops an admin may see and act on.
 *
 * An admin with no gateway ids (the owner, Raj, the main team) sees every shop.
 * An admin with ids (e.g. Vivek and Bittu: Faridabad) sees ONLY shops of those
 * gateways, and everything hanging off them: requests, orders, follow-ups and
 * access. There is no "main" id, so a scoped admin never sees a main-site shop.
 *
 * Every admin list and every per-customer action goes through one of these, so
 * the rule lives in one place:
 *   - customerScopeWhere    → Prisma `where` on Customer
 *   - customerScopeMatch    → raw Mongo `$match` on Customer (aggregateRaw lists)
 *   - orderScopeWhere       → Prisma `where` on Order
 *   - assertCustomerInScope → per-row guard for detail pages and actions
 */

export type GatewayScope = { all: true } | { all: false; gatewayIds: string[] };

/**
 * Anything that says who is asking: a full viewer, or the trimmed admin that
 * adminAction() hands its callback ({ adminId, name, gatewayIds }).
 */
export type ScopeSubject = ViewerContext | AdminViewer | { adminId: string; gatewayIds?: string[] };

export function scopeOf(viewer: ScopeSubject): GatewayScope {
  if ("kind" in viewer && viewer.kind !== "admin") return { all: false, gatewayIds: [] };
  const ids = viewer.gatewayIds ?? [];
  return ids.length === 0 ? { all: true } : { all: false, gatewayIds: ids };
}

export function isScoped(viewer: ScopeSubject): boolean {
  return !scopeOf(viewer).all;
}

/**
 * Optional narrowing an UNSCOPED admin picks in the UI (Main / Faridabad
 * switch): "main" = shops with no gateway, a gateway id = that gateway only.
 * A scoped admin's pick can only narrow inside their own scope.
 */
export type GatewayPick = "all" | "main" | string;

export function customerScopeWhere(
  viewer: ScopeSubject,
  pick: GatewayPick = "all",
): Prisma.CustomerWhereInput {
  const scope = scopeOf(viewer);
  if (scope.all) {
    // Older shops have no gatewayId field at all; on MongoDB `null` does not
    // match a missing field, so "main" checks both. Wrapped in AND so a
    // caller's own OR (search) cannot overwrite it.
    if (pick === "main") return { AND: [{ OR: [{ gatewayId: null }, { gatewayId: { isSet: false } }] }] };
    if (pick !== "all") return { gatewayId: pick };
    return {};
  }
  if (pick !== "all" && pick !== "main" && scope.gatewayIds.includes(pick)) {
    return { gatewayId: pick };
  }
  return { gatewayId: { in: scope.gatewayIds } };
}

/** The same rule as a raw `$match` fragment (EJSON ids) for aggregateRaw. */
export function customerScopeMatch(
  viewer: ScopeSubject,
  pick: GatewayPick = "all",
): Prisma.InputJsonObject {
  const scope = scopeOf(viewer);
  if (scope.all) {
    // Main-site shops have no gatewayId field at all (or null): `$in: [null]`
    // matches both.
    if (pick === "main") return { gatewayId: { $in: [null] } };
    if (pick !== "all") return { gatewayId: { $in: ejIds([pick]) } };
    return {};
  }
  const ids = pick !== "all" && pick !== "main" && scope.gatewayIds.includes(pick) ? [pick] : scope.gatewayIds;
  return { gatewayId: { $in: ejIds(ids) } };
}

export function orderScopeWhere(
  viewer: ScopeSubject,
  pick: GatewayPick = "all",
): Prisma.OrderWhereInput {
  const where = customerScopeWhere(viewer, pick);
  return Object.keys(where).length === 0 ? {} : { customer: where };
}

/** Thrown when a scoped admin reaches a shop outside their gateways. */
export class OutOfScopeError extends UserFacingError {
  constructor() {
    super("This shop is not in your area.");
    this.name = "OutOfScopeError";
  }
}

/** Is this one shop visible to this admin? Unscoped admins: always. */
export async function customerInScope(
  viewer: ScopeSubject,
  customerId: string,
): Promise<boolean> {
  const scope = scopeOf(viewer);
  if (scope.all) return true;
  const row = await prisma.customer.findUnique({ where: { id: customerId }, select: { gatewayId: true } });
  return !!row?.gatewayId && scope.gatewayIds.includes(row.gatewayId);
}

export async function assertCustomerInScope(
  viewer: ScopeSubject,
  customerId: string,
): Promise<void> {
  if (!(await customerInScope(viewer, customerId))) throw new OutOfScopeError();
}

/** The same check for an order (via its shop). */
export async function assertOrderInScope(
  viewer: ScopeSubject,
  orderId: string,
): Promise<void> {
  if (scopeOf(viewer).all) return;
  const row = await prisma.order.findUnique({ where: { id: orderId }, select: { customerId: true } });
  if (!row) return; // not-found is the caller's job
  await assertCustomerInScope(viewer, row.customerId);
}

/**
 * The switch options this admin gets and the pick read from `?gw=`. Unscoped:
 * All / Main / each gateway. Scoped to one gateway: no switch. Scoped to
 * several: All (theirs) / each of theirs.
 */
export function gatewayPickFor(
  viewer: ScopeSubject,
  gateways: { id: string; name: string }[],
  raw: string | undefined,
): { pick: GatewayPick; options: { value: string; label: string }[] } {
  const scope = scopeOf(viewer);
  const visible = scope.all ? gateways : gateways.filter((g) => scope.gatewayIds.includes(g.id));
  const options =
    visible.length === 0
      ? []
      : [
          { value: "all", label: "All" },
          ...(scope.all ? [{ value: "main", label: "Main site" }] : []),
          ...visible.map((g) => ({ value: g.id, label: g.name })),
        ];
  const valid = new Set(options.map((o) => o.value));
  const pick = raw && valid.has(raw) ? raw : "all";
  return { pick, options: scope.all || visible.length > 1 ? options : [] };
}

/** Every one of these shops must be in scope (bulk actions refuse as a whole). */
export async function assertCustomersInScope(
  viewer: ScopeSubject,
  customerIds: readonly string[],
): Promise<void> {
  const scope = scopeOf(viewer);
  if (scope.all || customerIds.length === 0) return;
  const inScope = await prisma.customer.count({
    where: { id: { in: [...new Set(customerIds)] }, gatewayId: { in: scope.gatewayIds } },
  });
  if (inScope !== new Set(customerIds).size) throw new OutOfScopeError();
}

/** Non-throwing order check for pages (render not-found instead of an error). */
export async function orderInScope(viewer: ScopeSubject, orderId: string): Promise<boolean> {
  if (scopeOf(viewer).all) return true;
  const row = await prisma.order.findUnique({ where: { id: orderId }, select: { customerId: true } });
  return row ? customerInScope(viewer, row.customerId) : true;
}
