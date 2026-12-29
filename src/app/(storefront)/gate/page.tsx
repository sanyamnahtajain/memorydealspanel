import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { APP_NAME } from "@/lib/constants";
import { getDeliveryReach } from "@/server/services/delivery-reach";
import { currentGateway, hasPassedEntryGate, storefrontGateEnabled } from "@/server/auth/entry-gate";
import { getSlabyBranding } from "@/server/services/store-settings";
import { slabyPlacementOn } from "@/lib/slaby/branding";
import { pickCityPride } from "@/lib/gateway/city-pride";
import { loadGateShowcase } from "@/server/storefront/gate-showcase";
import { GatePageClient } from "./GatePageClient";

/**
 * The shop-code wall — what the middleware shows a stranger at ANY storefront
 * URL while the gate is on (the rewrite keeps their URL; this page renders in
 * its place with `?next=` carrying the destination).
 *
 * This page double-checks the gate itself rather than trusting that it was
 * only ever reached via the rewrite: someone landing on /gate directly while
 * the gate is off (a stale link, the middleware's config cache still catching
 * up after the owner toggled it) is sent straight through instead of being
 * shown a lock the shop has removed. That is the owner's kill-switch working
 * end to end — turning the gate off removes it everywhere, including here.
 */
export const metadata: Metadata = {
  title: `Enter the shop code — ${APP_NAME}`,
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

/** Only ever bounce to our own pages — a foreign ?next= is discarded. */
function safeNext(raw: string | undefined): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) return "/";
  return raw;
}

export default async function GatePage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const { next } = await searchParams;
  const destination = safeNext(next);

  if (!(await storefrontGateEnabled()) || (await hasPassedEntryGate())) {
    redirect(destination);
  }

  // Slaby branding (owner request) — rides the existing "Sign-in page"
  // toggle: the gate screens are sign-in-adjacent, and one switch in the
  // branding settings governs all of them together.
  const slaby = slabyPlacementOn(await getSlabyBranding(), "login");

  // A site of its own (e.g. Faridabad) gets its own welcome on the wall: name,
  // welcome line and area cities, all from admin › Settings › Sites.
  const gateway = await currentGateway();
  const site = gateway ? { name: gateway.name, cities: gateway.localCities, welcome: gateway.welcome } : null;
  // The main site's wall shows where we deliver (counts only, cached).
  const reach = gateway ? null : await getDeliveryReach();
  // A city site with a host page shows real products (picture + name only,
  // never a price) and the brands we stock. Empty on any failure or delay.
  const showcase = site && pickCityPride(site.cities)?.host ? await loadGateShowcase() : null;

  return (
    <GatePageClient
      destination={destination}
      showSlaby={slaby}
      site={site}
      reach={reach}
      popular={showcase?.products ?? []}
      brands={showcase?.brands ?? []}
    />
  );
}
