import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies, headers } from "next/headers";

import { prisma } from "@/server/db";
import { resetSwrCache, swrCached } from "@/server/cache/swr";
import { matchEntryCode, type GatewayEntryCode } from "@/lib/gateway/config";
import { gatewayForHost, listGatewaysCached, type GatewayRecord } from "@/server/services/gateways";
import { otherSiteForCode, type OtherSite } from "@/lib/gateway/other-site";
import { PRIMARY_SITE_URL } from "@/app/seo-site-url";
import {
  ENTRY_GATE_OFF,
  entryCodeMatches,
  normalizeEntryCode,
  parseEntryGate,
  type EntryGate,
} from "@/lib/entry-gate";

/**
 * Server side of the entry gate (see src/lib/entry-gate.ts for what it is and
 * is not). This module owns:
 *
 *  - reading/writing the gate config on the StoreSettings singleton;
 *  - the device cookie a visitor earns by entering the code once, so they are
 *    not re-asked on every visit;
 *  - verifying that cookie inside the request/sign-up actions — the SERVER
 *    enforces the gate; the UI screen is only the front door.
 *
 * THE COOKIE IS BOUND TO THE CODE. Its value is HMAC(secret, current code),
 * so the moment the owner changes the code every previously issued cookie
 * stops verifying — "change the password" and "kick out everyone who had the
 * old one" are the same single action, which is the whole point of rotation
 * after a leak. No per-device revocation list needed.
 */

const SETTINGS_KEY = "default";
export const ENTRY_GATE_COOKIE = "md_gate";
/** How long a device that entered the code stays trusted. */
const GATE_COOKIE_MAX_AGE_S = 90 * 24 * 60 * 60;

function gateSecret(): string {
  // AUTH_SECRET is already required in production for sessions; reusing it
  // adds no new deployment step. The derivation prefix keeps this HMAC's
  // domain separate from anything else the secret signs.
  return process.env.AUTH_SECRET ?? "dev-only-entry-gate";
}

function gateToken(code: string): string {
  return createHmac("sha256", gateSecret())
    .update(`entry-gate:${normalizeEntryCode(code)}`)
    .digest("hex");
}

/* ------------------------------------------------------------------ */
/* gateways (sub-stores): their own codes, one per team member         */
/* ------------------------------------------------------------------ */
//
// On a gateway host (e.g. fbd.thememorydeals.com) the wall is ALWAYS up and
// opens only with one of that gateway's codes; the main site's code does not
// work there and vice versa. The cookie is host-only, so the two sites never
// share a passed gate. The cookie value is bound to the gateway AND the code,
// so it also tells sign-up which code (and so which team member) brought the
// shop in. A gateway with no codes yet lets nobody new in: sign-in still works.

function gatewayCodeToken(gatewayId: string, code: string): string {
  return createHmac("sha256", gateSecret())
    .update(`gateway-gate:${gatewayId}:${normalizeEntryCode(code)}`)
    .digest("hex");
}

/** Every cookie value that opens this gateway's wall (one per code). */
export function gatewayGateTokens(gateway: GatewayRecord): string[] {
  return gateway.entryCodes.map((c) => gatewayCodeToken(gateway.id, c.code));
}

/** The active gateway served on THIS request's host, or null for the main site. */
export async function currentGateway(): Promise<GatewayRecord | null> {
  try {
    const h = await headers();
    // `host` only, the same header the proxy routes on (Vercel sets it to the
    // real host); a client-supplied forwarding header must never pick a site.
    return await gatewayForHost(h.get("host"));
  } catch {
    // Outside a request (scripts, tests): the main site.
    return null;
  }
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  try {
    return timingSafeEqual(Buffer.from(a), Buffer.from(b));
  } catch {
    return false;
  }
}

/** The gateway code THIS device entered (still valid), or null. */
export async function passedGatewayCode(gateway: GatewayRecord): Promise<GatewayEntryCode | null> {
  const presented = (await cookies()).get(ENTRY_GATE_COOKIE)?.value;
  if (!presented) return null;
  return gateway.entryCodes.find((c) => safeEqual(presented, gatewayCodeToken(gateway.id, c.code))) ?? null;
}

/** Is a shop code required on this host at all? Gateways always require one. */
export async function storefrontGateEnabled(): Promise<boolean> {
  if (await currentGateway()) return true;
  return (await getEntryGate()).enabled;
}

/**
 * Where a NEW shop signing up on this request belongs: the host's gateway and
 * the team member who owns the code it entered. Main site: both null.
 */
export async function signupGatewayContext(): Promise<{
  gatewayId: string | null;
  handledByAdminId: string | null;
}> {
  const gateway = await currentGateway();
  if (!gateway) return { gatewayId: null, handledByAdminId: null };
  const code = await passedGatewayCode(gateway);
  return { gatewayId: gateway.id, handledByAdminId: code?.adminId ?? null };
}

export async function getEntryGate(): Promise<EntryGate> {
  try {
    const row = await prisma.storeSettings.findUnique({
      where: { key: SETTINGS_KEY },
      select: { entryGate: true },
    });
    return parseEntryGate(row?.entryGate);
  } catch (error) {
    // Fail OPEN: this gate only reduces queue noise; a DB hiccup must not
    // stop every new customer from requesting access.
    console.error("[entry-gate] read failed:", error);
    return ENTRY_GATE_OFF;
  }
}

