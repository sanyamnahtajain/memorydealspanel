import type { MetadataRoute } from "next";

import { currentGateway } from "@/server/auth/entry-gate";
import { appIconUrl, storeIdentity } from "@/lib/app-identity";

/**
 * PWA Web App Manifest, per address: the main shop installs as "The Memory
 * Deals"; a site of its own (fbd.…) installs as "TMD Faridabad" with its own
 * id and a labelled icon, so both apps can sit on one phone (src/lib/app-identity.ts).
 * The admin panel has its own manifest (/admin.webmanifest).
 *
 * Colors are literal brand values — the manifest is outside the token system.
 */
export default async function manifest(): Promise<MetadataRoute.Manifest> {
  let site: { name: string; slug: string } | null = null;
  try {
    const g = await currentGateway();
    site = g ? { name: g.name, slug: g.slug } : null;
  } catch {
    site = null; // never fail the manifest: fall back to the main app
  }
  const app = storeIdentity(site);
  return {
    id: app.id,
    name: app.name,
    short_name: app.shortName,
    description:
      "The Memory Deals — a hub of mobile accessories. Wholesale prices on chargers, cables, power banks and more, for approved retailers.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    // Near-black boot canvas: the OS-generated splash, the pre-paint #md-boot
    // cover, and the animated SplashScreen all share it — one seamless launch.
    background_color: "#0A0A0B",
    theme_color: "#0A0A0B",
    categories: ["business", "shopping"],
    icons: [
      { src: appIconUrl(192, app.label), sizes: "192x192", type: "image/png", purpose: "any" },
      { src: appIconUrl(512, app.label), sizes: "512x512", type: "image/png", purpose: "any" },
      { src: appIconUrl(512, app.label), sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
