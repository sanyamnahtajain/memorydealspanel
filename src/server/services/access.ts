import type { AccessRequest, Customer, Prisma } from "@prisma/client";
import type { AccessRequestInput } from "@/lib/schemas/customer";
import { hashPassword } from "@/server/auth/password";
import { revokeAllForCustomer } from "@/server/auth/session";
import { prisma } from "@/server/db";
import { linkGoogleAccount } from "./google-auth";
import { notifyAdmins, notifyCustomer } from "@/server/notify/push";
import { accessApprovedText } from "@/lib/notify/copy";
import {
  requestAccessLimiter,
  requestAccessFloodLimiter,
} from "@/server/security/ratelimit";
import { verifyTurnstile } from "@/server/security/turnstile";
import { AUTO_RENEW_ON_ORDER } from "@/lib/constants";
import { reviewPushLine } from "@/lib/access-review";
import { getAccessReview } from "./access-review";
import { refreshShopSummaries } from "./shop-summary";

/**
 * Access-lifecycle service — the customer price-access state machine.
 *
 * This is the single place that moves a customer through the
 * PENDING → APPROVED → EXPIRED / REJECTED / BLOCKED graph while keeping the
 * two coupled facts consistent:
 *   - `Customer.status`
 *   - the set of `AccessGrant` rows (approvedAt / expiresAt / revokedAt)
 *
 * `resolveViewer.priceAccess` is computed from exactly these two facts
 * (status === "APPROVED" AND a live, unrevoked, unexpired grant), so every
 * transition here must leave them in agreement. The unit tests assert that
 * invariant after each move.
 *
 * These functions are transport-agnostic. Authorization (assertAdmin), input
 * validation (zod) and audit/revalidation live in
 * `@/server/actions/access`. The one exception is `requestAccess`, which is a
 * PUBLIC entry point and therefore owns its own abuse protection (Turnstile +
 * rate limit) here.
 */

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function addDays(from: Date, days: number): Date {
  return new Date(from.getTime() + days * MS_PER_DAY);
}

/* ----------------------------------------------------------------------- */
/* Public: request access                                                  */
/* ----------------------------------------------------------------------- */

export type RequestAccessResult =
  | { ok: true; customerId: string; status: "PENDING"; duplicate: boolean }
  | { ok: false; error: string };

/**
 * Public access-request entry point (F-C7). Verifies the Turnstile token and
 * consumes a rate-limit point (keyed by IP), then:
 *   - dedupes by phone: if a customer already exists whose latest request is
 *     PENDING (or who is already APPROVED), we return the current state
 *     WITHOUT creating a duplicate customer/request;
 *   - otherwise creates the Customer (PENDING, hashed password) + a PENDING
 *     AccessRequest + an 'access_request' Notification, and pings admins over
 *     Web Push.
 *
 * `input` must already be validated by the caller (the action layer parses it
 * with `accessRequestSchema`, which normalizes the phone to +91XXXXXXXXXX and
 * canonicalizes the GSTIN).
 */