export async function updateEntryGate(gate: EntryGate): Promise<void> {
  await prisma.storeSettings.upsert({
    where: { key: SETTINGS_KEY },
    create: { key: SETTINGS_KEY, entryGate: gate },
    update: { entryGate: gate },
  });
  // The middleware caches this config (see getEntryGateCached); drop the
  // cache so the instance that took the save applies it immediately. Other
  // instances catch up within the TTL.
  resetSwrCache(GATE_CACHE_KEY);
}

/** Has THIS device already entered the current code? */
export async function hasPassedEntryGate(gate?: EntryGate): Promise<boolean> {
  // A gateway host has its own codes; the main gate config does not apply.
  const gateway = await currentGateway();
  if (gateway) return (await passedGatewayCode(gateway)) !== null;
  const resolved = gate ?? (await getEntryGate());
  if (!resolved.enabled) return true;

  const cookieStore = await cookies();
  const presented = cookieStore.get(ENTRY_GATE_COOKIE)?.value;
  if (!presented) return false;

  const expected = gateToken(resolved.code);
  // Length check first: timingSafeEqual throws on unequal lengths.
  if (presented.length !== expected.length) return false;
  try {
    return timingSafeEqual(Buffer.from(presented), Buffer.from(expected));
  } catch {
    return false;
  }
}

/**
 * Verify an attempt and, on success, remember this device. Callers rate-limit
 * BEFORE calling this — the comparison itself is cheap and constant-time, but
 * unlimited guesses would still walk a short code.
 */
export async function passEntryGate(attempt: string): Promise<boolean> {
  const gateway = await currentGateway();
  if (gateway) {
    const code = matchEntryCode(gateway.entryCodes, attempt);
    if (!code) return false;
    (await cookies()).set(ENTRY_GATE_COOKIE, gatewayCodeToken(gateway.id, code.code), {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: GATE_COOKIE_MAX_AGE_S,
    });
    return true;
  }
  const gate = await getEntryGate();
  if (!gate.enabled) return true;
  if (!entryCodeMatches(gate, attempt)) return false;

  const cookieStore = await cookies();
  cookieStore.set(ENTRY_GATE_COOKIE, gateToken(gate.code), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: GATE_COOKIE_MAX_AGE_S,
  });
  return true;
}

/* ------------------------------------------------------------------ */
/* middleware-facing (site-wide wall)                                  */
/* ------------------------------------------------------------------ */

/**
 * Cached read for the MIDDLEWARE, which runs on every request. A per-request
 * DB read there would put the settings row on the hot path of every page
 * view; a short TTL keeps it to one read per instance per interval instead.
 *
 * The trade-off is honest and small: flipping the toggle in admin settings
 * takes up to TTL to reach every running instance. The admin UI says so.
 *
 * Fail OPEN, always: if the read throws, the site behaves as if the gate is
 * off. This feature only filters noise — a database hiccup must never lock
 * every visitor out of the shop (the owner's explicit kill-switch demand).
 */
const GATE_CACHE_TTL_MS = 30_000;

const GATE_CACHE_KEY = "entry-gate";

/** See PROXY_READ_BUDGET_MS in services/maintenance.ts — same reasoning. */
const GATE_READ_BUDGET_MS = 1_500;

interface CachedGate {
  gate: EntryGate;
  /** The exact cookie value a passed device carries (empty when off). */
  token: string;
}

export function getEntryGateCached(): Promise<CachedGate> {
  // Stale-while-revalidate + single-flight + a bounded cold wait. The proxy
  // runs this on every sessionless page view; it must never be able to hang.
  return swrCached<CachedGate>(
    GATE_CACHE_KEY,
    async () => {
      const gate = await getEntryGate(); // already fails open internally
      return { gate, token: gate.enabled ? gateToken(gate.code) : "" };
    },
    {
      ttlMs: GATE_CACHE_TTL_MS,
      coldBudgetMs: GATE_READ_BUDGET_MS,
      fallback: { gate: ENTRY_GATE_OFF, token: "" }, // fail OPEN
      label: "entry gate",
    },
  );
}

/**
 * The proxy's view of the wall on one host: whether it is up and every cookie
 * value that opens it. A gateway host is always walled with its own codes; the
 * main site uses the main gate. Never throws (falls back to the main gate).
 */
export async function getProxyGate(host: string): Promise<{ enabled: boolean; tokens: string[] }> {
  const gateway = await gatewayForHost(host);
  if (gateway) return { enabled: true, tokens: gatewayGateTokens(gateway) };
  const { gate, token } = await getEntryGateCached();
  return { enabled: gate.enabled, tokens: token ? [token] : [] };
}

/**
 * After a refused code: does it open ANOTHER active site (Raj, 29 Dec)?
 * Called only after the rate limiter, like passEntryGate. Fails to null.
 */
export async function otherSiteForRefusedCode(attempt: string): Promise<OtherSite | null> {
  try {
    const [here, gateways, mainGate] = await Promise.all([currentGateway(), listGatewaysCached(), getEntryGate()]);
    return otherSiteForCode(attempt, {
      currentGatewayId: here?.id ?? null,
      gateways,
      mainGate,
      mainUrl: PRIMARY_SITE_URL,
    });
  } catch (error) {
    console.error("[entry-gate] other-site lookup failed:", error);
    return null;
  }
}
