"use client";

/**
 * The shop-code page of a city site that has a host (Faridabad: Raghav).
 *
 * Owner direction (29 Dec 2026): the first version "looks AI generated
 * completely" — so REAL photos and a clean, editorial layout: Raghav's real
 * photo, the real store address, real products and brands from the
 * catalogue, solid surfaces, one accent colour, thin borders and only small
 * fade-in motion (md-reveal, off for reduced motion). No AI pictures, no
 * glow rings, no floating chips.
 *
 * Layout, phone first:
 * - Phone: brand row, a short welcome from Raghav (small photo), then the
 *   code card — the input is above the fold even on a 360 × 640 screen. The
 *   store address, popular products, brands and places follow.
 * - Tablet / desktop: welcome + store on the left, the code card on the
 *   right; products, brands and places in full-width rows below.
 *
 * PRICES: this page is shown to people who have not entered a code. The
 * products are names and pictures only — no price, no link into the
 * catalogue (the wall must not become a way round itself).
 */

import * as React from "react";
import Image, { type ImageLoader } from "next/image";
import { Check, KeyRound, MapPin, Navigation } from "lucide-react";

import { cn } from "@/lib/utils";
import { mapsLink, type CityPride, type PrideHost, type PrideImage, type PrideStore } from "@/lib/gateway/city-pride";

/** A price-free product tile for the wall: picture and name only. */
export type GateProduct = {
  id: string;
  name: string;
  brand: string | null;
  image: { url: string } | null;
};

/** A brand we stock: name, and its logo when the brand has one. */
export type GateBrand = { id: string; name: string; logo: string | null };

/**
 * Files under public/ are not resized (src/lib/image-loader.ts passes them
 * through); the width in the query only keeps every srcset entry distinct.
 */
const staticLoader: ImageLoader = ({ src, width }) => `${src}?w=${width}`;

/** A real photo shipped at two widths: the phone file for small slots. */
function photoLoader(image: PrideImage): ImageLoader {
  return ({ width }) => `${image.small && width <= 828 ? image.small.src : image.src}?w=${width}`;
}

/** The shop's main photo across the top of the page, darkened only where text sits. */
function ShopHero({ photo }: { photo: PrideImage }) {
  return (
    <div className="absolute inset-x-0 top-0 -z-10 h-[15rem] overflow-hidden min-[400px]:h-[15.5rem] md:h-[29rem]">
      <Image
        loader={photoLoader(photo)}
        src={photo.src}
        alt={photo.alt}
        fill
        priority
        sizes="100vw"
        className="object-cover object-[30%_45%]"
      />
      <div aria-hidden className="absolute inset-0 bg-black/60 md:bg-transparent md:bg-gradient-to-r md:from-black/80 md:via-black/55 md:to-black/15" />
    </div>
  );
}

function SectionTitle({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <h2 id={id} className="font-heading text-base font-semibold tracking-tight text-foreground md:text-lg">
      {children}
    </h2>
  );
}

/** Raghav's welcome: real photo, a line in his voice, his name and role. */
function HostWelcome({
  host,
  siteName,
  welcome,
  onPhoto = false,
}: {
  host: PrideHost;
  siteName: string;
  welcome: string | null;
  /** White text over the shop photo. */
  onPhoto?: boolean;
}) {
  return (
    <figure className="flex items-start gap-3.5 md:gap-5">
      <span
        className={cn(
          "relative size-16 shrink-0 overflow-hidden rounded-2xl border bg-muted md:size-24",
          onPhoto ? "border-white/70 shadow-lg shadow-black/30" : "border-foreground/10",
        )}
      >
        <Image
          loader={staticLoader}
          src={host.photo.src}
          alt={host.photo.alt}
          fill
          priority
          sizes="(min-width: 768px) 96px, 64px"
          className="object-cover object-[50%_25%]"
        />
      </span>
      <div className={cn("min-w-0", onPhoto && "[text-shadow:0_1px_8px_rgb(0_0_0/0.45)]")}>
        <p
          className={cn(
            "font-heading text-xl font-bold leading-tight tracking-tight min-[400px]:text-2xl md:text-4xl",
            onPhoto ? "text-white" : "text-foreground",
          )}
        >
          Namaste {siteName}!
        </p>
        <blockquote className={cn("mt-1 text-sm leading-snug md:mt-2 md:text-lg", onPhoto ? "text-white/90" : "text-muted-foreground")}>
          {welcome ?? "Your own wholesale store is here."}
        </blockquote>
        <figcaption className={cn("mt-1 text-xs md:mt-2 md:text-sm", onPhoto ? "text-white/85" : "text-muted-foreground")}>
          <span className={cn("font-semibold", onPhoto ? "text-white" : "text-foreground")}>{host.name}</span> · {host.role}
        </figcaption>
      </div>
    </figure>
  );
}

