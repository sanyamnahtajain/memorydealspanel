"use server";

import { assertCustomerInScope, assertCustomersInScope } from "@/server/auth/gateway-scope";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";

import { prisma } from "@/server/db";
import { resolveViewer } from "@/server/auth/viewer";
import { assertAdmin, isForbiddenError } from "@/server/dal/guard";
import { assertPermission } from "@/server/auth/require-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { writeAudit } from "@/server/security/audit";
import {
  approveRequest,
  setGrantExpiry,
  rejectRequest,
  requestAccess as requestAccessService,
  requestGoogleLink,
  requestRenewal,
  revokeGrant,
  type RequestAccessResult,
  snoozeRequest,
  unsnoozeRequest,
} from "@/server/services/access";
import {
  bulkApprove,
  bulkSetExpiry,
  bulkReject,
  bulkRevoke,
  type BulkResult,
} from "@/server/services/customers";
import {
  getAccessReview,
  getAccessReviews,
  widensAccess,
} from "@/server/services/access-review";
import { holdMessage, OVERRIDE_REASON_MIN } from "@/lib/access-review";
import { accessRequestSchema } from "@/lib/schemas/customer";
import { randomBytes } from "node:crypto";
import {
  consumeSignupHandoff,
  linkGoogleAccount,
  refundSignupHandoff,
} from "@/server/services/google-auth";
import { createSession } from "@/server/auth/session";
import { hasPassedEntryGate, signupGatewayContext } from "@/server/auth/entry-gate";
import { objectIdSchema } from "@/lib/schemas/shared";
import {
  ACCESS_EXPIRY_PRESETS_DAYS,
  DEFAULT_ACCESS_EXPIRY_DAYS,
} from "@/lib/constants";

/**
 * Access-lifecycle server actions (grants over a selection of customers).
 *
 * These are thin transport wrappers: authorization (`assertAdmin`), input
 * validation (zod), audit and revalidation live here; the price-access state
 * machine itself lives in `@/server/services/access` +
 * `@/server/services/customers` so the invariant (status ⇄ grants) is enforced
 * in one place. Never throws to the client — failures are `{ ok:false, error }`.
 */

export type ActionResult<T = Record<string, never>> =
  | ({ ok: true } & T)
  /** `code: "ACCESS_HOLD"` = held by the approval review; resend with an
   * `override.reason` to approve anyway. */
  | { ok: false; error: string; code?: "ACCESS_HOLD" };

const ACTOR = "admin" as const;

/* ------------------------------------------------------------------ */
/* input schemas                                                       */
/* ------------------------------------------------------------------ */

/**
 * Validity chosen on approve / extend. Matches the {@link ExpiryDial}'s
 * `ExpiryActionInput`: either a preset (7/30/90 days), an explicit `expiresAt`
 * ISO timestamp (the dial's custom value), `expiresAt: null` for a
 * never-expiring grant, or absent ⇒ the default preset (30 days).
 */
// NOTE: not exported — a "use server" file may only export async functions,
// so runtime values (zod schemas) must stay module-internal.
const expiryInputSchema = z
  .object({
    /** Convenience preset selector — one of ACCESS_EXPIRY_PRESETS_DAYS. */
    presetDays: z
      .union(
        ACCESS_EXPIRY_PRESETS_DAYS.map((d) => z.literal(d)) as [
          z.ZodLiteral<number>,
          ...z.ZodLiteral<number>[],
        ],
      )
      .optional(),
    /** Explicit expiry timestamp (ISO), or null for a never-expiring grant. */
    expiresAt: z.iso.datetime().nullable().optional(),
  })
  .default({});
type ExpiryInput = z.infer<typeof expiryInputSchema>;

/**
 * Resolve an ExpiryInput to a concrete day count from now (or null = forever).
 * The services take a day count; a custom `expiresAt` is translated back to the
 * number of whole days between now and that date (min 1).
 */
function resolveDays(expiry: ExpiryInput): number | null {
  if (expiry.expiresAt !== undefined) {
    if (expiry.expiresAt === null) return null;
    const target = new Date(expiry.expiresAt).getTime();
    const diffMs = target - Date.now();
    return Math.max(1, Math.ceil(diffMs / (24 * 60 * 60 * 1000)));
  }
  if (expiry.presetDays !== undefined) return expiry.presetDays;
  return DEFAULT_ACCESS_EXPIRY_DAYS;
}

