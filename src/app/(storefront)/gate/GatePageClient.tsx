"use client";

import Image from "next/image";

import { APP_NAME } from "@/lib/constants";
import { ShopCodeGate } from "@/components/storefront/ShopCodeGate";
import { SlabyBadge } from "@/components/slaby/SlabyMark";
import { GateHeroHeader, type GateSite } from "@/components/storefront/gate/GateHero";
import { HostGate, type GateBrand, type GateProduct } from "@/components/storefront/gate/HostGate";
import { pickCityPride } from "@/lib/gateway/city-pride";
import type { DeliveryReach } from "@/server/services/delivery-reach";

function GateLinks() {
  return (
    <>
      <p className="max-w-xs text-center text-xs text-muted-foreground">
        Already a customer?{" "}
        <a
          href="/gate/signin"
          className="font-medium text-primary underline-offset-4 hover:underline"
        >
          Sign in
        </a>{" "}
        — you do not need the code.
      </p>
      <p className="max-w-xs text-center text-xs text-muted-foreground">
        Want to ask us something?{" "}
        <a
          href="/contact"
          className="font-medium text-primary underline-offset-4 hover:underline"
        >
          Contact us
        </a>
      </p>
    </>
  );
}

/**
 * Client half of the wall: brand mark + the shared code card, centred on a
 * bare page. Deliberately NOT the StorefrontShell — the wall must not leak
 * navigation, search or catalogue structure to someone who has not passed it.
 *
 * On success we hard-navigate (location.assign, not router.push) to the
 * destination: the middleware decides per REQUEST, and only a full document
 * request presents the fresh cookie to it. A soft navigation would re-render
 * through the same rewritten route and show the wall again.
 */
export function GatePageClient({
  destination,
  showSlaby = false,
  site = null,
  reach = null,
  popular = [],
  brands = [],
}: {
  destination: string;
  showSlaby?: boolean;
  /** This host's own site (e.g. Faridabad), or null on the main site. */
  site?: GateSite | null;
  /** Main site only: where we deliver (counts), for the hero. */
  reach?: DeliveryReach | null;
  /** City host page: real products (picture + name only) and brands. */
  popular?: GateProduct[];
  brands?: GateBrand[];
}) {
  // A city site with a host (Faridabad: Raghav) gets its own page.
  const pride = site ? pickCityPride(site.cities) : null;
  if (site && pride?.host) {
    return (
      <HostGate
        siteName={site.name}
        welcome={site.welcome}
        pride={{ ...pride, host: pride.host }}
        brand={
          <div className="flex items-center gap-2.5">
            <Image src="/brand/logo.png" alt="" width={36} height={36} className="rounded-lg border border-foreground/10 bg-white" priority />
            {/* Colour comes from HostGate (white over the shop photo). */}
            <span className="font-heading text-[15px] font-semibold tracking-tight">{APP_NAME}</span>
            <span className="rounded-md border border-primary/15 bg-white px-2 py-0.5 text-[11px] font-semibold tracking-wide text-primary">
              {site.name}
            </span>
          </div>
        }
        popular={popular}
        brands={brands}
        codeForm={
          <ShopCodeGate
            onPassed={() => window.location.assign(destination)}
            showHeading={false}
            showIllustration={false}
            className="px-0 pt-1 pb-0 [&_form]:mt-3 [&_form]:max-w-none [&_input]:h-12 [&_input]:rounded-xl [&_input]:text-lg"
          />
        }
        footer={
          <>
            {showSlaby ? <SlabyBadge placement="login" prefix="Secured by" /> : null}
            <GateLinks />
          </>
        }
      />
    );
  }

  // Phone: picture + welcome, then the code card. Tablet/desktop: welcome on
  // the left, the card on the right, centred in the viewport. (The three
  // info tiles under the welcome were removed — owner request, 29 Dec 2026.)
  return (
    <main className="relative isolate min-h-dvh overflow-hidden bg-background">
      {/* Soft brand-gradient backdrop (decorative). */}
      <div aria-hidden className="md-aurora pointer-events-none absolute inset-0 -z-10 opacity-80" />
      <div className="mx-auto grid min-h-dvh w-full max-w-5xl content-center gap-6 px-4 py-8 pb-[max(2rem,env(safe-area-inset-bottom))] md:grid-cols-[minmax(0,1fr)_minmax(0,24rem)] md:gap-x-10 md:px-8 md:py-12 lg:gap-x-16">
        <section className="md:col-start-1 md:row-start-1 md:self-center">
          <GateHeroHeader site={site} reach={reach} />
        </section>

        <section className="flex flex-col items-center gap-5 md:col-start-2 md:row-start-1 md:self-center">
          <div className="flex flex-col items-center gap-2">
            <Image
              src="/brand/logo.png"
              alt=""
              width={56}
              height={56}
              className="rounded-xl"
              priority
            />
            <h1 className="font-heading text-lg font-semibold tracking-tight text-foreground">
              {APP_NAME}
            </h1>
          </div>

          <div className="md-grad-border w-full max-w-sm rounded-2xl bg-card p-5 text-card-foreground shadow-sm ring-1 ring-foreground/5 sm:p-6">
            <ShopCodeGate onPassed={() => window.location.assign(destination)} />
          </div>

          {showSlaby ? (
            <SlabyBadge placement="login" prefix="Secured by" />
          ) : null}

          <GateLinks />
        </section>
      </div>
    </main>
  );
}
