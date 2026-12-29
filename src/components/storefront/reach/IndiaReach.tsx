"use client";

/**
 * "We deliver across India" — main-site infographic (owner request, 29 Dec
 * 2026). A tile map: every state a tile placed roughly where it lies
 * (src/lib/india-states.ts), shaded by how many orders it has had. Tap or
 * hover a tile for its counts. Counts only, computed and cached on the server
 * (src/server/services/delivery-reach.ts); this component gets just the
 * numbers it shows.
 *
 * A tile map, not an outline map: it draws no borders, so it can never
 * misstate India's boundary, and every state is big enough to tap.
 */

import * as React from "react";
import { MapPin, Package, Store, Truck } from "lucide-react";

import { cn } from "@/lib/utils";
import { INDIAN_STATES } from "@/lib/shipping";
import { STATE_CODE, STATE_TILE, TILE_COLS, TILE_ROWS, type IndianState } from "@/lib/india-states";
import type { DeliveryReach, ReachState } from "@/server/services/delivery-reach";

const TILE = 44;
const GAP = 6;
const STEP = TILE + GAP;
const W = TILE_COLS * STEP - GAP;
const H = TILE_ROWS * STEP - GAP;

/** Shade buckets by orders (shops when a state has none yet). */
export const BUCKETS = [
  { min: 1, label: "1–4" },
  { min: 5, label: "5–19" },
  { min: 20, label: "20–49" },
  { min: 50, label: "50+" },
] as const;

export function bucketOf(r: Pick<ReachState, "orders" | "shops"> | undefined): number {
  if (!r) return -1;
  const v = r.orders > 0 ? r.orders : r.shops;
  if (v <= 0) return -1;
  let b = 0;
  BUCKETS.forEach((x, i) => {
    if (v >= x.min) b = i;
  });
  return b;
}

const FILL_OPACITY = [0.32, 0.55, 0.78, 1];

function plural(n: number, one: string, many: string) {
  return `${n.toLocaleString("en-IN")} ${n === 1 ? one : many}`;
}

function countsLine(r: ReachState | undefined): string {
  if (!r) return "Coming soon";
  const parts = [];
  if (r.shops > 0) parts.push(plural(r.shops, "shop", "shops"));
  if (r.orders > 0) parts.push(plural(r.orders, "order", "orders"));
  return parts.join(" · ") || "Coming soon";
}

function useReducedMotion(): boolean {
  const [reduced, setReduced] = React.useState(false);
  React.useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const read = () => setReduced(mq.matches || document.documentElement.dataset.reduceMotion === "true");
    read();
    mq.addEventListener("change", read);
    return () => mq.removeEventListener("change", read);
  }, []);
  return reduced;
}

/** Counts up once when scrolled into view; shows the real number first (no JS, reduced motion). */
function CountUp({ value }: { value: number }) {
  const ref = React.useRef<HTMLSpanElement>(null);
  const [shown, setShown] = React.useState(value);
  const reduced = useReducedMotion();
  React.useEffect(() => {
    const el = ref.current;
    if (!el || reduced || value < 2 || typeof IntersectionObserver === "undefined") return;
    const rect = el.getBoundingClientRect();
    if (rect.top < window.innerHeight && rect.bottom > 0) return; // already on screen: keep it still
    setShown(0);
    let raf = 0;
    const io = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      io.disconnect();
      const start = performance.now();
      const tick = (t: number) => {
        const p = Math.min(1, (t - start) / 1100);
        setShown(Math.round(value * (1 - Math.pow(1 - p, 3))));
        if (p < 1) raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    });
    io.observe(el);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [value, reduced]);
  return <span ref={ref}>{shown.toLocaleString("en-IN")}</span>;
}

