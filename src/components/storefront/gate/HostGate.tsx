"use client";

/**
 * The shop-code page of a city site that has a host (owner request, 29 Dec
 * 2026: "make creative page" — Faridabad, with Raghav welcoming shops).
 *
 * Layout, phone first:
 * - Phone: logo bar, then Raghav's portrait (a small glowing ring) with his
 *   welcome bubble beside it, then the code card — the input is always above
 *   the fold, even on a 360 × 640 screen. Benefits and the city's places sit
 *   below the fold.
 * - Tablet / desktop: the portrait as a tall glowing card with product chips
 *   floating around it on the left, the code card on the right; benefits and
 *   places in a band underneath.
 *
 * Everything decorative is CSS (globals.css, "Shop-code host page"): GPU
 * transforms only, all switched off for reduced motion. The tilt follows the
 * pointer on mouse/trackpad devices only. The portrait is the LCP picture, so
 * it is `priority`, sized up front (no layout shift) and comes in two files
 * (phone / desktop) from public/brand/.
 *
 * `backdrop` is a slot for the live 3D city scene (FaridabadScene3D) once it
 * is approved; without it the page uses the drifting aurora backdrop.
 */

import * as React from "react";
import Image, { type ImageLoader } from "next/image";
import { motion, useMotionValue, useReducedMotion, useSpring, useTransform } from "motion/react";
import {
  BatteryCharging,
  Cable,
  Factory,
  Headphones,
  KeyRound,
  Landmark,
  MapPin,
  MessageCircle,
  Mountain,
  Palette,
  Smartphone,
  Store,
  Tag,
  TrainFront,
  Trees,
  Waves,
  type LucideIcon,
} from "lucide-react";

import { cn } from "@/lib/utils";
import type { CityPride, PrideHost, PrideIcon, PrideImage } from "@/lib/gateway/city-pride";

const PLACE_ICON: Record<PrideIcon, LucideIcon> = {
  crafts: Palette,
  lake: Waves,
  palace: Landmark,
  hills: Mountain,
  metro: TrainFront,
  park: Trees,
  industry: Factory,
  market: Store,
};

/**
 * Static files under public/ are not run through the resizer (see
 * src/lib/image-loader.ts), so this picks between the two sizes we ship. The
 * width rides along in the query so every srcset entry is distinct.
 */
function hostLoader(host: PrideHost): ImageLoader {
  return ({ width }) => `${width <= 480 ? host.small.src : host.large.src}?w=${width}`;
}

/** Glassy product chip that floats beside the portrait. */
function OrbitChip({
  icon: Icon,
  label,
  className,
  delay,
}: {
  icon: LucideIcon;
  label: string;
  className?: string;
  delay: string;
}) {
  return (
    <span
      aria-hidden
      style={{ animationDelay: delay }}
      className={cn(
        "md-host-float absolute z-20 flex items-center gap-1.5 rounded-full border border-white/50 bg-white/70 px-2.5 py-1.5 text-[11px] font-semibold text-foreground shadow-lg shadow-black/10 backdrop-blur-md dark:border-white/10 dark:bg-white/10 dark:text-white",
        className,
      )}
    >
      <span className="grid size-5 place-items-center rounded-full bg-gradient-to-br from-primary to-violet-600 text-white">
        <Icon className="size-3" />
      </span>
      {label}
    </span>
  );
}

