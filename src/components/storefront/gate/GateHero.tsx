import { MapPin } from "lucide-react";

import { pickCityPride } from "@/lib/gateway/city-pride";
import { CitySkylineArt, WholesaleArt } from "@/components/storefront/gate/GateArt";
import { CityPrideStrip } from "@/components/storefront/pride/CityPride";
import { IndiaReachMini } from "@/components/storefront/reach/IndiaReach";
import type { DeliveryReach } from "@/server/services/delivery-reach";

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

/**
 * The left half of the shop-code page: who this store is for, as a picture.
 * A site of its own (e.g. Faridabad) gets its city scene — the places the
 * city is proud of (src/lib/gateway/city-pride.ts) when we have them, the
 * generic skyline otherwise — "Welcome, <name>", its welcome line and area
 * cities, all from admin › Settings › Sites.
 */
export function GateHeroHeader({ site, reach = null }: { site: GateSite | null; reach?: DeliveryReach | null }) {
  if (site) {
    const cities = displayCities(site.cities);
    const pride = pickCityPride(site.cities, 4);
    return (
      <div className="space-y-3 md:space-y-4">
        {pride ? (
          <CityPrideStrip pride={pride} />
        ) : (
          <CitySkylineArt className="h-auto w-full max-h-28 sm:max-h-40 md:max-h-none" />
        )}
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">Your local store</p>
          <h2 className="mt-1 font-heading text-2xl font-semibold tracking-tight text-foreground md:text-3xl">
            Welcome, <span className="md-grad-text">{site.name}</span>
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
      {/* With the delivery map below, phones skip the big picture so the code card stays near the top. */}
      <WholesaleArt className={reach ? "hidden h-auto w-full sm:block sm:max-h-40 md:max-h-none" : "h-auto w-full max-h-28 sm:max-h-40 md:max-h-none"} />
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">For shop owners</p>
        <h2 className="mt-1 font-heading text-2xl font-semibold tracking-tight text-foreground md:text-3xl">
          Wholesale prices for <span className="md-grad-text">your shop</span>
        </h2>
        <p className="mt-1.5 text-sm text-muted-foreground md:text-base">
          Mobile accessories from trusted brands, at trade rates for approved shops.
        </p>
      </div>
      {reach ? <IndiaReachMini reach={reach} /> : null}
    </div>
  );
}
