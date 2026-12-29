import { KeyRound, MapPin, ShoppingBag, Tag, Users } from "lucide-react";

import { CitySkylineArt, WholesaleArt } from "@/components/storefront/gate/GateArt";

export interface GateSite {
  name: string;
  cities: string[];
  welcome: string | null;
}

/** "Ballabgarh" and "Ballabhgarh" are the same town: show it once. */
export function displayCities(cities: string[], max = 4): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of cities) {
    const c = raw.trim();
    if (!c) continue;
    const key = c.toLowerCase().replace(/[^a-z]/g, "").replace(/h/g, "");
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(c);
    if (out.length >= max) break;
  }
  return out;
}

type Tile = { icon: typeof Tag; title: string; body: string };

/**
 * The left half of the shop-code page: who this store is for, as a picture
 * and three short tiles. A site of its own (e.g. Faridabad) gets its city
 * skyline, "Welcome, <name>", its welcome line and area cities — all from
 * admin › Settings › Sites, nothing hard-coded. The main site explains the
 * three steps from code to order.
 */
export function GateHeroHeader({ site }: { site: GateSite | null }) {
  if (site) {
    const cities = displayCities(site.cities);
    return (
      <div className="space-y-3 md:space-y-4">
        <CitySkylineArt className="h-auto w-full max-h-28 sm:max-h-40 md:max-h-none" />
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">Your local store</p>
          <h2 className="mt-1 font-heading text-2xl font-semibold tracking-tight text-foreground md:text-3xl">
            Welcome, {site.name}
          </h2>
          <p className="mt-1.5 text-sm text-muted-foreground md:text-base">
            {site.welcome ?? `${site.name}'s own wholesale store for mobile accessories.`}
          </p>
        </div>
        {cities.length > 0 ? (
          <ul aria-label="Areas served" className="flex flex-wrap gap-2">
            {cities.map((c) => (
              <li key={c} className="inline-flex items-center gap-1 rounded-full border border-primary/25 bg-primary/5 px-3 py-1 text-xs font-medium text-foreground">
                <MapPin aria-hidden className="size-3.5 text-primary" /> {c}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    );
  }
  return (
    <div className="space-y-3 md:space-y-4">
      <WholesaleArt className="h-auto w-full max-h-28 sm:max-h-40 md:max-h-none" />
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">For shop owners</p>
        <h2 className="mt-1 font-heading text-2xl font-semibold tracking-tight text-foreground md:text-3xl">
          Wholesale prices for your shop
        </h2>
        <p className="mt-1.5 text-sm text-muted-foreground md:text-base">
          Mobile accessories from trusted brands, at trade rates for approved shops.
        </p>
      </div>
    </div>
  );
}

export function GateHeroTiles({ site }: { site: GateSite | null }) {
  const tiles: Tile[] = site
    ? [
        { icon: Tag, title: "Local rates", body: `Prices set for shops in ${displayCities(site.cities, 1)[0] ?? site.name} and nearby.` },
        { icon: Users, title: "Your own team", body: `Get your code from our ${site.name} team on WhatsApp or in the shop.` },
        { icon: ShoppingBag, title: "Order in a few taps", body: "Send your order from the site. No payment is taken online." },
      ]
    : [
        { icon: KeyRound, title: "Get your shop code", body: "Ask our team for it on WhatsApp or in the shop." },
        { icon: Tag, title: "See wholesale prices", body: "Approved shops see trade rates on every product." },
        { icon: ShoppingBag, title: "Order in a few taps", body: "Send your order from the site. No payment is taken online." },
      ];
  return (
    <ol className="grid gap-2.5 sm:grid-cols-3 md:grid-cols-1 lg:grid-cols-3">
      {tiles.map((t, i) => (
        <li key={t.title} className="flex gap-3 rounded-xl border bg-card p-3 lg:flex-col lg:gap-2">
          <span className="relative grid size-10 shrink-0 place-items-center rounded-full bg-primary/10 text-primary">
            <t.icon aria-hidden className="size-5" />
            {!site ? (
              <span className="absolute -right-1 -top-1 grid size-5 place-items-center rounded-full bg-primary text-[0.65rem] font-semibold text-primary-foreground">{i + 1}</span>
            ) : null}
          </span>
          <span className="min-w-0">
            <span className="block text-sm font-medium text-foreground">{t.title}</span>
            <span className="block text-xs leading-snug text-muted-foreground">{t.body}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}