export async function requestAccess(
  input: AccessRequestInput,
  turnstileToken: string,
  ip: string,
  /** "google" skips the captcha — the visitor already proved a Google login
   *  (bot-resistant on its own); the IP rate limiter still applies. */
  via: "password" | "google" = "password",
  /**
   * Where the shop signed up: the gateway of the host it used and the team
   * member whose shop code it entered (src/server/auth/entry-gate.ts
   * signupGatewayContext). Both null on the main site.
   */
  placement: { gatewayId: string | null; handledByAdminId: string | null } = {
    gatewayId: null,
    handledByAdminId: null,
  },
): Promise<RequestAccessResult> {
  if (via !== "google") {
    const captcha = await verifyTurnstile(turnstileToken, ip);
    if (!captcha.ok) {
      return { ok: false, error: "Captcha verification failed. Please retry." };
    }
  }

  // Two-tier abuse wall (fixes the false "Too many requests" for real
  // customers): the tight budget is keyed on the IDENTITY (ip + phone) so a
  // person retrying their own form never collides with strangers, and the
  // per-IP wall is wide because carrier CGNAT shares one IP across thousands
  // of legitimate users. The key NEVER collapses to a shared constant — a
  // missing IP falls back to the phone digits alone.
  const phoneDigits = input.phone.replace(/\D/g, "").slice(-10);
  const identityKey = `${ip || "na"}:${phoneDigits || "na"}`;
  const [identity, flood] = await Promise.all([
    requestAccessLimiter.limit(identityKey),
    ip ? requestAccessFloodLimiter.limit(ip) : Promise.resolve({ ok: true as const }),
  ]);
  if (!identity.ok || !flood.ok) {
    return {
      ok: false,
      error: "Too many requests. Please try again in a little while.",
    };
  }

  // Dedupe by phone (Customer.phone is @unique).
  const existing = await prisma.customer.findUnique({
    where: { phone: input.phone },
    select: { id: true, status: true, gatewayId: true },
  });

  if (existing) {
    // A number belongs to ONE site. Registered on the other site (e.g. the
    // firm number on the main site while signing up on Faridabad): say so,
    // and never silently move a working shop across sites.
    const otherSite = (existing.gatewayId ?? null) !== (placement.gatewayId ?? null);
    if (otherSite && existing.status !== "REJECTED") {
      return {
        ok: false,
        error:
          "This mobile number is already registered on our other site. Use a different mobile number here, or ask the team on WhatsApp to move it to this site.",
      };
    }
    // Already approved, or a request is still pending: don't duplicate.
    if (existing.status === "APPROVED") {
      return {
        ok: false,
        error:
          "This number is already approved. Sign in with the same Google account or phone number — no new request needed.",
      };
    }
    const pending = await prisma.accessRequest.findFirst({
      // SNOOZED is still an OPEN request (just parked for later review) —
      // without it a skipped customer could file a duplicate.
      where: { customerId: existing.id, status: { in: ["PENDING", "SNOOZED"] } },
      select: { id: true },
    });
    if (pending) {
      return {
        ok: true,
        customerId: existing.id,
        status: "PENDING",
        duplicate: true,
      };
    }
    // A previously rejected/expired/blocked customer may re-apply: open a
    // fresh PENDING request and move them back to PENDING for review.
    const passwordHash = await hashPassword(input.password);
    const reopened = await prisma.customer.update({
      where: { id: existing.id },
      data: {
        businessName: input.businessName,
        contactName: input.contactName,
        passwordHash,
        email: input.email ?? null,
        gstNumber: input.gstNumber ?? null,
        city: input.city ?? null,
        // Re-applying through a site moves the shop to that site.
        gatewayId: placement.gatewayId,
        // Keep the team member already looking after the shop unless a code names a new one.
        ...(placement.handledByAdminId ? { handledByAdminId: placement.handledByAdminId } : {}),
        status: "PENDING",
        requests: { create: { status: "PENDING" } },
      },
      select: { id: true, businessName: true },
    });
    await notifyAdminsOfRequest(reopened.id, reopened.businessName, input.phone);
    return {
      ok: true,
      customerId: reopened.id,
      status: "PENDING",
      duplicate: false,
    };
  }

  const passwordHash = await hashPassword(input.password);
  const customer = await prisma.customer.create({
    data: {
      businessName: input.businessName,
      contactName: input.contactName,
      phone: input.phone,
      passwordHash,
      email: input.email ?? null,
      gstNumber: input.gstNumber ?? null,
      city: input.city ?? null,
      ...(placement.gatewayId ? { gatewayId: placement.gatewayId } : {}),
      ...(placement.handledByAdminId ? { handledByAdminId: placement.handledByAdminId } : {}),
      status: "PENDING",
      requests: { create: { status: "PENDING" } },
    },
    select: { id: true, businessName: true },
  });

  await notifyAdminsOfRequest(customer.id, customer.businessName, input.phone);

  return {
    ok: true,
    customerId: customer.id,
    status: "PENDING",
    duplicate: false,
  };
}

/**
 * Persist an in-app Notification and fire a Web Push to admins. Never throws:
 * a notification failure must not fail the access request itself.
 */
