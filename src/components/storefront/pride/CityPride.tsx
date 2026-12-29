"use client";

/**
 * "Proud of <city>" — a city site's homepage section and the shop-code
 * page's compact strip (owner request, 29 Dec 2026). Content comes from
 * src/lib/gateway/city-pride.ts, picked by the site's cities; the main site
 * renders nothing. A client component only because next/image's `loader`
 * (two widths of our static photos) is a function, which a server component
 * cannot hand to <Image>; it has no state or effects.
 *
 * Owner direction (29 Dec 2026): real photos and a clean design — the AI
 * panorama and glow cards "looked AI generated". So: the real store photos
 * and address when the city has them, the places as plain text, solid
 * surfaces and thin borders. A picture slot without a real photo is left out.
 */

import Image, { type ImageLoader } from "next/image";
import { Navigation } from "lucide-react";

import { cn } from "@/lib/utils";
import { mapsLink, type CityPride, type PrideImage } from "@/lib/gateway/city-pride";

/** Files under public/ are not resized; the width only keeps srcset entries distinct. */
const staticLoader: ImageLoader = ({ src, width }) => `${src}?w=${width}`;

/** A real photo shipped at two widths: the phone file for small slots. */
function photoLoader(image: PrideImage): ImageLoader {
  return ({ width }) => `${image.small && width <= 828 ? image.small.src : image.src}?w=${width}`;
}

/** The city's wide photo, when the registry has a real one. Nothing otherwise. */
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
  if (!pride.hero) return null;
  return (
    <div className={cn("overflow-hidden rounded-2xl border border-foreground/10", className)}>
      <Image
        loader={staticLoader}
        src={pride.hero.src}
        width={pride.hero.width}
        height={pride.hero.height}
        alt={pride.hero.alt}
        sizes={sizes}
        priority={priority}
        className="h-auto w-full object-cover"
      />
    </div>
  );
}

export function CityPrideSection({ pride, className }: { pride: CityPride; className?: string }) {
  const { store } = pride;
  const photos = store?.storePhotos ?? [];
  const cover = photos[0] ?? null;
  const strip = photos.slice(1, 4);
  return (
    // Same rules as the shop-code page (owner review, 29 Dec 2026): no text
    // over photos, no side-scrolling rows, every column min-w-0, and the
    // person is not shown until the team sends a proper photo.
    <section aria-labelledby="home-pride" className={cn("min-w-0", className)}>
      <div className="min-w-0 rounded-2xl border border-foreground/10 bg-card p-4 sm:p-6 md:p-8">
        <h2 id="home-pride" className="font-heading text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
          Your store in {pride.title}
        </h2>

        <div className="mt-5 grid grid-cols-[minmax(0,1fr)] gap-5 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] md:items-center md:gap-8">
          {cover ? (
            <div className="relative aspect-video min-w-0 overflow-hidden rounded-2xl bg-muted">
              <Image loader={photoLoader(cover)} src={cover.src} alt={cover.alt} fill sizes="(min-width: 768px) 60vw, 100vw" className="object-cover" />
            </div>
          ) : null}
          {store ? (
            <div className="min-w-0">
              <p className="text-base font-semibold text-foreground">Visit our shop</p>
              <p className="mt-1 text-sm leading-snug break-words text-muted-foreground">{store.address}</p>
              <a
                href={mapsLink(store)}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-3 inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-foreground/15 px-3.5 text-sm font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <Navigation aria-hidden className="size-4" /> Get directions
              </a>
            </div>
          ) : null}
        </div>

        {strip.length > 0 ? (
          <ul aria-label={`Inside our ${pride.title} store`} className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
            {strip.map((p, i) => (
              <li
                key={p.src}
                className={cn(
                  "relative aspect-[4/3] min-w-0 overflow-hidden rounded-xl bg-muted",
                  i === 0 && strip.length > 1 && "col-span-2 sm:col-span-1",
                )}
              >
                <Image loader={photoLoader(p)} src={p.src} alt={p.alt} fill sizes={i === 0 ? "(min-width: 640px) 33vw, 100vw" : "(min-width: 640px) 33vw, 50vw"} className="object-cover" />
              </li>
            ))}
          </ul>
        ) : null}

        <PrideHero pride={pride} className="mt-5" />

        <ul aria-label={`What ${pride.title} is proud of`} className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
          {pride.places.map((place) => (
            <li key={place.id} className="min-w-0 border-t border-foreground/10 pt-3">
              <span className="block text-sm font-semibold text-foreground">{place.name}</span>
              <span className="mt-0.5 block text-[13px] leading-snug text-muted-foreground">{place.line}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** Compact version for the shop-code page of a city without a host page: places as text chips. */
export function CityPrideStrip({ pride, max = 4, className }: { pride: CityPride; max?: number; className?: string }) {
  const places = pride.places.slice(0, max);
  return (
    <div className={cn("space-y-3", className)}>
      <PrideHero pride={pride} priority sizes="(min-width: 768px) 560px, 100vw" />
      <ul aria-label={`What ${pride.title} is proud of`} className="flex flex-wrap gap-2">
        {places.map((place) => (
          <li key={place.id} title={place.line} className="rounded-full border border-foreground/10 bg-card px-3 py-1.5 text-xs text-foreground">
            {place.name}
          </li>
        ))}
      </ul>
    </div>
  );
}