/** Raghav's portrait: a small ring on phones, a tall glowing card from md up. */
function HostPortrait({ host }: { host: PrideHost }) {
  const reduce = useReducedMotion();
  const box = React.useRef<HTMLDivElement>(null);
  const px = useMotionValue(0);
  const py = useMotionValue(0);
  const sx = useSpring(px, { stiffness: 120, damping: 18, mass: 0.4 });
  const sy = useSpring(py, { stiffness: 120, damping: 18, mass: 0.4 });
  const rotateY = useTransform(sx, [-0.5, 0.5], [-7, 7]);
  const rotateX = useTransform(sy, [-0.5, 0.5], [6, -6]);
  const chipX = useTransform(sx, [-0.5, 0.5], [-14, 14]);
  const chipY = useTransform(sy, [-0.5, 0.5], [-10, 10]);

  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (reduce || e.pointerType !== "mouse" || !box.current) return;
    const r = box.current.getBoundingClientRect();
    px.set((e.clientX - r.left) / r.width - 0.5);
    py.set((e.clientY - r.top) / r.height - 0.5);
  };
  const onLeave = () => {
    px.set(0);
    py.set(0);
  };

  return (
    <div
      ref={box}
      onPointerMove={onMove}
      onPointerLeave={onLeave}
      className="relative shrink-0 [perspective:900px] md:w-full md:max-w-[22rem] lg:w-[19rem] xl:w-[21rem]"
    >
      {/* Soft coloured light behind the frame. */}
      <div
        aria-hidden
        className="md-host-glow pointer-events-none absolute -inset-2 rounded-full opacity-60 blur-xl md:-inset-6 md:rounded-[2.75rem] md:opacity-50 md:blur-2xl"
      />
      <motion.div
        style={reduce ? undefined : { rotateX, rotateY }}
        className="relative overflow-hidden rounded-full p-[3px] shadow-xl shadow-primary/20 md:rounded-[2.25rem] md:p-1"
      >
        {/* The spinning gradient edge (clipped by the rounded frame). */}
        <div aria-hidden className="md-host-ring pointer-events-none absolute -inset-[60%]" />
        <div className="relative size-24 overflow-hidden rounded-full bg-card min-[400px]:size-28 md:aspect-[4/5] md:size-auto md:w-full md:rounded-[2rem]">
          <Image
            loader={hostLoader(host)}
            src={host.large.src}
            alt={host.large.alt}
            fill
            priority
            sizes="(min-width: 1280px) 336px, (min-width: 1024px) 304px, (min-width: 768px) 352px, 112px"
            className="object-cover object-[50%_18%] md:object-[50%_30%]"
          />
          {/* Name plate (desktop): glass over the bottom of the picture. */}
          <div className="absolute inset-x-3 bottom-3 hidden rounded-2xl border border-white/30 bg-black/35 px-4 py-2.5 text-white backdrop-blur-md md:block">
            <p className="font-heading text-base font-semibold leading-tight">{host.name}</p>
            <p className="text-xs text-white/85">{host.role}</p>
          </div>
        </div>
      </motion.div>

      {/* Product chips, desktop only (no room on phones). */}
      <motion.div style={reduce ? undefined : { x: chipX, y: chipY }} className="pointer-events-none absolute inset-0 hidden md:block">
        <OrbitChip icon={Headphones} label="Earbuds" delay="0s" className="-left-6 top-[14%]" />
        <OrbitChip icon={BatteryCharging} label="Power banks" delay="-1.6s" className="-right-8 top-[50%]" />
        <OrbitChip icon={Cable} label="Chargers" delay="-3.1s" className="-left-8 top-[58%]" />
        <OrbitChip icon={Smartphone} label="Accessories" delay="-2.3s" className="-right-5 top-[74%]" />
      </motion.div>
    </div>
  );
}

/** "Namaste Faridabad!" — the host's welcome bubble. */
function HostWelcome({ host, siteName, welcome }: { host: PrideHost; siteName: string; welcome: string | null }) {
  return (
    <div className="relative min-w-0 flex-1 md:w-full md:flex-none lg:absolute lg:top-[8%] lg:left-[17rem] lg:w-[min(21rem,calc(100%-15rem))] xl:left-[19rem]">
      <div className="relative rounded-2xl rounded-tl-md border border-foreground/8 bg-card/85 px-3.5 py-2.5 shadow-sm backdrop-blur md:rounded-3xl md:rounded-tl-lg md:px-5 md:py-4 lg:shadow-2xl lg:shadow-black/10">
        {/* Speech tail towards the portrait (large screens). */}
        <span aria-hidden className="absolute top-6 -left-2 hidden size-4 rotate-45 rounded-sm border-b border-l border-foreground/8 bg-card lg:block" />
        <p className="relative font-heading text-lg font-bold leading-tight tracking-tight text-foreground min-[400px]:text-xl md:text-3xl lg:text-[2.1rem]">
          Namaste <span className="md-grad-text">{siteName}!</span>
        </p>
        <p className="relative mt-0.5 text-[13px] leading-snug text-muted-foreground md:mt-2 md:text-base">
          {welcome ?? "Your own wholesale store is here."}
        </p>
        {/* Who is speaking (phones; the desktop picture has a name plate). */}
        <p className="relative mt-1.5 border-t border-foreground/8 pt-1.5 text-[11px] leading-snug text-muted-foreground md:hidden">
          <span className="font-semibold text-foreground">{host.name}</span> · {host.role}
        </p>
      </div>
    </div>
  );
}