async function notifyAdminsOfRequest(
  customerId: string,
  businessName: string,
  phone: string,
): Promise<void> {
  try {
    const shopRow = await prisma.customer.findUnique({ where: { id: customerId }, select: { gatewayId: true } });
    await prisma.notification.create({
      data: {
        type: "access_request",
        // gatewayId lets the live feed show it only to that area's team.
        payload: { customerId, businessName, phone, ...(shopRow?.gatewayId ? { gatewayId: shopRow.gatewayId } : {}) },
      },
    });
  } catch (error) {
    console.error("[access] failed to persist notification:", error);
  }

  try {
    // Typed topic (not the deprecated sendPushToAdmin): staff preferences and
    // the LONG "money is waiting" ring both come from the topic catalogue.
    const shop = await prisma.customer.findUnique({ where: { id: customerId }, select: { gatewayId: true } });
    await notifyAdmins(
      "admin.access.request",
      {
        title: "New access request",
        body: `${businessName} requested price access`,
        url: `/admin/requests`,
      },
      { shop: { gatewayId: shop?.gatewayId ?? null } },
    );
  } catch (error) {
    console.error("[access] failed to send admin push:", error);
  }
}

/* ----------------------------------------------------------------------- */
/* Admin transitions                                                       */
/* ----------------------------------------------------------------------- */

export interface ApproveOptions {
  /**
   * Days of validity from now, or `null` for an unlimited (never-expiring)
   * grant. When omitted the caller-side default (30d) should be applied
   * before calling; this service treats `undefined` as `null`.
   */
  expiresInDays?: number | null;
  /** Admin id recorded as `AccessGrant.grantedBy`. */
  grantedBy: string;
}

export interface AccessGrantRecord {
  id: string;
  customerId: string;
  approvedAt: Date;
  expiresAt: Date | null;
  revokedAt: Date | null;
  grantedBy: string;
}

export interface ApproveResult {
  customer: Customer;
  grant: AccessGrantRecord;
}

/**
 * Approve a pending (or re-approve a lapsed) customer: creates a fresh
 * AccessGrant, flips the customer to APPROVED, and marks the latest PENDING
 * request APPROVED. After this, `priceAccess` is true.
 */
export async function approveRequest(
  customerId: string,
  options: ApproveOptions,
): Promise<ApproveResult> {
  const now = new Date();
  const days = options.expiresInDays ?? null;
  const expiresAt = days === null ? null : addDays(now, days);

  const grant = await prisma.accessGrant.create({
    data: {
      customerId,
      approvedAt: now,
      expiresAt,
      // Persist `revokedAt` as an explicit null so the live-grant filter
      // (`revokedAt: null`) matches this row. On MongoDB an omitted optional
      // field is absent rather than null, and Prisma's `{ revokedAt: null }`
      // equality does NOT match an absent field — so a freshly minted grant
      // must set it explicitly or the price gate never opens. The seed does
      // the same; keep them consistent.
      revokedAt: null,
      grantedBy: options.grantedBy,
    },
  });

  const customer = await prisma.customer.update({
    where: { id: customerId },
    data: { status: "APPROVED" },
  });
  await refreshShopSummaries([customerId]);

  // Any open request that also asked to CONNECT a Google sign-in: approving is
  // the admin vouching for that person, so it performs the link. This is the
  // only path that links a Google account to an existing customer on the
  // strength of a typed phone number — a human decides, never the form.
  const openRequests = await prisma.accessRequest.findMany({
    where: { customerId, status: { in: ["PENDING", "SNOOZED"] } },
    select: { linkGoogleSub: true, linkGoogleEmail: true },
  });

  await prisma.accessRequest.updateMany({
    // Approving resolves the open request whether it sat in the queue or
    // was parked in "Later" (SNOOZED).
    where: { customerId, status: { in: ["PENDING", "SNOOZED"] } },
    data: { status: "APPROVED", decidedAt: now },
  });

  for (const request of openRequests) {
    if (!request.linkGoogleSub) continue;
    try {
      await linkGoogleAccount(
        request.linkGoogleSub,
        customerId,
        request.linkGoogleEmail ?? "",
      );
    } catch (error) {
      // A failed link must not undo an approval that is already committed —
      // the customer can still sign in by phone, and re-requesting relinks.
      console.error("[access] google link on approve failed:", error);
    }
  }

  // Tell the buyer their prices are open. Fire-and-forget on purpose: the
  // approval is already committed, and `notifyCustomer` (which owns the
  // preference check) must never be able to fail or delay it.
  void notifyCustomer(customerId, "access.approved", {
    ...accessApprovedText(),
    url: "/",
  }).catch((error) => {
    console.error("[access] approval push failed:", error);
  });

  return { customer, grant };
}

