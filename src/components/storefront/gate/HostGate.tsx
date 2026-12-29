"use client";

/**
 * The shop-code page of a city site with its own shop (Faridabad).
 *
 * Owner direction (29 Dec 2026): REAL photos only ("looks AI generated" was
 * turned down), and a clean, professional, phone-first page ("not
 * responsive, sections stuck, out of screen" on the first real-photo
 * version). Plain surfaces, one accent colour, 1px borders, an 8px spacing
 * grid, no glows, no side-scrolling rows, no text over photos.
 *
 * PRICES: this page is shown to people who have not entered a code. The
 * products are names and pictures only — no price, no link into the
 * catalogue (the wall must not become a way round itself).
 */

import * as React from "react";
import Image, { type ImageLoader } from "next/image";
import { Navigation } from "lucide-react";

import { cn } from "@/lib/utils";
import { mapsLink, type CityPride, type PrideImage, type PrideStore } from "@/lib/gateway/city-pride";

/** A price-free product tile for the wall: picture and name only. */
export type GateProduct = {
  id: string;
  name: string;
  brand: string | null;
  image: { url: string } | null;
};

/** A brand we stock: name, and its logo when the brand has one. */
export type GateBrand = { id: string; name: string; logo: string | null };

/** A real photo shipped at two widths: the phone file for small slots. */
function photoLoader(image: PrideImage): ImageLoader {
  return ({ width }) => `${image.small && width <= 828 ? image.small.src : image.src}?w=${width}`;
}

/** Section heading: one size everywhere (18px phone, 24px desktop). */
function SectionTitle({ id, children, sub }: { id: string; children: React.ReactNode; sub?: string }) {
  return (
    <div className="max-w-prose">
      <h2 id={id} className="font-heading text-lg font-semibold tracking-tight text-foreground md:text-2xl">
        {children}
      </h2>
      {sub ? <p className="mt-1 text-sm text-muted-foreground md:text-base">{sub}</p> : null}
    </div>
  );
}

/**
 * The team, cut out on a transparent background, on a flat tinted panel
 * (Raghav, 29 Dec 2026: "put the team photo"). Only rendered when the edited
 * file is in the registry.
 */
function TeamPhoto({ photo, caption }: { photo: PrideImage; caption: string }) {
  return (
    <figure className="min-w-0">
      <div className="overflow-hidden rounded-2xl bg-primary/[0.06] px-4 pt-6">
        <Image
          loader={photoLoader(photo)}
          src={photo.src}
          alt={photo.alt}
          width={photo.width}
          height={photo.height}
          priority
          sizes="(min-width: 1120px) 620px, (min-width: 768px) 55vw, 100vw"
          className="mx-auto block h-auto max-h-80 w-auto max-w-full object-contain object-bottom md:max-h-[26rem]"
        />
      </div>
      <figcaption className="mt-2 text-sm text-muted-foreground">{caption}</figcaption>
    </figure>
  );
}

/** The shop's main photo: no text on it. */
function ShopPhoto({ photo, priority = false }: { photo: PrideImage; priority?: boolean }) {
  return (
    <div className="relative aspect-[3/2] min-w-0 overflow-hidden rounded-2xl bg-muted md:aspect-[16/10]">
      <Image
        loader={photoLoader(photo)}
        src={photo.src}
        alt={photo.alt}
        fill
        priority={priority}
        sizes="(min-width: 1120px) 620px, (min-width: 768px) 55vw, 100vw"
        className="object-cover"
      />
    </div>
  );
}