/** Three short facts, one line each, with checkmarks (no cards, no icons that glow). */
function Facts({ siteName, store, onPhoto = false }: { siteName: string; store: PrideStore | null; onPhoto?: boolean }) {
  const facts = [
    `Rates set for shops in ${siteName}`,
    "Order from your phone in a few taps",
    store ? `Our shop is in ${siteName} itself` : `A team that knows ${siteName}`,
  ];
  return (
    <ul
      className={cn(
        "grid gap-1.5 text-sm md:text-[15px]",
        onPhoto ? "text-white [text-shadow:0_1px_8px_rgb(0_0_0/0.45)]" : "text-foreground",
      )}
    >
      {facts.map((f) => (
        <li key={f} className="flex items-start gap-2">
          <Check aria-hidden className={cn("mt-0.5 size-4 shrink-0", onPhoto ? "text-white" : "text-primary")} strokeWidth={2.5} />
          <span>{f}</span>
        </li>
      ))}
    </ul>
  );
}

/** The real store: address, a directions link, and its photos when we have them. */
function StoreCard({ store, siteName }: { store: PrideStore; siteName: string }) {
  return (
    <section aria-labelledby="gate-store" className="md-reveal rounded-2xl border border-foreground/10 bg-card p-4 md:p-5">
      <div className="flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
          <MapPin aria-hidden className="size-4.5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="gate-store" className="text-sm font-semibold text-foreground">
            Visit our shop in {siteName}
          </h2>
          <p className="mt-0.5 text-sm leading-snug text-muted-foreground">{store.address}</p>
          <a
            href={mapsLink(store)}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-2 inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-foreground/12 px-3 text-sm font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <Navigation aria-hidden className="size-3.5" /> Get directions
          </a>
        </div>
      </div>
    </section>
  );
}