/**
 * Reject a pending request: marks the latest PENDING request REJECTED (with an
 * optional reason) and sets the customer to REJECTED. No grant is created, so
 * `priceAccess` stays false.
 */
export async function rejectRequest(
  customerId: string,
  reason?: string,
): Promise<Customer> {
  const now = new Date();
  await prisma.accessRequest.updateMany({
    where: { customerId, status: { in: ["PENDING", "SNOOZED"] } },
    data: { status: "REJECTED", reason: reason ?? null, decidedAt: now },
  });
  return prisma.customer.update({
    where: { id: customerId },
    data: { status: "REJECTED" },
  });
}

/**
 * Find the customer's current live grant (unrevoked and unexpired), if any.
 * This is the exact grant `resolveViewer` keys price-access off.
 */
async function findLiveGrant(customerId: string, now: Date) {
  return prisma.accessGrant.findFirst({
    where: {
      customerId,
      revokedAt: null,
      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
    },
    orderBy: { approvedAt: "desc" },
  });
}

/**
 * The BULK form of `findLiveGrant`: which of `customerIds` hold a live grant
 * (unrevoked, unexpired) right now. Exported so audience resolvers — the admin
 * broadcast composer, mainly — can answer "who can see prices?" with ONE query
 * instead of one per customer, without restating the access rule.
 *
 * `expiringBefore` narrows to grants that END inside a window (a FINITE
 * `expiresAt` after `now` and at or before the cutoff) — the "access ending
 * soon" audience. An unlimited grant is never expiring, so it is excluded.
 *
 * Pass `null` for `customerIds` to scan every customer. Callers with a long id
 * list should chunk it themselves; the filter here is the same one
 * `findLiveGrant` uses, so the two can never drift.
 */
export async function customerIdsWithLiveGrant(
  customerIds: string[] | null = null,
  options: { now?: Date; expiringBefore?: Date } = {},
): Promise<string[]> {
  if (customerIds !== null && customerIds.length === 0) return [];
  const now = options.now ?? new Date();

  const where: Prisma.AccessGrantWhereInput = { revokedAt: null };
  if (customerIds !== null) where.customerId = { in: customerIds };
  if (options.expiringBefore) {
    where.expiresAt = { gt: now, lte: options.expiringBefore };
  } else {
    where.OR = [{ expiresAt: null }, { expiresAt: { gt: now } }];
  }

  const grants = await prisma.accessGrant.findMany({
    where,
    select: { customerId: true },
  });
  return [...new Set(grants.map((grant) => grant.customerId))];
}

/**
 * Extend / renew access by `days`.
 *
 * If the customer has a live grant we push its `expiresAt` out from the later
 * of "now" and its current expiry (so renewing early stacks time rather than
 * shortening it). If there is no live grant (expired/never granted) we create
 * a fresh grant of `days` from now and re-approve the customer — this is the
 * renewal path that flips `priceAccess` back to true.
 */
/**
 * SET a customer's price-access expiry to an exact instant (or unlimited).
 *
 * This is what every admin expiry control actually means. The ExpiryDial shows
 * a live "expires on <date>" preview, so the admin is choosing a DATE — not an
 * amount to add. `extendGrant` adds days to the CURRENT expiry, which produced
 * two bugs: the saved date never matched the previewed one for a customer who
 * still had time left, and an expiry could only ever move later, so shortening
 * one was impossible.
 *
 * `expiresAt: null` means never expires. A target in the past is allowed and
 * ends access immediately — that is the only way to cut someone off at a
 * chosen moment, and it is deliberate.
 */
