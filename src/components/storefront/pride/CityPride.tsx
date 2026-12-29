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
 * panorama and glow cards "looked AI generated". So: the host's real photo
 * and the real store address when the city has them, the places as plain
 * text, solid surfaces and thin borders. A picture slot without a real photo
 * is simply left out.
 */

import Image, { type ImageLoader } from "next/image";
import { MapPin, Navigation } from "lucide-react";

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
  const { host, store } = pride;
  const photos = store?.storePhotos ?? [];
  const cover = photos[0] ?? null;
  const strip = photos.slice(1, 4);
  return (
    <section aria-labelledby="home-pride" className={cn("md-reveal", className)}>
      <div className="overflow-hidden rounded-2xl border border-foreground/10 bg-card">
        {cover ? (
          // The real store, with the heading over a soft fade at the bottom only.
          <div className="relative aspect-[16/10] sm:aspect-[16/7]">
            <Image loader={photoLoader(cover)} src={cover.src} alt={cover.alt} fill sizes="(min-width: 1152px) 1088px, 100vw" className="object-cover" />
            <div aria-hidden className="absolute inset-x-0 bottom-0 h-2/3 bg-gradient-to-t from-black/75 via-black/35 to-transparent" />
            <div className="absolute inset-x-0 bottom-0 p-4 text-white [text-shadow:0_1px_8px_rgb(0_0_0/0.45)] sm:p-6">
              <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-white/90">
                <MapPin aria-hidden className="size-3.5" /> Your local store
              </p>
              <h2 id="home-pride" className="mt-1 font-heading text-2xl font-semibold tracking-tight sm:text-3xl">
                Proud of {pride.title}
              </h2>
            </div>
          </div>
        ) : null}

        <div className="p-4 sm:p-5 md:p-7">
          {cover ? null : (
            <>
              <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-primary">
                <MapPin aria-hidden className="size-3.5" /> Your local store
              </p>
              <h2 id="home-pride" className="mt-1.5 font-heading text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
                Proud of {pride.title}
              </h2>
            </>
          )}

          {host || store ? (
            <div className={cn("flex flex-col gap-4 md:flex-row md:items-center md:gap-8", cover ? "" : "mt-4 md:mt-5")}>
              {host ? (
                <figure className="flex items-center gap-3.5">
                  <span className="relative size-16 shrink-0 overflow-hidden rounded-2xl border border-foreground/10 bg-muted md:size-20">
                    <Image
                      loader={staticLoader}
                      src={host.photo.src}
                      alt={host.photo.alt}
                      fill
                      sizes="80px"
                      className="object-cover object-[50%_25%]"
                    />
                  </span>
                  <figcaption className="min-w-0">
                    <span className="block text-sm font-semibold text-foreground">{host.name}</span>
                    <span className="block text-xs text-muted-foreground">{host.role}</span>
                  </figcaption>
                </figure>
              ) : null}
              {store ? (
                <div className="min-w-0 md:border-l md:border-foreground/10 md:pl-8">
                  <p className="text-sm leading-snug text-foreground">{store.address}</p>
                  <a
                    href={mapsLink(store)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-2 inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-foreground/12 px-3 text-sm font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                  >
                    <Navigation aria-hidden className="size-3.5" /> Get directions
                  </a>
                </div>
              ) : null}
            </div>
          ) : null}

          {strip.length > 0 ? (
            <ul aria-label={`Inside our ${pride.title} store`} className="-mx-4 mt-5 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:grid sm:grid-cols-3 sm:overflow-visible sm:px-0 [&::-webkit-scrollbar]:hidden">
              {strip.map((p) => (
                <li key={p.src} className="relative aspect-[16/10] w-[72%] shrink-0 snap-start overflow-hidden rounded-xl border border-foreground/10 bg-muted sm:w-auto">
                  <Image loader={photoLoader(p)} src={p.src} alt={p.alt} fill sizes="(min-width: 640px) 30vw, 72vw" className="object-cover" />
                </li>
              ))}
            </ul>
          ) : null}

          <PrideHero pride={pride} className="mt-5" />

          <ul aria-label={`What ${pride.title} is proud of`} className="mt-5 grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
            {pride.places.map((place) => (
              <li key={place.id} className="border-t border-foreground/10 pt-3">
                <span className="block text-sm font-semibold text-foreground">{place.name}</span>
                <span className="mt-0.5 block text-[13px] leading-snug text-muted-foreground">{place.line}</span>
              </li>
            ))}
          </ul>
        </div>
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
