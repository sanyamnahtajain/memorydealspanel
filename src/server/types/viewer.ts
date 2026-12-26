import { hasPermission, type Permission } from "@/lib/permissions";
import type { CustomerStatus } from "@/lib/schemas/shared";
import { MAIN_SWITCHES, type GatewayPricing, type GatewaySwitches } from "@/lib/gateway/config";

/**
 * ViewerContext is computed once per request (middleware/session lookup)
 * and threaded through the DAL. It is THE price gate: price fields are
 * only ever selected/serialized when `canSeePrices(viewer)` is true.
 */
export interface AnonViewer {
  kind: "anon";
}

export interface CustomerViewer {
  kind: "customer";
  customerId: string;
  /**
   * True only when status is APPROVED and there is an active, unexpired,
   * unrevoked AccessGrant. Computed at session resolution — never trust
   * a client-supplied value.
   */
  priceAccess: boolean;
  status: CustomerStatus;
  /** The shop's gateway (sub-store); absent or null = the main site. */
  gatewayId?: string | null;
  /**
   * That gateway's price rules, loaded with the viewer so every price path
   * applies them (src/lib/gateway/pricing.ts). Absent or null = normal rates.
   */
  pricing?: GatewayPricing | null;
  /** That gateway's on/off features (delivery charge, billing groups, coupons, offers). */
  switches?: GatewaySwitches;
}

export interface AdminViewer {
  kind: "admin";
  adminId: string;
  /** Display name, resolved from the Admin row at session time. */
  name: string;
  /** Assigned role id, or null when the admin has no role. */
  roleId: string | null;
  /**
   * Flattened permission keys from the admin's role. The Owner role's `["*"]`
   * wildcard flows through verbatim and is expanded by `hasPermission`.
   */
  permissions: string[];
  /**
   * Gateway scope: absent or empty = sees every shop. Otherwise the admin only
   * sees and acts on shops of these gateways (src/server/auth/gateway-scope.ts).
   */
  gatewayIds?: string[];
}

export type ViewerContext = AnonViewer | CustomerViewer | AdminViewer;

/** Singleton for unauthenticated requests. */
export const ANON_VIEWER: AnonViewer = Object.freeze({ kind: "anon" });

export function isAnon(viewer: ViewerContext): viewer is AnonViewer {
  return viewer.kind === "anon";
}

export function isCustomer(viewer: ViewerContext): viewer is CustomerViewer {
  return viewer.kind === "customer";
}

export function isAdmin(viewer: ViewerContext): viewer is AdminViewer {
  return viewer.kind === "admin";
}

/**
 * Does this viewer hold `key`? Only admins carry permissions; anon/customer
 * viewers never do. The Owner wildcard is honoured via `hasPermission`.
 */
export function viewerHasPermission(
  viewer: ViewerContext,
  key: Permission,
): boolean {
  return viewer.kind === "admin" && hasPermission(viewer.permissions, key);
}

/**
 * The single price-gate predicate. Admins always see prices; customers
 * only with an APPROVED status AND a live access grant. Belt-and-braces:
 * both conditions are required even though priceAccess implies approval.
 */
export function canSeePrices(viewer: ViewerContext): boolean {
  if (viewer.kind === "admin") {
    return true;
  }
  return (
    viewer.kind === "customer" &&
    viewer.priceAccess &&
    viewer.status === "APPROVED"
  );
}

/**
 * The single WhatsApp-contact gate (owner request): the shop's WhatsApp is
 * reachable ONLY by viewers whose price access is live — exactly the
 * `canSeePrices` set. Anyone else (anon visitors from Instagram, PENDING /
 * REJECTED / EXPIRED / BLOCKED customers) gets a "request access" affordance
 * instead of a wa.me link, so the number never reaches them. Kept as its own
 * predicate so the two policies can diverge later without a hunt.
 */
export function canContactOnWhatsApp(viewer: ViewerContext): boolean {
  return canSeePrices(viewer);
}

/** The price rules this viewer is priced under (null = normal rates). Admins see normal rates. */
export function viewerPricing(viewer: ViewerContext): GatewayPricing | null {
  return viewer.kind === "customer" ? (viewer.pricing ?? null) : null;
}

/** Which store features apply to this viewer's shop (main site: all of them). */
export function viewerSwitches(viewer: ViewerContext): GatewaySwitches {
  return viewer.kind === "customer" ? (viewer.switches ?? MAIN_SWITCHES) : MAIN_SWITCHES;
}