export async function setGrantExpiry(
  customerId: string,
  expiresAt: Date | null,
  grantedBy: string,
): Promise<AccessGrantRecord> {
  const now = new Date();
  const live = await findLiveGrant(customerId, now);

  const grant = live
    ? await prisma.accessGrant.update({
        where: { id: live.id },
        data: { expiresAt },
      })
    : await prisma.accessGrant.create({
        data: {
          customerId,
          approvedAt: now,
          expiresAt,
          // Explicit null so `findLiveGrant`'s `revokedAt: null` filter matches
          // on MongoDB (an omitted optional field is absent, not null).
          revokedAt: null,
          grantedBy,
        },
      });

  // Keep status honest: a date already in the past is not live access.
  const stillLive = expiresAt === null || expiresAt.getTime() > now.getTime();
  await prisma.customer.update({
    where: { id: customerId },
    data: { status: stillLive ? "APPROVED" : "EXPIRED" },
  });
  await refreshShopSummaries([customerId]);

  return grant;
}

export async function extendGrant(
  customerId: string,
  days: number,
  grantedBy: string,
): Promise<AccessGrantRecord> {
  const now = new Date();
  const live = await findLiveGrant(customerId, now);

  if (live) {
    // A never-expiring grant stays never-expiring.
    if (live.expiresAt === null) {
      await prisma.customer.update({
        where: { id: customerId },
        data: { status: "APPROVED" },
      });
      return live;
    }
    const base = live.expiresAt.getTime() > now.getTime() ? live.expiresAt : now;
    const updated = await prisma.accessGrant.update({
      where: { id: live.id },
      data: { expiresAt: addDays(base, days) },
    });
    await prisma.customer.update({
      where: { id: customerId },
      data: { status: "APPROVED" },
    });
    await refreshShopSummaries([customerId]);
    return updated;
  }

  const grant = await prisma.accessGrant.create({
    data: {
      customerId,
      approvedAt: now,
      expiresAt: addDays(now, days),
      // Explicit null so `findLiveGrant`'s `revokedAt: null` filter matches
      // this row on MongoDB (an omitted optional field is absent, not null).
      revokedAt: null,
      grantedBy,
    },
  });
  await prisma.customer.update({
    where: { id: customerId },
    data: { status: "APPROVED" },
  });
  await refreshShopSummaries([customerId]);
  return grant;
}

/** Alias for `extendGrant` — renewing lapsed access is the same operation. */
export const renewGrant = extendGrant;

/** Who `grantedBy` records for an automatic (no-admin) renewal. */
export const AUTO_RENEW_GRANTED_BY = "system:auto-renew-on-order";

export type AutoRenewOutcome =
  | { extended: true; previousExpiresAt: Date; expiresAt: Date }
  | { extended: false; reason: "no-live-grant" | "never-expires" | "outside-window" };

/**
 * Auto-renewal on order (owner request). Called right after a successful
 * placement: if the buyer's LIVE grant is finite and expires within
 * `AUTO_RENEW_ON_ORDER.WINDOW_DAYS`, push its expiry out by `EXTEND_DAYS`
 * (stacked onto the current expiry via `extendGrant`, so time is never lost).
 *
 * Deliberately conservative — it only ever EXTENDS an already-live grant:
 *   - no live grant → no-op (ordering requires access, so this is defensive),
 *   - never-expiring grant → no-op (nothing to renew),
 *   - more than the window left → no-op (not yet at risk).
 */
export async function autoExtendOnOrder(
  customerId: string,
  now: Date = new Date(),
): Promise<AutoRenewOutcome> {
  const live = await findLiveGrant(customerId, now);
  if (!live) return { extended: false, reason: "no-live-grant" };
  if (live.expiresAt === null) return { extended: false, reason: "never-expires" };

  const windowEnd = addDays(now, AUTO_RENEW_ON_ORDER.WINDOW_DAYS);
  if (live.expiresAt.getTime() > windowEnd.getTime()) {
    return { extended: false, reason: "outside-window" };
  }

  const updated = await extendGrant(
    customerId,
    AUTO_RENEW_ON_ORDER.EXTEND_DAYS,
    AUTO_RENEW_GRANTED_BY,
  );
  return {
    extended: true,
    previousExpiresAt: live.expiresAt,
    // extendGrant only returns a finite expiry on this path (live was finite).
    expiresAt: updated.expiresAt ?? addDays(live.expiresAt, AUTO_RENEW_ON_ORDER.EXTEND_DAYS),
  };
}

/**
 * Revoke all live grants for a customer (sets `revokedAt`), moves them to
 * EXPIRED, and kills their sessions so price access is cut immediately. After
 * this, `priceAccess` is false. Idempotent.
 */