/**
 * Resolve an ExpiryInput to the exact instant access should END (null =
 * never). This mirrors the ExpiryDial's own "expires on <date>" preview —
 * `previewExpiryDate` counts from NOW — so what the admin is shown is exactly
 * what gets saved.
 */
function resolveExpiresAt(expiry: ExpiryInput): Date | null {
  if (expiry.expiresAt !== undefined) {
    return expiry.expiresAt === null ? null : new Date(expiry.expiresAt);
  }
  const days = expiry.presetDays ?? DEFAULT_ACCESS_EXPIRY_DAYS;
  const target = new Date();
  target.setDate(target.getDate() + days);
  return target;
}

/**
 * "Approve anyway": the typed reason that unlocks an approval the review
 * holds (shop approved again and again with no order). Saved in the audit.
 */
const overrideSchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(OVERRIDE_REASON_MIN, "Write a short reason to approve anyway.")
      .max(300),
  })
  .optional();

const approveSchema = z.object({
  customerId: objectIdSchema,
  expiry: expiryInputSchema,
  override: overrideSchema,
});

const rejectSchema = z.object({
  customerId: objectIdSchema,
  reason: z.string().trim().max(500).optional(),
});

const revokeSchema = z.object({
  customerId: objectIdSchema,
  /** Why ("Payment pending", …) — saved on the grant and in the audit. */
  reason: z.string().trim().max(200).optional(),
});

/** Public access-request payload: the validated form + a Turnstile token. */
const requestAccessSchema = z.object({
  form: accessRequestSchema,
  turnstileToken: z.string().default(""),
});

const bulkSchema = z.object({
  customerIds: z.array(objectIdSchema).min(1, "Select at least one customer"),
  expiry: expiryInputSchema,
});

const bulkRevokeSchema = z.object({
  customerIds: z.array(objectIdSchema).min(1, "Select at least one customer"),
});

const bulkRejectSchema = z.object({
  customerIds: z.array(objectIdSchema).min(1, "Select at least one customer"),
  reason: z.string().trim().max(500).optional(),
});

/* ------------------------------------------------------------------ */
/* helpers                                                             */
/* ------------------------------------------------------------------ */

