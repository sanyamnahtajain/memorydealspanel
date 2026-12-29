import type { NextConfig } from "next";

/**
 * Allowed remote hosts for `next/image`. Product/brand/category images live on
 * Cloudflare R2 and are served from `R2_PUBLIC_URL` (an `*.r2.dev` bucket URL
 * in dev/launch, or a custom domain later). We allow:
 *   - any `*.r2.dev` public bucket (covers the current pub-<hash>.r2.dev), and
 *   - whatever host `R2_PUBLIC_URL` resolves to (covers a custom image domain).
 * Local-disk dev uploads are same-origin (`/uploads/...`) and need no entry.
 */
const remotePatterns: NonNullable<
  NonNullable<NextConfig["images"]>["remotePatterns"]
> = [{ protocol: "https", hostname: "**.r2.dev" }];

if (process.env.R2_PUBLIC_URL) {
  try {
    const url = new URL(process.env.R2_PUBLIC_URL);
    remotePatterns.push({
      protocol: url.protocol === "http:" ? "http" : "https",
      hostname: url.hostname,
    });
  } catch {
    // Malformed R2_PUBLIC_URL — fall back to the wildcard above.
  }
}

/**
 * The deploy's version, inlined into client AND server at build time. An open
 * app compares its own value with GET /api/version and offers "Reload" when a
 * newer deploy is live (src/components/pwa/UpdatePrompt.tsx). The deployment
 * id changes on every deploy (also a redeploy of the same commit).
 */
const APP_VERSION =
  process.env.VERCEL_DEPLOYMENT_ID ||
  process.env.VERCEL_GIT_COMMIT_SHA ||
  process.env.NEXT_PUBLIC_APP_VERSION ||
  "dev";

const nextConfig: NextConfig = {
  env: {
    NEXT_PUBLIC_APP_VERSION: APP_VERSION,
  },
  images: {
    remotePatterns,
    // Every next/image goes through OUR resizer (src/lib/image-loader.ts →
    // /api/img): sized per breakpoint, WebP, cached immutably at the CDN.
    // This replaced `unoptimized: true`, which had been switched on to escape
    // Vercel's image-optimisation quota and meant a 15 MB upload reached
    // every phone as 15 MB. The loader is not metered; the route runs once
    // per (image, width) and the CDN serves it from then on.
    loader: "custom",
    loaderFile: "./src/lib/image-loader.ts",
    // Widths the route produces — keep in sync with IMAGE_WIDTHS.
    deviceSizes: [384, 640, 750, 828, 1080, 1200, 1920],
    imageSizes: [16, 32, 48, 64, 96, 128, 256],
  },
};

export default nextConfig;