export async function revokeGrant(customerId: string, reason?: string): Promise<Customer> {
  const now = new Date();
  await prisma.accessGrant.updateMany({
    where: { customerId, revokedAt: null },
    // The reason travels with the grant: the admin sees it when the shop
    // asks again, and the shop sees it on its own screen (lib/my-history).
    data: { revokedAt: now, revokeReason: reason?.trim() || null },
  });
  const customer = await prisma.customer.update({
    where: { id: customerId },
    data: { status: "EXPIRED" },
  });
  await refreshShopSummaries([customerId]);
  // IDENTITY ≠ ACCESS (owner principle): expiring access closes the price
  // gate but NEVER signs the customer out — they stay logged in and see the
  // "access expired → request renewal" state. (Matches the expiry cron, which
  // also keeps sessions; only BLOCKING kicks a customer out.)
  return customer;
}

/**
 * Block a customer: flips status to BLOCKED and revokes every live grant +
 * session. A blocked customer never has price access regardless of grants.
 */
export async function blockCustomer(customerId: string): Promise<Customer> {
  const now = new Date();
  await prisma.accessGrant.updateMany({
    where: { customerId, revokedAt: null },
    data: { revokedAt: now },
  });
  const customer = await prisma.customer.update({
    where: { id: customerId },
    data: { status: "BLOCKED" },
  });
  await refreshShopSummaries([customerId]);
  await revokeAllForCustomer(customerId);
  return customer;
}

/**
 * Unblock a customer. Because blocking revoked their grants, unblocking cannot
 * silently restore price access — it returns them to REJECTED (a neutral,
 * non-approved state) from which an admin re-approves or extends to grant
 * access. `priceAccess` stays false until an explicit approve/extend.
 */
export async function unblockCustomer(customerId: string): Promise<Customer> {
  return prisma.customer.update({
    where: { id: customerId },
    data: { status: "REJECTED" },
  });
}

/* ----------------------------------------------------------------------- */
/* Cron: expire due grants                                                 */
/* ----------------------------------------------------------------------- */

export interface ExpireDueResult {
  /** Number of customers moved to EXPIRED. */
  expired: number;
  customerIds: string[];
}

/**
 * Expire grants whose `expiresAt` has passed (used by a scheduled cron).
 *
 * A customer is expired when they are currently APPROVED but have no live
 * grant at `now` (their only grants are past their `expiresAt` and none is
 * unlimited/unrevoked). We flip those customers to EXPIRED so the price gate
 * closes; the grant rows themselves are left as historical record (their
 * lapsed `expiresAt` already excludes them from `findLiveGrant`).
 */
export async function expireDueGrants(
  now: Date = new Date(),
): Promise<ExpireDueResult> {
  // Candidates: APPROVED customers who have at least one already-expired grant.
  const dueGrants = await prisma.accessGrant.findMany({
    where: {
      revokedAt: null,
      expiresAt: { lte: now },
      customer: { status: "APPROVED" },
    },
    select: { customerId: true },
  });

  const candidateIds = [...new Set(dueGrants.map((g) => g.customerId))];
  if (candidateIds.length === 0) {
    return { expired: 0, customerIds: [] };
  }

  // Fetch, in ONE query, every LIVE grant (unrevoked, unexpired) belonging to
  // any candidate. A candidate is expired iff they have no such grant. This
  // replaces the per-candidate `findLiveGrant` loop (the N+1) with a single
  // read + an in-memory set difference — same semantics as before.
  const liveGrants = await prisma.accessGrant.findMany({
    where: {
      customerId: { in: candidateIds },
      revokedAt: null,
      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
    },
    select: { customerId: true },
  });
  const stillLive = new Set(liveGrants.map((g) => g.customerId));

  const expiredIds = candidateIds.filter((id) => !stillLive.has(id));
  if (expiredIds.length === 0) {
    return { expired: 0, customerIds: [] };
  }

  await prisma.customer.updateMany({
    where: { id: { in: expiredIds } },
    data: { status: "EXPIRED" },
  });

  return { expired: expiredIds.length, customerIds: expiredIds };
}

/**
 * Compute a customer's live price-access exactly as `resolveViewer` does, from
 * status + grants. Exported so callers (and tests) can assert the price-access
 * invariant without going through the session/cookie layer.
 */
