/**
 * The running build's version, for the "app has been updated" prompt
 * (owner request, 29 Dec 2026: after every deploy, open apps should offer a
 * Reload that fetches everything fresh).
 *
 * `NEXT_PUBLIC_APP_VERSION` is set in next.config.ts from the Vercel
 * deployment id (falls back to the commit SHA, then "dev") and inlined at
 * build time into BOTH the client bundle and the server, so:
 *   - an open tab knows the version it was built from, and
 *   - GET /api/version on the live deployment answers the newest one.
 * When the two differ, a new deploy is live.
 */

export const DEV_VERSION = "dev";

export const APP_VERSION: string = process.env.NEXT_PUBLIC_APP_VERSION || DEV_VERSION;

/** localStorage key: the version whose prompt the user dismissed. */
export const UPDATE_DISMISSED_KEY = "md-update-dismissed";

/** Cache names the service worker versions per deploy (the image cache is NOT one). */
export const IMAGE_CACHE_NAME = "memorydeals-img";

/**
 * Is `server` a different, real deploy from the one this tab runs?
 * Unknown/blank/dev values never count as an update (a failed or local
 * answer must not nag anyone).
 */
export function isNewVersion(current: string, server: unknown): server is string {
  if (typeof server !== "string") return false;
  const s = server.trim();
  if (!s || s === DEV_VERSION) return false;
  if (!current || current === DEV_VERSION) return false;
  return s !== current;
}

/** Should the prompt for `server` show, given what the user dismissed? */
export function shouldPrompt(current: string, server: unknown, dismissed: string | null): boolean {
  return isNewVersion(current, server) && dismissed !== server;
}

/** Versioned caches to drop on a fresh reload (everything ours except artwork). */
export function cachesToClear(keys: readonly string[]): string[] {
  return keys.filter((k) => k.startsWith("memorydeals-") && k !== IMAGE_CACHE_NAME);
}

/** The service worker URL for this build: a new deploy is a new script URL. */
export function serviceWorkerUrl(version: string = APP_VERSION): string {
  return version && version !== DEV_VERSION ? `/sw.js?v=${encodeURIComponent(version)}` : "/sw.js";
}