async function guarded<T>(
  run: () => Promise<ActionResult<T>>,
): Promise<ActionResult<T>> {
  try {
    return await run();
  } catch (error) {
    if (isForbiddenError(error)) {
      return { ok: false, error: "You are not authorised to do that." };
    }
    if (error instanceof z.ZodError) {
      return { ok: false, error: error.issues[0]?.message ?? "Invalid input." };
    }
    console.error("[actions/access] unexpected error:", error);
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}

function revalidate(): void {
  revalidatePath("/admin/customers");
  revalidatePath("/admin/requests");
  revalidatePath("/admin/dashboard");
  // Pricing visibility is viewer-gated but cached per path.
  revalidatePath("/", "layout");
}

/** Collapse a service BulkResult into an action result, surfacing failures. */
function bulkResult(result: BulkResult): ActionResult<{
  count: number;
  failed: { id: string; error: string }[];
}> {
  return {
    ok: true,
    count: result.succeeded.length,
    failed: result.failed,
  };
}

/**
 * The approval review, enforced on the server: a "hold" customer is never
 * approved by a tap alone — not from a stale screen, not from a bulk bar.
 * Returns the refusal to send back, or null to go ahead (with the review, for
 * the audit trail).
 */
async function checkHold(
  customerId: string,
  override: { reason: string } | undefined,
) {
  const review = await getAccessReview(customerId);
  if (review.level === "hold" && !override) {
    return {
      refusal: { ok: false as const, error: holdMessage(review), code: "ACCESS_HOLD" as const },
      review,
    };
  }
  return { refusal: null, review };
}

/**
 * Bulk bars never approve a held customer — each one needs its own decision
 * and typed reason (from the request card or the customer profile). Held ids
 * come back as `failed` with the reason, so the admin sees exactly who and why.
 * With `expiresAt` (bulk SET-expiry) a customer whose new date gives no extra
 * time is never held — shortening is not an approval.
 */
async function splitHeld(
  customerIds: string[],
  expiresAt?: Date | null,
): Promise<{ allowed: string[]; held: { id: string; error: string }[] }> {
  const reviews = await getAccessReviews(customerIds);
  const allowed: string[] = [];
  const held: { id: string; error: string }[] = [];
  for (const id of customerIds) {
    const review = reviews.get(id);
    const isHold = review?.level === "hold";
    // Only a held customer needs the (per-id) "does this give more time?" read.
    if (isHold && (expiresAt === undefined || (await widensAccess(id, expiresAt)))) {
      held.push({ id, error: `Held — ${review.headline} Open the customer to approve anyway.` });
    } else {
      allowed.push(id);
    }
  }
  return { allowed, held };
}

function withHeld(result: BulkResult, held: { id: string; error: string }[]): BulkResult {
  return { succeeded: result.succeeded, failed: [...held, ...result.failed] };
}

/** What the audit keeps about the review behind a decision. */
function reviewAudit(
  review: Awaited<ReturnType<typeof getAccessReview>>,
  override: { reason: string } | undefined,
) {
  return {
    review: review.level,
    ordersTotal: review.history.ordersTotal,
    valueTotalPaise: review.history.valueTotalPaise,
    approvalsSinceLastOrder: review.history.approvalsSinceLastOrder,
    ...(override ? { overrideReason: override.reason } : {}),
  };
}

/** Best-effort client IP from proxy headers (used for the request rate limit). */
async function clientIp(): Promise<string> {
  const h = await headers();
  const forwarded = h.get("x-forwarded-for");
  if (forwarded) {
    return forwarded.split(",")[0]?.trim() || "unknown";
  }
  return h.get("x-real-ip")?.trim() || "unknown";
}

/* ------------------------------------------------------------------ */
/* PUBLIC: request access (storefront form — no admin gate)            */
/* ------------------------------------------------------------------ */

/**
 * PUBLIC access-request action for the Phase 7 storefront form.
 *
 * Unlike every other action in this file it is NOT admin-gated: any visitor may
 * call it. Abuse protection (Cloudflare Turnstile + a per-IP rate limit) lives
 * inside `requestAccessService`, which also dedupes by phone so a repeat submit
 * doesn't create duplicate customers/requests. On success an admin Notification
 * + Web Push is fired by the service. Returns the service result directly so the
 * form can render "pending review" (including the `duplicate` case).
 */
export async function requestAccessAction(
  input: z.input<typeof requestAccessSchema>,
): Promise<RequestAccessResult> {
  const parsed = requestAccessSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid input.",
    };
  }

  try {
    // ENTRY GATE (owner request): new intake only. The server enforces it —
    // the gate screen in the UI is just the front door, and skipping it via a
    // direct action call must not skip the check. Existing customers never
    // reach this action; they sign in.
    if (!(await hasPassedEntryGate())) {
      return {
        ok: false,
        error: "Please enter the shop code first. Ask The Memory Deals for it.",
      };
    }

    const ip = await clientIp();
    const result = await requestAccessService(
      parsed.data.form,
      parsed.data.turnstileToken,
      ip,
      "password",
      await signupGatewayContext(),
    );
    if (result.ok) {
      // Surface the new/updated pending request to the admin queue.
      revalidatePath("/admin/requests");
      revalidatePath("/admin/customers");
    }
    return result;
  } catch (error) {
    console.error("[actions/access] requestAccess failed:", error);
    return {
      ok: false,
      error: "Could not submit your request. Please try again.",
    };
  }
}

/**
 * Storefront-facing name for the request-access action. A "use server" file may
 * only export async functions (not a `const` alias), so this is a thin async
 * wrapper rather than `export const requestAccess = requestAccessAction`.
 */
export async function requestAccess(
  input: z.input<typeof requestAccessSchema>,
): Promise<RequestAccessResult> {
  return requestAccessAction(input);
}

/* ------------------------------------------------------------------ */
/* single-customer transitions                                         */
/* ------------------------------------------------------------------ */