export async function computeCustomerPriceAccess(
  customerId: string,
  now: Date = new Date(),
): Promise<boolean> {
  const customer = await prisma.customer.findUnique({
    where: { id: customerId },
    select: { status: true },
  });
  if (!customer || customer.status !== "APPROVED") {
    return false;
  }
  const live = await findLiveGrant(customerId, now);
  return live !== null;
}

/** The current PENDING/APPROVED request for a customer, if any. */
export async function currentRequest(
  customerId: string,
): Promise<AccessRequest | null> {
  return prisma.accessRequest.findFirst({
    where: { customerId },
    orderBy: { createdAt: "desc" },
  });
}

/**
 * Park a PENDING request in "Later" (T: skip-and-review-later). Conditional —
 * only a request still PENDING can be snoozed, so a racing approve/reject
 * wins cleanly. Never touches the customer row (their storefront status stays
 * "pending review"; the skip is invisible to them).
 */
export async function snoozeRequest(
  requestId: string,
): Promise<{ ok: true } | { ok: false; error: "NOT_FOUND" }> {
  const res = await prisma.accessRequest.updateMany({
    where: { id: requestId, status: "PENDING" },
    data: { status: "SNOOZED" },
  });
  if (res.count === 0) return { ok: false, error: "NOT_FOUND" };
  return { ok: true };
}

/** Move a SNOOZED request back into the pending queue. */
export async function unsnoozeRequest(
  requestId: string,
): Promise<{ ok: true } | { ok: false; error: "NOT_FOUND" }> {
  const res = await prisma.accessRequest.updateMany({
    where: { id: requestId, status: "SNOOZED" },
    data: { status: "PENDING" },
  });
  if (res.count === 0) return { ok: false, error: "NOT_FOUND" };
  return { ok: true };
}

/* ------------------------------------------------------------------ */
/* Customer-initiated renewal (owner request)                          */
/* ------------------------------------------------------------------ */

export type RenewalRequestResult =
  | { ok: true; duplicate: boolean }
  | { ok: false; reason: "NOT_FOUND" | "BLOCKED" | "ACTIVE" };

/**
 * A SIGNED-IN customer asks to renew lapsed access. The identity is already
 * verified and every business detail is on file, so — unlike the public
 * request form — this touches NOTHING on the Customer row (no password, no
 * GSTIN, no status change): it only files a PENDING AccessRequest flagged
 * `renewal: true` (the admin queue badges it "Renewal") and rings the admin
 * panel (Notification → SSE takeover + Web Push).
 *
 *  - unknown customer  → NOT_FOUND (stale session edge)
 *  - BLOCKED           → refused (blocking must stay admin-reversible only)
 *  - live access       → ACTIVE (nothing to renew)
 *  - open request      → ok, duplicate: true (idempotent — no spam, no dupes)
 */
export async function requestRenewal(customerId: string): Promise<RenewalRequestResult> {
  const customer = await prisma.customer.findUnique({
    where: { id: customerId },
    select: { id: true, status: true, businessName: true, phone: true },
  });
  if (!customer) return { ok: false, reason: "NOT_FOUND" };
  if (customer.status === "BLOCKED") return { ok: false, reason: "BLOCKED" };
  if (
    customer.status === "APPROVED" &&
    (await findLiveGrant(customerId, new Date())) !== null
  ) {
    return { ok: false, reason: "ACTIVE" };
  }

  const open = await prisma.accessRequest.findFirst({
    where: { customerId, status: { in: ["PENDING", "SNOOZED"] } },
    select: { id: true },
  });
  if (open) return { ok: true, duplicate: true };

  await prisma.accessRequest.create({
    data: { customerId, status: "PENDING", renewal: true },
  });
  await notifyAdminsOfRenewal(customerId, customer.businessName, customer.phone);
  return { ok: true, duplicate: false };
}