type Benefit = { icon: LucideIcon; title: string; body: string; tone: string };

function benefitsFor(siteName: string): Benefit[] {
  return [
    {
      icon: Tag,
      title: `Prices just for ${siteName}`,
      body: `Rates set for shops in ${siteName} and the nearby areas.`,
      tone: "from-emerald-500 to-teal-500",
    },
    {
      icon: MessageCircle,
      title: "As easy as a chat",
      body: "Pick products, add them to the cart and send your order. Simple as sending a message.",
      tone: "from-sky-500 to-violet-600",
    },
    {
      icon: Store,
      title: "A store in your city",
      body: "Orders and questions are handled locally, by people who know your market.",
      tone: "from-amber-500 to-pink-500",
    },
  ];
}

function Benefits({ siteName }: { siteName: string }) {
  return (
    <section aria-labelledby="gate-benefits" className="md-reveal">
      <h2 id="gate-benefits" className="font-heading text-xl font-semibold tracking-tight text-foreground md:text-2xl">
        Why shops in <span className="md-grad-text">{siteName}</span> love us
      </h2>
      <ul className="mt-3 grid gap-3 sm:grid-cols-3 md:mt-4">
        {benefitsFor(siteName).map((b) => {
          const Icon = b.icon;
          return (
            <li key={b.title} className="md-grad-border md-sheen flex items-start gap-3 rounded-2xl p-4 sm:flex-col">
              <span className="relative grid size-11 shrink-0 place-items-center">
                <span aria-hidden className={cn("md-host-icon-glow absolute inset-0 rounded-2xl bg-gradient-to-br opacity-70 blur-md", b.tone)} />
                <span className={cn("relative grid size-11 place-items-center rounded-2xl bg-gradient-to-br text-white shadow-md", b.tone)}>
                  <Icon aria-hidden className="size-5" />
                </span>
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-foreground md:text-base">{b.title}</span>
                <span className="mt-0.5 block text-[13px] leading-snug text-muted-foreground md:text-sm">{b.body}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function PrideChips({ pride }: { pride: CityPride }) {
  return (
    <section aria-labelledby="gate-pride" className="md-reveal">
      <h2 id="gate-pride" className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.16em] text-primary">
        <MapPin aria-hidden className="size-3.5" /> Proudly from {pride.title}
      </h2>
      <ul className="mt-3 flex flex-wrap gap-2">
        {pride.places.map((p) => {
          const Icon = PLACE_ICON[p.icon];
          return (
            <li
              key={p.id}
              title={p.line}
              className="md-grad-border inline-flex items-center gap-2 rounded-full py-1.5 pr-3.5 pl-1.5 text-[13px] font-medium text-foreground"
            >
              <span className="grid size-7 place-items-center rounded-full bg-gradient-to-br from-primary/90 to-violet-600/90 text-white">
                <Icon aria-hidden className="size-3.5" />
              </span>
              {p.name}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** The city's panorama across the top of the page: slow pan, fades into the page. */
function CityBanner({ image }: { image: PrideImage }) {
  const small = image.small;
  const loader: ImageLoader = ({ width }) => `${small && width <= 828 ? small.src : image.src}?w=${width}`;
  return (
    <div className="absolute inset-x-0 top-0 h-[22rem] overflow-hidden [mask-image:linear-gradient(to_bottom,black_45%,transparent)] min-[400px]:h-[23rem] md:h-[38rem] lg:h-[42rem]">
      <div className="md-host-kenburns absolute inset-0">
        <Image
          loader={loader}
          src={image.src}
          alt={image.alt}
          fill
          priority
          sizes="100vw"
          className="object-cover object-[30%_60%]"
        />
      </div>
      {/* Darken the top for the logo; a page-coloured veil keeps the cards readable. The mask fades it out. */}
      <div className="absolute inset-0 bg-gradient-to-b from-black/55 via-black/10 to-transparent" />
      <div className="absolute inset-0 bg-background/25 dark:bg-background/45" />
    </div>
  );
}

/** Drifting coloured light behind the page (or the 3D scene when given). */
function Backdrop({ children, hero }: { children?: React.ReactNode; hero: PrideImage | null }) {
  return (
    <div className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
      <div aria-hidden className="absolute inset-0">
        {children ?? (
          <>
            <div className="md-aurora absolute inset-0 opacity-90" />
            <div className="md-host-blob absolute top-[24rem] -left-24 size-[22rem] rounded-full bg-primary/25 blur-3xl md:size-[34rem]" />
            <div
              className="md-host-blob absolute top-1/2 -right-28 size-[20rem] rounded-full bg-amber-400/25 blur-3xl md:size-[30rem] dark:bg-amber-400/12"
              style={{ animationDelay: "-6s" }}
            />
            <div
              className="md-host-blob absolute -bottom-28 left-1/4 size-[22rem] rounded-full bg-violet-500/20 blur-3xl md:size-[32rem]"
              style={{ animationDelay: "-11s" }}
            />
          </>
        )}
        {/* Fine dot grid for texture. */}
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_1px_1px,color-mix(in_oklch,var(--foreground)_9%,transparent)_1px,transparent_0)] [background-size:22px_22px] [mask-image:linear-gradient(to_bottom,transparent_18rem,black_30rem,transparent)]" />
      </div>
      {hero && !children ? <CityBanner image={hero} /> : null}
    </div>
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
  /** Optional live backdrop (the 3D city scene). */
  backdrop?: React.ReactNode;
}

export function HostGate({ siteName, welcome, pride, brand, codeForm, footer, backdrop }: HostGateProps) {
  const host = pride.host;
  return (
    <main className="relative isolate min-h-dvh overflow-x-hidden bg-background">
      <Backdrop hero={pride.hero}>{backdrop}</Backdrop>

      <div className="mx-auto w-full max-w-6xl px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))] md:px-8 md:pt-8">
        <div className={pride.hero ? "text-white [text-shadow:0_1px_10px_rgb(0_0_0/0.5)]" : "text-foreground"}>{brand}</div>

        <div className="mt-3 grid grid-cols-[minmax(0,1fr)] gap-4 md:mt-8 md:grid-cols-[minmax(0,1fr)_minmax(0,25rem)] md:items-center md:gap-x-10 lg:gap-x-16">
          {/* Host: ring + bubble side by side on phones; portrait over the bubble from md up. */}
          <section aria-label={`Welcome from ${host.name}`} className="relative flex min-w-0 items-center gap-3.5 md:flex-col md:items-start md:gap-6 lg:block">
            <HostPortrait host={host} />
            <HostWelcome host={host} siteName={siteName} welcome={welcome} />
          </section>

          {/* The code card: the page's one job. */}
          <section aria-labelledby="gate-code-title" className="flex flex-col items-center gap-4">
            <div className="relative w-full">
              <div aria-hidden className="md-host-glow pointer-events-none absolute -inset-1 rounded-[1.75rem] opacity-35 blur-lg" />
              <div className="md-grad-border relative w-full rounded-3xl p-4 shadow-xl shadow-black/5 sm:p-6">
                <div className="flex items-center gap-3 px-1">
                  <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-primary to-violet-600 text-white shadow-md">
                    <KeyRound aria-hidden className="size-5" />
                  </span>
                  <div className="min-w-0 text-left">
                    <h1 id="gate-code-title" className="font-heading text-lg font-semibold leading-tight tracking-tight text-foreground">
                      Enter your shop code
                    </h1>
                    <p className="text-[13px] leading-snug text-muted-foreground">
                      Ask the team for it on WhatsApp or in the shop.
                    </p>
                  </div>
                </div>
                {codeForm}
              </div>
            </div>
            {footer}
          </section>
        </div>

        <div className="mt-10 grid gap-8 md:mt-16 md:gap-10">
          <Benefits siteName={siteName} />
          <PrideChips pride={pride} />
        </div>
      </div>
    </main>
  );
}