export async function approveAccessAction(
  input: z.input<typeof approveSchema>,
): Promise<ActionResult<{ customerId: string }>> {
  return guarded<{ customerId: string }>(async () => {
    const viewer = await resolveViewer();
    assertAdmin(viewer);
    await assertPermission(viewer, PERMISSIONS.CUSTOMERS_APPROVE);

    const { customerId, expiry, override } = approveSchema.parse(input);
    await assertCustomerInScope(viewer, customerId);
    const { refusal, review } = await checkHold(customerId, override);
    if (refusal) return refusal;

    await approveRequest(customerId, {
      expiresInDays: resolveDays(expiry),
      grantedBy: viewer.adminId,
    });

    await writeAudit({
      actorType: ACTOR,
      actorId: viewer.adminId,
      action: "access.approve",
      entity: "Customer",
      entityId: customerId,
      diff: { days: resolveDays(expiry), ...reviewAudit(review, override) },
    });

    revalidate();
    return { ok: true, customerId };
  });
}

export async function extendAccessAction(
  input: z.input<typeof approveSchema>,
): Promise<ActionResult<{ customerId: string }>> {
  return guarded<{ customerId: string }>(async () => {
    const viewer = await resolveViewer();
    assertAdmin(viewer);
    await assertPermission(viewer, PERMISSIONS.CUSTOMERS_APPROVE);

    const { customerId, expiry, override } = approveSchema.parse(input);
    await assertCustomerInScope(viewer, customerId);
    const expiresAt = resolveExpiresAt(expiry);

    // Only GIVING more time is an approval decision; shortening never holds.
    let review: Awaited<ReturnType<typeof getAccessReview>> | null = null;
    if (await widensAccess(customerId, expiresAt)) {
      const check = await checkHold(customerId, override);
      if (check.refusal) return check.refusal;
      review = check.review;
    }

    // SET, not add. The dial the admin just used previews an absolute "expires
    // on <date>"; adding days to whatever expiry they already had would save a
    // different date than the one on screen, and would make shortening an
    // expiry impossible. See setGrantExpiry.
    if (expiresAt === null) {
      // Never-expiring: an approve with an unlimited grant.
      await approveRequest(customerId, {
        expiresInDays: null,
        grantedBy: viewer.adminId,
      });
    } else {
      await setGrantExpiry(customerId, expiresAt, viewer.adminId);
    }

    await writeAudit({
      actorType: ACTOR,
      actorId: viewer.adminId,
      action: "access.extend",
      entity: "Customer",
      entityId: customerId,
      diff: {
        expiresAt: expiresAt?.toISOString() ?? null,
        ...(review ? reviewAudit(review, override) : {}),
      },
    });

    revalidate();
    return { ok: true, customerId };
  });
}

export async function rejectAccessAction(
  input: z.input<typeof rejectSchema>,
): Promise<ActionResult<{ customerId: string }>> {
  return guarded(async () => {
    const viewer = await resolveViewer();
    assertAdmin(viewer);
    await assertPermission(viewer, PERMISSIONS.CUSTOMERS_APPROVE);

    const { customerId, reason } = rejectSchema.parse(input);
    await assertCustomerInScope(viewer, customerId);
    await rejectRequest(customerId, reason);

    await writeAudit({
      actorType: ACTOR,
      actorId: viewer.adminId,
      action: "access.reject",
      entity: "Customer",
      entityId: customerId,
      diff: { reason: reason ?? null },
    });

    revalidate();
    return { ok: true, customerId };
  });
}

export async function revokeAccessAction(
  input: z.input<typeof revokeSchema>,
): Promise<ActionResult<{ customerId: string }>> {
  return guarded(async () => {
    const viewer = await resolveViewer();
    assertAdmin(viewer);
    await assertPermission(viewer, PERMISSIONS.CUSTOMERS_APPROVE);

    const { customerId, reason } = revokeSchema.parse(input);
    await assertCustomerInScope(viewer, customerId);
    await revokeGrant(customerId, reason);

    await writeAudit({
      actorType: ACTOR,
      actorId: viewer.adminId,
      action: "access.revoke",
      entity: "Customer",
      entityId: customerId,
      ...(reason ? { diff: { reason } } : {}),
    });

    revalidate();
    return { ok: true, customerId };
  });
}