/** "Namaste Faridabad.", the real shop (photo, address, directions) and its other photos — one section. */
function OurShop({
  siteName,
  welcome,
  store,
  lead,
  more,
  team,
}: {
  siteName: string;
  welcome: string | null;
  store: PrideStore;
  lead: PrideImage | null;
  more: PrideImage[];
  team: (PrideImage & { caption?: string }) | null;
}) {
  return (
    <section aria-labelledby="gate-welcome" className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-5 md:gap-6">
      <div className="max-w-prose">
        <h2 id="gate-welcome" className="font-heading text-3xl font-bold leading-[1.1] tracking-tight text-foreground md:text-5xl">
          Namaste {siteName}.
        </h2>
        <p className="mt-3 text-base leading-relaxed text-muted-foreground md:text-lg">
          {welcome ?? `Your own wholesale store for mobile accessories, with rates set for shops in ${siteName}.`}
        </p>
      </div>

      {team ? (
        <TeamPhoto photo={team} caption={team.caption ?? `Team The Memory Deals, ${siteName}`} />
      ) : lead ? (
        <ShopPhoto photo={lead} priority />
      ) : null}

      <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-end sm:justify-between sm:gap-6">
        <div className="min-w-0">
          <p className="text-base font-semibold text-foreground">Visit the shop</p>
          <p className="mt-0.5 text-sm leading-snug break-words text-muted-foreground md:text-base">{store.address}</p>
        </div>
        <a
          href={mapsLink(store)}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 self-start rounded-xl border border-foreground/15 px-4 text-sm font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50 sm:self-auto"
        >
          <Navigation aria-hidden className="size-4" /> Get directions
        </a>
      </div>

      {more.length > 0 ? (
        <ul aria-label={`More photos of our ${siteName} shop`} className="grid grid-cols-3 gap-2 md:gap-3">
          {more.map((p) => (
            <li key={p.src} className="relative aspect-square min-w-0 overflow-hidden rounded-xl bg-muted md:aspect-[4/3]">
              <Image loader={photoLoader(p)} src={p.src} alt={p.alt} fill sizes="(min-width: 768px) 200px, 33vw" className="object-cover" />
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

/** Fewer real photos than this and the grid looks unfinished, so it is left out. */
export const GATE_MIN_PRODUCTS = 4;

/** Real catalogue pictures and names, no prices, no links. 4 on phones, 6 on tablets, 8 on desktop. */
function PopularProducts({ products, siteName }: { products: GateProduct[]; siteName: string }) {
  if (products.length < GATE_MIN_PRODUCTS) return null;
  return (
    <section aria-labelledby="gate-popular" className="min-w-0">
      <SectionTitle id="gate-popular" sub="Enter your code to see rates and order.">
        What shops in {siteName} are buying
      </SectionTitle>
      <ul className="mt-5 grid grid-cols-2 gap-x-3 gap-y-5 md:grid-cols-3 md:gap-x-4 lg:grid-cols-4">
        {products.slice(0, 8).map((p, i) => (
          <li key={p.id} className={cn("min-w-0", i >= 4 && "hidden md:block", i >= 6 && "md:hidden lg:block")}>
            <div className="relative aspect-square overflow-hidden rounded-xl border border-foreground/10 bg-white">
              {p.image ? (
                <Image src={p.image.url} alt={p.name} fill sizes="(min-width: 1024px) 260px, (min-width: 768px) 30vw, 45vw" className="object-contain p-3" />
              ) : null}
            </div>
            <p className="mt-2 line-clamp-2 text-sm leading-snug font-medium text-foreground">{p.name}</p>
            {p.brand ? <p className="mt-0.5 truncate text-xs text-muted-foreground">{p.brand}</p> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Brands we stock: logo tiles (3 per row on phones), at most 9. */
function BrandsWeStock({ brands }: { brands: GateBrand[] }) {
  if (brands.length === 0) return null;
  return (
    <section aria-labelledby="gate-brands" className="min-w-0">
      <SectionTitle id="gate-brands">Brands on our shelves</SectionTitle>
      <ul className="mt-5 grid grid-cols-3 gap-2 sm:grid-cols-5 md:gap-3 lg:grid-cols-9">
        {brands.slice(0, 9).map((b) => (
          <li
            key={b.id}
            className="flex h-14 min-w-0 items-center justify-center rounded-xl border border-foreground/10 bg-white px-2 text-center text-sm font-medium text-neutral-900"
          >
            {b.logo ? (
              <span className="relative block h-7 w-full">
                <Image src={b.logo} alt={b.name} fill sizes="120px" className="object-contain" />
              </span>
            ) : (
              <span className="truncate">{b.name}</span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

export interface HostGateProps {
  siteName: string;
  welcome: string | null;
  /** The city's registry entry; this page is for a city with its own shop. */
  pride: CityPride & { store: PrideStore };
  /** The brand mark + site name row. */
  brand: React.ReactNode;
  /** The shop-code form (ShopCodeGate). */
  codeForm: React.ReactNode;
  /** Sign-in / contact links and the Slaby badge, inside the card. */
  footer: React.ReactNode;
  /** Real catalogue products (picture + name only). */
  popular?: GateProduct[];
  /** Brands we stock. */
  brands?: GateBrand[];
}

/**
 * Layout (owner review, 29 Dec 2026: "not responsive", "sections stuck",
 * "fresher graphics"). Real photography, type and a disciplined grid do the
 * work; no icon tiles, glows, gradients or chips. Every grid has an explicit
 * minmax(0,1fr) column and every child min-w-0, there are no side-scrolling
 * rows and no scroll snapping, so nothing can push the page wider than the
 * screen and a swipe anywhere scrolls the page.
 * - Phone: header → the code card (input above the fold on 360 × 640) →
 *   our shop (headline, photo, address, more photos) → products → brands.
 * - Desktop (max 1120px): our shop on the left, the code card on the right.
 */
export function HostGate({ siteName, welcome, pride, brand, codeForm, footer, popular = [], brands = [] }: HostGateProps) {
  const store = pride.store;
  const photos = store.storePhotos ?? [];
  const team = store.teamPhoto ?? null;
  // With the team photo on top, the shop's own photos all go in the row below it.
  const lead = team ? null : (photos[0] ?? null);
  const more = (team ? photos : photos.slice(1)).slice(0, 3);
  return (
    <main className="min-h-dvh bg-background">
      <div className="mx-auto w-full max-w-[70rem] px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(3rem,env(safe-area-inset-bottom))] md:px-8 md:pt-8">
        <header className="text-foreground">{brand}</header>

        <div className="mt-5 grid grid-cols-[minmax(0,1fr)] gap-10 md:mt-12 md:grid-cols-[minmax(0,1fr)_minmax(0,23rem)] md:items-start md:gap-12 lg:gap-20">
          {/* The code card: the page's one job. First on phones, right column on desktop. */}
          <section aria-labelledby="gate-code-title" className="min-w-0 md:order-2">
            <div className="rounded-2xl border border-foreground/10 bg-card p-5 sm:p-6">
              <h1 id="gate-code-title" className="font-heading text-xl font-semibold leading-tight tracking-tight text-foreground">
                Enter your shop code
              </h1>
              <p className="mt-1 text-sm leading-snug text-muted-foreground">Ask the team for it on WhatsApp or at the shop.</p>
              {codeForm}
              <div className="mt-5 flex flex-col items-center gap-3 border-t border-foreground/10 pt-4">{footer}</div>
            </div>
          </section>

          <div className="min-w-0 md:order-1">
            <OurShop siteName={siteName} welcome={welcome} store={store} lead={lead} more={more} team={team} />
          </div>
        </div>

        <div className="mt-14 grid grid-cols-[minmax(0,1fr)] gap-14 md:mt-20 md:gap-20">
          <PopularProducts products={popular} siteName={siteName} />
          <BrandsWeStock brands={brands} />
        </div>
      </div>
    </main>
  );
}
