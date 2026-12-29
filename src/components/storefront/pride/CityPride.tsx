/**
 * "Proud of <city>" — a city site's homepage section and the shop-code page's
 * compact strip (owner request, 29 Dec 2026). Content and pictures come from
 * src/lib/gateway/city-pride.ts, picked by the site's cities; the main site
 * renders nothing. No hooks, so it renders on the server and the client.
 *
 * Every art slot is a real picture from the registry (next/image, so it goes
 * through our resizer). A slot without a picture shows a gradient card with
 * an icon — never a broken image.
 */

import Image from "next/image";
import {
  Factory,
  Landmark,
  MapPin,
  Mountain,
  Palette,
  Sparkles,
  Store,
  TrainFront,
  Trees,
  Waves,
  type LucideIcon,
} from "lucide-react";

import { cn } from "@/lib/utils";
import type { CityPride, PrideIcon, PridePlace } from "@/lib/gateway/city-pride";

const ICON: Record<PrideIcon, LucideIcon> = {
  crafts: Palette,
  lake: Waves,
  palace: Landmark,
  hills: Mountain,
  metro: TrainFront,
  park: Trees,
  industry: Factory,
  market: Store,
};

/** The city's wide banner: its picture, or a gradient card naming the city. */
export function PrideHero({
  pride,
  priority = false,
  sizes = "(min-width: 1152px) 1088px, (min-width: 768px) 92vw, 100vw",
  className,
}: {
  pride: CityPride;
  priority?: boolean;
  sizes?: string;
  className?: string;
}) {
  if (pride.hero) {
    return (
      <div className={cn("md-grad-border overflow-hidden rounded-2xl p-1", className)}>
        <Image
          src={pride.hero.src}
          width={pride.hero.width}
          height={pride.hero.height}
          alt={pride.hero.alt}
          sizes={sizes}
          priority={priority}
          className="h-auto w-full rounded-[0.8rem] object-cover"
        />
      </div>
    );
  }
  return (
    <div
      className={cn(
        "md-grad-border md-sheen relative isolate flex aspect-[16/7] md:aspect-[16/5] flex-col items-center justify-center gap-3 overflow-hidden rounded-2xl p-4 text-center",
        className,
      )}
    >
      <div aria-hidden className="md-aurora pointer-events-none absolute inset-0 -z-10" />
      <span className="grid size-14 place-items-center rounded-2xl bg-primary/12 text-primary ring-1 ring-primary/20 sm:size-16">
        <MapPin aria-hidden className="size-7 sm:size-8" />
      </span>
      <p className="font-heading text-lg font-semibold tracking-tight text-foreground sm:text-2xl">
        <span className="md-grad-text">{pride.title}</span>
      </p>
      <ul aria-hidden className="flex flex-wrap justify-center gap-2">
        {pride.places.map((p) => {
          const Icon = ICON[p.icon];
          return (
            <li key={p.id} className="grid size-9 place-items-center rounded-xl bg-card/80 text-primary ring-1 ring-foreground/5 sm:size-10">
              <Icon className="size-4.5 sm:size-5" />
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** A place's picture, or a gradient tile with its icon. */
function PlaceVisual({ place, className, sizes }: { place: PridePlace; className?: string; sizes: string }) {
  if (place.image) {
    return (
      <span className={cn("relative block shrink-0 overflow-hidden rounded-2xl ring-1 ring-foreground/5", className)}>
        <Image src={place.image.src} alt={place.image.alt} fill sizes={sizes} className="object-cover" />
      </span>
    );
  }
  const Icon = ICON[place.icon];
  return (
    <span className={cn("md-aurora grid shrink-0 place-items-center rounded-2xl text-primary ring-1 ring-foreground/5", className)}>
      <Icon aria-hidden className="size-1/2" />
    </span>
  );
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

        {/* Below the fold on the homepage, so no priority here. */}
        <PrideHero pride={pride} className="mt-4 md:mt-6" />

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
                <PlaceVisual place={place} sizes="64px" className="size-14 md:size-16" />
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

/** Compact version for the shop-code page: the banner plus place chips (chips from sm up). */
export function CityPrideStrip({ pride, max = 4, className }: { pride: CityPride; max?: number; className?: string }) {
  const places = pride.places.slice(0, max);
  return (
    <div className={cn("space-y-3", className)}>
      {/* Top of the page: the banner is the first picture a visitor sees. */}
      <PrideHero pride={pride} priority sizes="(min-width: 768px) 560px, 100vw" />
      <ul aria-label={`What ${pride.title} is proud of`} className="hidden grid-cols-2 gap-2 sm:grid">
        {places.map((place) => (
          <li key={place.id} className="md-grad-border flex items-center gap-2 rounded-xl p-2">
            <PlaceVisual place={place} sizes="36px" className="size-9 rounded-lg" />
            <span className="min-w-0 text-xs font-medium leading-tight text-foreground">{place.name}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