/* ------------------------------------------------------------------ */
/* bulk transitions                                                    */
/* ------------------------------------------------------------------ */

export async function bulkApproveAccessAction(
  input: z.input<typeof bulkSchema>,
): Promise<ActionResult<{ count: number; failed: { id: string; error: string }[] }>> {
  return guarded(async () => {
    const viewer = await resolveViewer();
    assertAdmin(viewer);
    await assertPermission(viewer, PERMISSIONS.CUSTOMERS_APPROVE);

    const { customerIds: requested, expiry } = bulkSchema.parse(input);
    await assertCustomersInScope(viewer, requested);
    const { allowed: customerIds, held } = await splitHeld(requested);
    if (customerIds.length === 0) return bulkResult({ succeeded: [], failed: held });
    const result = withHeld(
      await bulkApprove(customerIds, {
        expiresInDays: resolveDays(expiry),
        grantedBy: viewer.adminId,
      }),
      held,
    );

    await writeAudit({
      actorType: ACTOR,
      actorId: viewer.adminId,
      action: "access.bulkApprove",
      entity: "Customer",
      entityId: customerIds[0]!,
      diff: { customerIds, days: resolveDays(expiry) },
    });

    revalidate();
    return bulkResult(result);
  });
}

export async function bulkExtendAccessAction(
  input: z.input<typeof bulkSchema>,
): Promise<ActionResult<{ count: number; failed: { id: string; error: string }[] }>> {
  return guarded(async () => {
    const viewer = await resolveViewer();
    assertAdmin(viewer);
    await assertPermission(viewer, PERMISSIONS.CUSTOMERS_APPROVE);

    const { customerIds: requested, expiry } = bulkSchema.parse(input);
    await assertCustomersInScope(viewer, requested);
    const expiresAt = resolveExpiresAt(expiry);
    const { allowed: customerIds, held } = await splitHeld(requested, expiresAt);
    if (customerIds.length === 0) return bulkResult({ succeeded: [], failed: held });
    // SET, like the single-customer path — the same dial previews the same
    // absolute date here, so the two must not disagree.
    const result = withHeld(
      expiresAt === null
        ? await bulkApprove(customerIds, {
            expiresInDays: null,
            grantedBy: viewer.adminId,
          })
        : await bulkSetExpiry(customerIds, expiresAt, viewer.adminId),
      held,
    );

    await writeAudit({
      actorType: ACTOR,
      actorId: viewer.adminId,
      action: "access.bulkExtend",
      entity: "Customer",
      entityId: customerIds[0]!,
      diff: { customerIds, expiresAt: expiresAt?.toISOString() ?? null },
    });

    revalidate();
    return bulkResult(result);
  });
}

export async function bulkRevokeAccessAction(
  input: z.input<typeof bulkRevokeSchema>,
): Promise<ActionResult<{ count: number; failed: { id: string; error: string }[] }>> {
  return guarded(async () => {
    const viewer = await resolveViewer();
    assertAdmin(viewer);
    await assertPermission(viewer, PERMISSIONS.CUSTOMERS_APPROVE);

    const { customerIds } = bulkRevokeSchema.parse(input);
    await assertCustomersInScope(viewer, customerIds);
    const result = await bulkRevoke(customerIds);

    await writeAudit({
      actorType: ACTOR,
      actorId: viewer.adminId,
      action: "access.bulkRevoke",
      entity: "Customer",
      entityId: customerIds[0]!,
      diff: { customerIds },
    });

    revalidate();
    return bulkResult(result);
  });
}

export async function bulkRejectAccessAction(
  input: z.input<typeof bulkRejectSchema>,
): Promise<ActionResult<{ count: number; failed: { id: string; error: string }[] }>> {
  return guarded(async () => {
    const viewer = await resolveViewer();
    assertAdmin(viewer);
    await assertPermission(viewer, PERMISSIONS.CUSTOMERS_APPROVE);

    const { customerIds, reason } = bulkRejectSchema.parse(input);
    await assertCustomersInScope(viewer, customerIds);
    const result = await bulkReject(customerIds, reason);

    await writeAudit({
      actorType: ACTOR,
      actorId: viewer.adminId,
      action: "access.bulkReject",
      entity: "Customer",
      entityId: customerIds[0]!,
      diff: { customerIds, reason: reason ?? null },
    });

    revalidate();
    return bulkResult(result);
  });
}


