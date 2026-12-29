import { NextResponse } from "next/server";

import { APP_VERSION } from "@/lib/app-version";

/**
 * GET /api/version → { version } of the deployment answering.
 *
 * Public on every host (storefront, Faridabad, admin): it carries no data
 * beyond a build id. Never cached anywhere (browser, CDN, service worker —
 * sw.js leaves /api alone), so an open app polling it sees a new deploy the
 * moment it is live.
 */
export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json(
    { version: APP_VERSION },
    {
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
        "CDN-Cache-Control": "no-store",
        "Vercel-CDN-Cache-Control": "no-store",
      },
    },
  );
}
