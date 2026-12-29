/**
 * Canonical origin resolution for SEO surfaces (sitemap, robots, metadata).
 *
 * Order of precedence:
 *   1. `NEXT_PUBLIC_SITE_URL`  — explicit production origin (recommended).
 *   2. On a Vercel PRODUCTION deploy: the main shop, `PRIMARY_SITE_URL`.
 *      Never `VERCEL_PROJECT_PRODUCTION_URL`: Vercel picks one of the
 *      project's domains for it, and once a site of its own (fbd.…) was added
 *      it picked that one — the main site's Google sign-in, canonical links
 *      and "go to your site" button all pointed at Faridabad (29 Dec bug).
 *   3. `VERCEL_URL` — preview deploys.
 *   4. `http://localhost:3000` — local dev fallback.
 *
 * The returned value is a bare origin with NO trailing slash, so callers can
 * safely template `${base}/path`.
 */
/** The main shop's address. Sites of their own (Faridabad) live on their own hosts. */
export const PRIMARY_SITE_URL = "https://www.thememorydeals.com";

export function siteBaseUrl(): string {
  const explicit = process.env.NEXT_PUBLIC_SITE_URL;
  if (explicit && explicit.trim().length > 0) {
    return stripTrailingSlash(explicit.trim());
  }

  if (process.env.VERCEL_ENV === "production") {
    return PRIMARY_SITE_URL;
  }

  const vercel = process.env.VERCEL_URL;
  if (vercel && vercel.trim().length > 0) {
    return `https://${stripTrailingSlash(vercel.trim())}`;
  }

  return "http://localhost:3000";
}

function stripTrailingSlash(value: string): string {
  return value.replace(/\/+$/, "");
}