/**
 * Request-access completion for a GOOGLE-authenticated visitor (no password,
 * no captcha — the Google login already proves a human + a verified email).
 * The `g` handoff token is single-use and 15-minute; the EMAIL comes from the
 * token (never the form), the password is an unusable random value, and on
 * success the Google identity is linked and the visitor is signed in
 * immediately (price-gated until approved, same as password login). A failure
 * AFTER the consume refunds the token so fixing a field never forces a fresh
 * Google round-trip.
 */
/**
 * What a Google-authenticated request can end in. Wider than the service's
 * `RequestAccessResult` because two of these outcomes are decisions the ACTION
 * makes — it is the only layer holding both the verified Google identity and
 * the existing customer.
 */
export type GoogleAccessResult =
  | RequestAccessResult
  /** Identity proven (Google email is the customer's own) — signed in. */
  | { ok: true; customerId: string; signedIn: true }
  /** Identity unproven — the admin was asked to connect the sign-in. */
  | { ok: true; customerId: string; linkRequested: true; duplicate: boolean };

export async function requestAccessViaGoogle(input: {
  form: {
    businessName: string;
    contactName: string;
    phone: string;
    gstNumber?: string;
    city: string;
  };
  g: string;
}): Promise<GoogleAccessResult> {
  const g = typeof input.g === "string" ? input.g : "";
  const handoff = g ? await consumeSignupHandoff(g) : null;
  if (!handoff) {
    return {
      ok: false,
      error: "Your Google sign-in expired — please tap Continue with Google again.",
    };
  }

  const parsed = accessRequestSchema.safeParse({
    ...input.form,
    email: handoff.email, // ALWAYS the verified Google email
    password: randomBytes(24).toString("base64url"), // unusable; Google is the login
  });
  if (!parsed.success) {
    await refundSignupHandoff(g);
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid input.",
    };
  }

  try {
    // ENTRY GATE: same rule as the password path. A Google sign-in that
    // resolved to an EXISTING customer never reaches this action (the
    // callback signs them in directly), so this only ever gates new intake
    // and unproven link requests — both of which land in the admin queue.
    if (!(await hasPassedEntryGate())) {
      await refundSignupHandoff(g);
      return {
        ok: false,
        error: "Please enter the shop code first. Ask The Memory Deals for it.",
      };
    }

    const ip = await clientIp();

    // A Google visitor typing the phone number of an EXISTING customer used to
    // hit a dead end: "this number is already approved — sign in with the same
    // Google account", which is impossible advice when THIS is the Google
    // account they have. Two outcomes now, and which one applies is decided by
    // whether the identity is actually proven:
    //
    //  - the Google email matches the customer's own → both identifiers are
    //    verified, so link and sign in right here, no request, no waiting;
    //  - it does not → raise a request for the admin to approve, because a
    //    typed phone number is not proof of anything.
    const existing = await prisma.customer.findUnique({
      where: { phone: parsed.data.phone },
      select: { id: true, email: true, status: true },
    });

    if (existing && existing.status !== "BLOCKED") {
      const sameEmail =
        typeof existing.email === "string" &&
        existing.email.toLowerCase() === handoff.email.toLowerCase();

      if (sameEmail) {
        await linkGoogleAccount(handoff.sub, existing.id, handoff.email);
        await createSession({ kind: "customer", customerId: existing.id });
        return { ok: true, customerId: existing.id, signedIn: true };
      }

      const link = await requestGoogleLink(existing.id, handoff.sub, handoff.email);
      revalidatePath("/admin/requests");
      revalidatePath("/admin/customers");
      return {
        ok: true,
        customerId: existing.id,
        linkRequested: true,
        duplicate: link.duplicate,
      };
    }

    const result = await requestAccessService(parsed.data, "", ip, "google", await signupGatewayContext());
    if (!result.ok) {
      await refundSignupHandoff(g);
      return result;
    }
    await linkGoogleAccount(handoff.sub, result.customerId, handoff.email);
    // Sign the requester in right away (PENDING = price-gated, like password
    // login) so they land in their account and can watch the approval status.
    await createSession({ kind: "customer", customerId: result.customerId });
    revalidatePath("/admin/requests");
    revalidatePath("/admin/customers");
    return result;
  } catch (error) {
    await refundSignupHandoff(g);
    console.error("[actions/access] requestAccessViaGoogle failed:", error);
    return {
      ok: false,
      error: "Could not submit your request. Please try again.",
    };
  }
}