/**
 * Someone signed in with Google and entered the phone number of an EXISTING
 * customer whose account is not linked to that Google identity.
 *
 * WHY THIS IS NOT AN AUTOMATIC LOGIN. The Google identity is verified; the
 * PHONE NUMBER IS NOT. It was simply typed into a form. Linking on it would
 * mean anyone who knows an approved retailer's number could sign in with their
 * own Google account and take over that retailer's account — their prices,
 * their order history, their business details. `resolveGoogleCustomer` already
 * links automatically on the two things that ARE proof: a previously linked
 * Google account, and a verified email that matches the customer's own.
 *
 * So this raises a request the ADMIN approves instead. That fits how the shop
 * already runs — every access request is approved by hand by someone who knows
 * these customers — and it turns a dead end into one tap. Approval performs the
 * link (see approveRequest), after which Google sign-in resolves by `sub` and
 * the customer goes straight in forever.
 */
export async function requestGoogleLink(
  customerId: string,
  sub: string,
  email: string,
): Promise<{ ok: true; duplicate: boolean }> {
  const customer = await prisma.customer.findUnique({
    where: { id: customerId },
    select: { businessName: true, phone: true },
  });
  if (!customer) return { ok: true, duplicate: false };

  // An open request for this same Google account: say so rather than piling up
  // duplicates in the admin queue.
  const open = await prisma.accessRequest.findFirst({
    where: {
      customerId,
      status: { in: ["PENDING", "SNOOZED"] },
      linkGoogleSub: sub,
    },
    select: { id: true },
  });
  if (open) return { ok: true, duplicate: true };

  await prisma.accessRequest.create({
    data: {
      customerId,
      status: "PENDING",
      // It IS a known customer coming back, so it rides the Renewal lane the
      // admin queue already surfaces.
      renewal: true,
      linkGoogleSub: sub,
      linkGoogleEmail: email,
    },
  });
  await notifyAdminsOfRenewal(customerId, customer.businessName, customer.phone);
  return { ok: true, duplicate: false };
}

/** Ring the admin panel: Notification row (→ SSE takeover) + Web Push. */
async function notifyAdminsOfRenewal(
  customerId: string,
  businessName: string,
  phone: string,
): Promise<void> {
  try {
    await prisma.notification.create({
      data: {
        type: "renewal_request",
        payload: { customerId, businessName, phone },
      },
    });
  } catch (error) {
    console.error("[access] failed to persist renewal notification:", error);
  }
  // The admin decides from the lock screen as often as from the panel — say
  // up front whether this shop actually orders (owner request).
  let historyLine: string | null = null;
  try {
    historyLine = reviewPushLine(await getAccessReview(customerId));
  } catch (error) {
    console.error("[access] renewal review failed:", error);
  }
  try {
    const shop = await prisma.customer.findUnique({ where: { id: customerId }, select: { gatewayId: true } });
    await notifyAdmins(
      "admin.access.renewal",
      {
        title: "Access renewal request",
        body: `${businessName} is asking to renew their price access.${historyLine ? ` ${historyLine}` : ""}`,
        url: "/admin/requests",
      },
      { shop: { gatewayId: shop?.gatewayId ?? null } },
    );
  } catch (error) {
    console.error("[access] renewal push failed:", error);
  }
}

/**
 * Roll back an order's auto-extension (anti-abuse, owner request): when the
 * admin cancels an order that granted "+30 days", the same days are taken
 * back off the customer's live finite grant. Clamped conservatively — an
 * unlimited grant is never touched, and if the rollback lands in the past the
 * grant simply lapses (status → EXPIRED when nothing else is live), which is
 * exactly the pre-order state the customer gamed their way out of.
 */
export async function retractAutoExtension(
  customerId: string,
  days: number,
): Promise<{ ok: true; expiresAt: Date | null } | { ok: false; reason: "NO_FINITE_GRANT" }> {
  const now = new Date();
  const live = await findLiveGrant(customerId, now);
  if (!live || live.expiresAt === null) return { ok: false, reason: "NO_FINITE_GRANT" };

  const rolledBack = addDays(live.expiresAt, -days);
  await prisma.accessGrant.update({
    where: { id: live.id },
    data: { expiresAt: rolledBack },
  });
  await refreshShopSummaries([customerId]);

  // If nothing is live any more, close the gate — session stays (identity ≠
  // access), the storefront shows "access ended".
  if (!(await computeCustomerPriceAccess(customerId, now))) {
    await prisma.customer.update({
      where: { id: customerId },
      data: { status: "EXPIRED" },
    });
  }
  return { ok: true, expiresAt: rolledBack };
}