function TileMap({
  byState,
  selected,
  onSelect,
  interactive,
  idPrefix,
  className,
}: {
  byState: Map<IndianState, ReachState>;
  selected: IndianState | null;
  onSelect: (s: IndianState) => void;
  interactive: boolean;
  idPrefix: string;
  className?: string;
}) {
  const top = [...byState.values()].sort((a, b) => b.orders - a.orders || b.shops - a.shops).slice(0, 3).map((r) => r.state);
  const hot = `${idPrefix}-hot`;
  const shine = `${idPrefix}-shine`;
  const glow = `${idPrefix}-glow`;
  return (
    <svg
      viewBox={`-4 -4 ${W + 8} ${H + 8}`}
      className={className}
      role={interactive ? "group" : "img"}
      aria-label="Tile map of India's states, shaded by orders"
    >
      <defs>
        <linearGradient id={hot} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--color-primary)" />
          <stop offset="1" stopColor="color-mix(in oklch, var(--color-primary) 60%, #7c3aed)" />
        </linearGradient>
        {/* Glossy top light on lit tiles. */}
        <linearGradient id={shine} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.38" />
          <stop offset="0.5" stopColor="#ffffff" stopOpacity="0.06" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
        <filter id={glow} x="-30%" y="-30%" width="160%" height="160%">
          <feDropShadow dx="0" dy="2" stdDeviation="2.4" floodColor="var(--color-primary)" floodOpacity="0.35" />
        </filter>
      </defs>
      {INDIAN_STATES.map((s) => {
        const [c, r] = STATE_TILE[s];
        const x = c * STEP;
        const y = r * STEP;
        const row = byState.get(s);
        const b = bucketOf(row);
        const active = b >= 0;
        const isSel = selected === s;
        const fill = !active ? "var(--color-muted)" : b === BUCKETS.length - 1 ? `url(#${hot})` : "var(--color-primary)";
        const label = `${s}: ${countsLine(row)}`;
        return (
          <g
            key={s}
            transform={`translate(${x} ${y})`}
            className={cn(interactive && "cursor-pointer outline-none [&:focus-visible>rect:first-child]:stroke-[var(--color-ring)]")}
            {...(interactive
              ? {
                  role: "button",
                  tabIndex: 0,
                  "aria-label": label,
                  "aria-pressed": isSel,
                  onClick: () => onSelect(s),
                  onMouseEnter: () => onSelect(s),
                  onFocus: () => onSelect(s),
                  onKeyDown: (e: React.KeyboardEvent) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onSelect(s);
                    }
                  },
                }
              : { "aria-hidden": true })}
          >
            <rect
              width={TILE}
              height={TILE}
              rx="10"
              fill={fill}
              fillOpacity={active ? FILL_OPACITY[b] : 1}
              stroke={isSel ? "var(--color-foreground)" : active ? "color-mix(in oklch, var(--color-primary) 70%, transparent)" : "var(--color-border)"}
              strokeWidth={isSel ? 2.5 : 1}
              filter={active ? `url(#${glow})` : undefined}
              className="transition-[stroke,stroke-width] duration-150"
            />
            {active ? <rect width={TILE} height={TILE / 2 + 4} rx="10" fill={`url(#${shine})`} className="pointer-events-none" /> : null}
            {top.includes(s) ? (
              <circle cx={TILE - 8} cy="8" r="4" fill="#fbbf24" className="md-pride-ping" />
            ) : null}
            {top.includes(s) ? <circle cx={TILE - 8} cy="8" r="3" fill="#fbbf24" /> : null}
            <text
              x={TILE / 2}
              y={TILE / 2 + 4.5}
              textAnchor="middle"
              fontSize="13"
              fontWeight="700"
              fill={active && b >= 1 ? "var(--color-primary-foreground)" : "var(--color-foreground)"}
              opacity={active ? 1 : 0.55}
              className="pointer-events-none select-none"
            >
              {STATE_CODE[s]}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function Legend() {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] text-muted-foreground" aria-hidden>
      <span className="inline-flex items-center gap-1.5">
        <span className="size-3 rounded-[4px] border bg-muted" /> Coming soon
      </span>
      {BUCKETS.map((b, i) => (
        <span key={b.label} className="inline-flex items-center gap-1.5">
          <span
            className="size-3 rounded-[4px]"
            style={{
              background: i === BUCKETS.length - 1 ? "linear-gradient(135deg, var(--color-primary), color-mix(in oklch, var(--color-primary) 60%, #7c3aed))" : "var(--color-primary)",
              opacity: FILL_OPACITY[i],
            }}
          />
          {b.label}
        </span>
      ))}
      <span>orders</span>
    </div>
  );
}

export function IndiaReachSection({ reach, className }: { reach: DeliveryReach; className?: string }) {
  const byState = React.useMemo(() => new Map(reach.states.map((r) => [r.state, r] as const)), [reach.states]);
  const [selected, setSelected] = React.useState<IndianState | null>(reach.states[0]?.state ?? null);
  const empty = reach.totals.shops === 0 && reach.totals.orders === 0;
  const sel = selected ? byState.get(selected) : undefined;

  const stats = [
    { icon: MapPin, label: "States", value: reach.totals.states },
    { icon: Truck, label: "Cities", value: reach.totals.cities },
    { icon: Store, label: "Shops", value: reach.totals.shops },
    { icon: Package, label: "Orders", value: reach.totals.orders },
  ];

  return (
    <section aria-labelledby="home-reach" className={cn("md-reveal", className)}>
      <div className="md-grad-border relative isolate overflow-hidden rounded-3xl p-4 sm:p-5 md:p-7">
        <div aria-hidden className="md-aurora pointer-events-none absolute inset-0 -z-10" />
        <div className="grid gap-5 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] md:items-center md:gap-8">
          <div className="order-2 md:order-1">
            <div className="md-sheen mx-auto max-w-md rounded-2xl">
              <TileMap byState={byState} selected={selected} onSelect={setSelected} interactive={!empty} idPrefix="home-reach" className="block h-auto w-full" />
            </div>
            <p aria-live="polite" className="mx-auto mt-3 min-h-10 max-w-md rounded-xl bg-card/70 px-3 py-2 text-center text-sm ring-1 ring-foreground/5">
              {empty ? (
                "Tap a state soon to see how many shops order from it."
              ) : selected ? (
                <>
                  <span className="font-semibold text-foreground">{selected}</span>
                  <span className="text-muted-foreground"> — {countsLine(sel)}</span>
                </>
              ) : null}
            </p>
            <div className="mx-auto mt-2 max-w-md">
              <Legend />
            </div>
          </div>

          <div className="order-1 md:order-2">
            <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.16em] text-primary">
              <Truck aria-hidden className="size-3.5" /> Pan-India wholesale
            </p>
            <h2 id="home-reach" className="mt-1.5 font-heading text-2xl font-semibold tracking-tight text-foreground sm:text-3xl md:text-4xl">
              {empty ? (
                <>
                  Delivering across <span className="md-grad-text">India</span>
                </>
              ) : (
                <>
                  We deliver across <span className="md-grad-text">India</span>
                </>
              )}
            </h2>
            <p className="mt-2 max-w-md text-sm text-muted-foreground md:text-base">
              {empty
                ? "Shops order from us and we send their parcels by courier, wherever they are."
                : "Shops in every highlighted state order from us. Tap a state to see its numbers."}
            </p>

            {!empty ? (
              <dl className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4 md:grid-cols-2 lg:grid-cols-4">
                {stats.map((s) => (
                  <div key={s.label} className="md-grad-border rounded-2xl p-3">
                    <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <s.icon aria-hidden className="size-3.5 text-primary" /> {s.label}
                    </dt>
                    <dd className="mt-0.5 font-heading text-2xl font-semibold tabular-nums text-foreground">
                      <CountUp value={s.value} />
                    </dd>
                  </div>
                ))}
              </dl>
            ) : null}

            {reach.topCities.length > 0 ? (
              <div className="mt-4">
                <p className="text-xs font-medium text-muted-foreground">Top cities</p>
                <ul className="mt-1.5 flex flex-wrap gap-1.5">
                  {reach.topCities.map((c) => (
                    <li key={c.city} className="inline-flex items-center gap-1 rounded-full border border-primary/25 bg-primary/5 px-2.5 py-1 text-xs font-medium text-foreground">
                      <MapPin aria-hidden className="size-3 text-primary" /> {c.city}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        </div>

        {/* Screen readers: the same counts as a plain list. */}
        {!empty ? (
          <ul className="sr-only">
            {reach.states.map((r) => (
              <li key={r.state}>
                {r.state}: {countsLine(r)}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </section>
  );
}

/** Compact, non-interactive version for the shop-code page hero. */
export function IndiaReachMini({ reach, className }: { reach: DeliveryReach; className?: string }) {
  const byState = React.useMemo(() => new Map(reach.states.map((r) => [r.state, r] as const)), [reach.states]);
  const n = reach.totals.states;
  return (
    <div className={cn("md-grad-border relative isolate overflow-hidden rounded-2xl p-3", className)}>
      <div aria-hidden className="md-aurora pointer-events-none absolute inset-0 -z-10" />
      <div className="flex items-center gap-3 sm:gap-4">
        <TileMap byState={byState} selected={null} onSelect={() => {}} interactive={false} idPrefix="gate-reach" className="h-auto w-28 shrink-0 sm:w-40" />
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-primary">
            <Truck aria-hidden className="size-3.5" /> Pan-India
          </p>
          <p className="mt-1 font-heading text-lg font-semibold leading-tight text-foreground sm:text-xl">
            {n > 1 ? (
              <>
                Delivering to shops in <span className="md-grad-text">{n} states</span>
              </>
            ) : (
              <>
                Delivering across <span className="md-grad-text">India</span>
              </>
            )}
          </p>
          {reach.totals.cities > 1 ? (
            <p className="mt-0.5 text-xs text-muted-foreground">{reach.totals.cities.toLocaleString("en-IN")} cities and counting.</p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