/** "Inside our store": the real photos after the main one. */
function StoreGallery({ photos, siteName }: { photos: PrideImage[]; siteName: string }) {
  if (photos.length === 0) return null;
  return (
    <section aria-labelledby="gate-inside" className="md-reveal">
      <SectionTitle id="gate-inside">Inside our {siteName} store</SectionTitle>
      <ul className="-mx-4 mt-3 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-1 [scrollbar-width:none] md:mx-0 md:grid md:grid-cols-3 md:overflow-visible md:px-0 [&::-webkit-scrollbar]:hidden">
        {photos.map((p) => (
          <li key={p.src} className="relative aspect-[16/10] w-[80%] shrink-0 snap-start overflow-hidden rounded-xl border border-foreground/10 bg-muted md:w-auto">
            <Image
              loader={photoLoader(p)}
              src={p.src}
              alt={p.alt}
              fill
              sizes="(min-width: 768px) 30vw, 80vw"
              className="object-cover"
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** "Popular in Faridabad": real catalogue pictures and names, no prices, no links. */
/** Fewer real photos than this and the row looks unfinished, so it is left out. */
export const GATE_MIN_PRODUCTS = 4;

function PopularProducts({ products, siteName }: { products: GateProduct[]; siteName: string }) {
  if (products.length < GATE_MIN_PRODUCTS) return null;
  return (
    <section aria-labelledby="gate-popular" className="md-reveal">
      <SectionTitle id="gate-popular">Popular with shops in {siteName}</SectionTitle>
      <p className="mt-0.5 text-sm text-muted-foreground">Enter your code to see rates and order.</p>
      <ul className="-mx-4 mt-3 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-1 [scrollbar-width:none] md:mx-0 md:grid md:grid-cols-4 md:overflow-visible md:px-0 lg:grid-cols-8 [&::-webkit-scrollbar]:hidden">
        {products.map((p) => (
          <li key={p.id} className="w-[38%] shrink-0 snap-start min-[480px]:w-[28%] md:w-auto">
            <div className="relative aspect-square overflow-hidden rounded-xl border border-foreground/10 bg-white">
              {p.image ? (
                <Image
                  src={p.image.url}
                  alt={p.name}
                  fill
                  sizes="(min-width: 1024px) 128px, (min-width: 768px) 22vw, 38vw"
                  className="object-contain p-2"
                />
              ) : null}
            </div>
            {p.brand ? <p className="mt-1.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{p.brand}</p> : null}
            <p className="line-clamp-2 text-[13px] leading-snug text-foreground">{p.name}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Brands we stock: their logo when there is one, otherwise the name. */
function BrandsWeStock({ brands }: { brands: GateBrand[] }) {
  if (brands.length === 0) return null;
  return (
    <section aria-labelledby="gate-brands" className="md-reveal">
      <SectionTitle id="gate-brands">Brands we stock</SectionTitle>
      <ul className="mt-3 flex flex-wrap gap-2">
        {brands.map((b) => (
          <li
            key={b.id}
            className="inline-flex h-10 items-center rounded-lg border border-foreground/10 bg-card px-3 text-sm font-medium text-foreground"
          >
            {b.logo ? (
              <span className="relative h-6 w-16">
                <Image src={b.logo} alt={b.name} fill sizes="64px" className="object-contain" />
              </span>
            ) : (
              b.name
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The city's places, as plain text chips. */
function Places({ pride }: { pride: CityPride }) {
  return (
    <section aria-labelledby="gate-places" className="md-reveal">
      <SectionTitle id="gate-places">Proudly from {pride.title}</SectionTitle>
      <ul className="mt-3 flex flex-wrap gap-2">
        {pride.places.map((p) => (
          <li key={p.id} title={p.line} className="rounded-full border border-foreground/10 bg-card px-3 py-1.5 text-[13px] text-foreground">
            {p.name}
          </li>
        ))}
      </ul>
    </section>
  );
}

export interface HostGateProps {
  siteName: string;
  welcome: string | null;
  pride: CityPride & { host: PrideHost };
  /** The brand mark + site name row. */
  brand: React.ReactNode;
  /** The shop-code form (ShopCodeGate). */
  codeForm: React.ReactNode;
  /** Sign-in / contact links and the Slaby badge, under the card. */
  footer: React.ReactNode;
  /** Real catalogue products (picture + name only). */
  popular?: GateProduct[];
  /** Brands we stock. */
  brands?: GateBrand[];
}

export function HostGate({ siteName, welcome, pride, brand, codeForm, footer, popular = [], brands = [] }: HostGateProps) {
  const host = pride.host;
  const photos = pride.store?.storePhotos ?? [];
  const hero = photos[0] ?? null;
  const gallery = photos.slice(1, 4);
  return (
    <main className="relative isolate min-h-dvh overflow-x-hidden bg-background">
      {hero ? (
        <ShopHero photo={hero} />
      ) : (
        // No real photo yet: one quiet band of the accent colour.
        <div aria-hidden className="absolute inset-x-0 top-0 -z-10 h-72 border-b border-foreground/5 bg-primary/[0.045] md:h-[30rem]" />
      )}

      <div className="mx-auto w-full max-w-6xl px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))] md:px-8 md:pt-8">
        <div className={hero ? "text-white [text-shadow:0_1px_8px_rgb(0_0_0/0.45)]" : "text-foreground"}>{brand}</div>

        <div className="mt-4 grid grid-cols-[minmax(0,1fr)] gap-5 md:mt-12 md:grid-cols-[minmax(0,1fr)_minmax(0,25rem)] md:gap-x-12 lg:gap-x-20">
          {/* Welcome (+ facts on desktop), over the shop photo. */}
          <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-5 md:gap-7 md:pt-4">
            <section aria-label={`Welcome from ${host.name}`}>
              <HostWelcome host={host} siteName={siteName} welcome={welcome} onPhoto={!!hero} />
            </section>
            <div className="hidden md:block">
              <Facts siteName={siteName} store={pride.store} onPhoto={!!hero} />
            </div>
          </div>

          {/* The code card: the page's one job. */}
          <section aria-labelledby="gate-code-title" className="flex flex-col items-center gap-4">
            <div className="w-full rounded-2xl border border-foreground/10 bg-card p-4 shadow-lg shadow-black/10 sm:p-6">
              <div className="flex items-center gap-3 px-1">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground">
                  <KeyRound aria-hidden className="size-5" />
                </span>
                <div className="min-w-0 text-left">
                  <h1 id="gate-code-title" className="font-heading text-lg font-semibold leading-tight tracking-tight text-foreground">
                    Enter your shop code
                  </h1>
                  <p className="text-[13px] leading-snug text-muted-foreground">Ask the team for it on WhatsApp or in the shop.</p>
                </div>
              </div>
              {codeForm}
              {/* Sign-in / contact links on the card's own surface (never over the photo). */}
              <div className="mt-4 flex flex-col items-center gap-3 border-t border-foreground/10 pt-4">{footer}</div>
            </div>
          </section>
        </div>

        {/* minmax(0,1fr): without it the side-scrolling rows below set the
            column to their full natural width (~530px) and the whole column
            is cut off on phones (live, 29 Dec). */}
        <div className="mt-8 grid grid-cols-[minmax(0,1fr)] gap-9 md:mt-16 md:gap-12">
          {/* Phones: the facts after the code card. */}
          <div className="md:hidden">
            <Facts siteName={siteName} store={pride.store} />
          </div>
          {pride.store ? <StoreCard store={pride.store} siteName={siteName} /> : null}
          <StoreGallery photos={gallery} siteName={siteName} />
          <PopularProducts products={popular} siteName={siteName} />
          <BrandsWeStock brands={brands} />
          <Places pride={pride} />
        </div>
      </div>
    </main>
  );
}