const snoozeSchema = z.object({ requestId: objectIdSchema });

/**
 * Skip a request for now (T: review later): parks it in the "Later" tab.
 * Same permission rung as approve/reject — it's a queue-management decision.
 */
export async function snoozeAccessAction(
  input: z.input<typeof snoozeSchema>,
): Promise<ActionResult<{ requestId: string }>> {
  return guarded<{ requestId: string }>(async () => {
    const viewer = await resolveViewer();
    assertAdmin(viewer);
    await assertPermission(viewer, PERMISSIONS.CUSTOMERS_APPROVE);
    const { requestId } = snoozeSchema.parse(input);
    {
      const req = await prisma.accessRequest.findUnique({ where: { id: requestId }, select: { customerId: true } });
      if (req) await assertCustomerInScope(viewer, req.customerId);
    }
    const res = await snoozeRequest(requestId);
    if (!res.ok) return { ok: false, error: "This request was already handled." };
    await writeAudit({
      actorType: ACTOR,
      actorId: viewer.adminId,
      action: "access.snooze",
      entity: "AccessRequest",
      entityId: requestId,
    });
    revalidate();
    return { ok: true, requestId };
  });
}

/** Move a skipped request back into the pending queue. */
export async function unsnoozeAccessAction(
  input: z.input<typeof snoozeSchema>,
): Promise<ActionResult<{ requestId: string }>> {
  return guarded<{ requestId: string }>(async () => {
    const viewer = await resolveViewer();
    assertAdmin(viewer);
    await assertPermission(viewer, PERMISSIONS.CUSTOMERS_APPROVE);
    const { requestId } = snoozeSchema.parse(input);
    {
      const req = await prisma.accessRequest.findUnique({ where: { id: requestId }, select: { customerId: true } });
      if (req) await assertCustomerInScope(viewer, req.customerId);
    }
    const res = await unsnoozeRequest(requestId);
    if (!res.ok) return { ok: false, error: "This request was already handled." };
    await writeAudit({
      actorType: ACTOR,
      actorId: viewer.adminId,
      action: "access.unsnooze",
      entity: "AccessRequest",
      entityId: requestId,
    });
    revalidate();
    return { ok: true, requestId };
  });
}

/**
 * A SIGNED-IN customer requests renewal of lapsed access (owner flow: "your
 * access expired → one tap → I get ringed"). No form, no field re-entry —
 * the service files a renewal-flagged PENDING request from the record we
 * already hold. Idempotent (an open request returns duplicate: true).
 */
export async function requestRenewalAction(): Promise<
  ActionResult<{ duplicate: boolean }>
> {
  return guarded<{ duplicate: boolean }>(async () => {
    const viewer = await resolveViewer();
    if (viewer.kind !== "customer") {
      return { ok: false, error: "Please sign in first." };
    }

    const result = await requestRenewal(viewer.customerId);
    if (!result.ok) {
      switch (result.reason) {
        case "ACTIVE":
          return { ok: false, error: "Your access is still active — nothing to renew." };
        case "BLOCKED":
          return { ok: false, error: "This account is blocked. Please contact the store." };
        default:
          return { ok: false, error: "We couldn't find your account. Please sign in again." };
      }
    }

    await writeAudit({
      actorType: "customer",
      actorId: viewer.customerId,
      action: "access.renewalRequest",
      entity: "Customer",
      entityId: viewer.customerId,
      diff: { duplicate: result.duplicate },
    });
    revalidatePath("/account");
    revalidatePath("/admin/requests");
    return { ok: true, duplicate: result.duplicate };
  });
}
