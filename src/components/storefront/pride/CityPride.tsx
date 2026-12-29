/**
 * "Proud of <city>" — a city site's homepage section and the shop-code page's
 * compact strip (owner request, 29 Dec 2026). Content comes from
 * src/lib/gateway/city-pride.ts, picked by the site's cities; the main site
 * renders nothing. No hooks, so it renders on the server and the client.
 */

import { MapPin, Sparkles } from "lucide-react";

import { cn } from "@/lib/utils";
import type { CityPride } from "@/lib/gateway/city-pride";
import { PrideIconArt, PridePanorama } from "@/components/storefront/pride/PrideArt";

function sceneLabel(pride: CityPride): string {
  return `Illustration of ${pride.title}: ${pride.places.map((p) => p.name).join(", ")}.`;
}

export function CityPrideSection({
  pride,
  host,
  className,
}: {
  pride: CityPride;
  /**
   * Reserved slot for a future "host" mascot illustration (owner idea, not
   * approved yet). Renders beside the heading when given; nothing today.
   */
  host?: React.ReactNode;
  className?: string;
}) {
  return (
    <section aria-labelledby="home-pride" className={cn("md-reveal", className)}>
      <div className="md-grad-border relative isolate overflow-hidden rounded-3xl p-4 sm:p-5 md:p-7">
        {/* Own layer: .md-grad-border paints the card's background itself. */}
        <div aria-hidden className="md-aurora pointer-events-none absolute inset-0 -z-10" />
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.16em] text-primary">
              <MapPin aria-hidden className="size-3.5" /> Proudly local
            </p>
            <h2 id="home-pride" className="mt-1.5 font-heading text-2xl font-semibold tracking-tight text-foreground sm:text-3xl md:text-4xl">
              Proud of <span className="md-grad-text">{pride.title}</span>
            </h2>
            <p className="mt-2 max-w-xl text-sm text-muted-foreground md:text-base">
              Your city&apos;s own wholesale store. Here&apos;s to the places that make it home.
            </p>
          </div>
          {host ? <div data-slot="pride-host" className="hidden shrink-0 sm:block">{host}</div> : null}
        </div>

        <div className="md-sheen mt-4 rounded-2xl md:mt-6">
          <PridePanorama idPrefix="home-pride" label={sceneLabel(pride)} className="block h-auto w-full" />
        </div>

        <ul
          aria-label={`What ${pride.title} is proud of`}
          className="-mx-4 mt-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 md:mt-6 lg:grid-cols-3 [&::-webkit-scrollbar]:hidden"
        >
          {pride.places.map((place) => (
            <li
              key={place.id}
              className="md-grad-border group w-[76%] shrink-0 snap-start rounded-2xl p-3 transition-transform duration-200 hover:-translate-y-0.5 sm:w-auto md:p-4"
            >
              <div className="flex items-start gap-3">
                <span className="md-aurora grid size-14 shrink-0 place-items-center rounded-2xl ring-1 ring-foreground/5 md:size-16">
                  <PrideIconArt icon={place.icon} className="size-11 transition-transform duration-300 group-hover:scale-110 md:size-12" />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-foreground md:text-base">{place.name}</span>
                  <span className="mt-0.5 block text-xs leading-snug text-muted-foreground md:text-sm">{place.line}</span>
                </span>
              </div>
            </li>
          ))}
        </ul>

        <p className="mt-4 flex items-center gap-1.5 text-xs text-muted-foreground">
          <Sparkles aria-hidden className="size-3.5 text-primary" />
          Serving shops across {pride.title} with local rates.
        </p>
      </div>
    </section>
  );
}

/** Compact version for the shop-code page: the scene plus place chips. */
export function CityPrideStrip({ pride, max = 4, className }: { pride: CityPride; max?: number; className?: string }) {
  const places = pride.places.slice(0, max);
  return (
    <div className={cn("space-y-3", className)}>
      <div className="md-sheen overflow-hidden rounded-2xl">
        <PridePanorama idPrefix="gate-pride" label={sceneLabel(pride)} className="block h-auto w-full" />
      </div>
      <ul aria-label={`What ${pride.title} is proud of`} className="hidden grid-cols-2 gap-2 sm:grid">
        {places.map((place) => (
          <li key={place.id} className="md-grad-border flex items-center gap-2 rounded-xl p-2">
            <span className="md-aurora grid size-9 shrink-0 place-items-center rounded-lg">
              <PrideIconArt icon={place.icon} className="size-7" />
            </span>
            <span className="min-w-0 text-xs font-medium leading-tight text-foreground">{place.name}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
