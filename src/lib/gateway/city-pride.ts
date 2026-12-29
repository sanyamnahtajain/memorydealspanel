/**
 * City pride — what a local site's city is known and loved for (owner
 * request, 29 Dec 2026: "Faridabad shops should feel proud"). Shown on a
 * city site's homepage and shop-code page, chosen from the site's own cities
 * in admin › Settings › Sites. The main site (no city list) shows nothing.
 *
 * To add a city: add one entry below. Matching is by city name, forgiving of
 * spelling ("Ballabgarh" = "Ballabhgarh") and of extra words ("NIT
 * Faridabad"). Only well-known, checkable facts — no figures we can't verify,
 * no brand names.
 */

export type PrideIcon =
  | "crafts"
  | "lake"
  | "palace"
  | "hills"
  | "metro"
  | "park"
  | "industry"
  | "market";

export type PridePlace = {
  /** Stable key (also the React key). */
  id: string;
  icon: PrideIcon;
  name: string;
  /** One short line, plain English. */
  line: string;
};

export type CityPrideEntry = {
  /** Display name of the city. */
  city: string;
  /** Other spellings people type. */
  aliases?: string[];
  /** The city's places, most loved first. */
  places: PridePlace[];
};

export const CITY_PRIDE: readonly CityPrideEntry[] = [
  {
    city: "Faridabad",
    places: [
      {
        id: "surajkund",
        icon: "crafts",
        name: "Surajkund",
        line: "Home of the Surajkund International Crafts Mela, held every February.",
      },
      {
        id: "industry",
        icon: "industry",
        name: "Industrial capital of Haryana",
        line: "Factories, tractors and engineering that the whole country relies on.",
      },
      {
        id: "badkhal",
        icon: "lake",
        name: "Badkhal Lake",
        line: "A lake set among the Aravalli hills, loved for weekend outings.",
      },
      {
        id: "metro",
        icon: "metro",
        name: "Violet Line metro",
        line: "The metro links Faridabad straight to Delhi.",
      },
      {
        id: "aravalli",
        icon: "hills",
        name: "Aravalli hills",
        line: "Green hills along the city's edge, among the oldest in India.",
      },
      {
        id: "town-park",
        icon: "park",
        name: "Town Park",
        line: "The city's favourite green space for families.",
      },
    ],
  },
  {
    city: "Ballabgarh",
    aliases: ["Ballabhgarh", "Ballabgadh"],
    places: [
      {
        id: "nahar-singh-palace",
        icon: "palace",
        name: "Raja Nahar Singh Palace",
        line: "Ballabgarh's royal palace, a proud piece of local history.",
      },
      {
        id: "ballabgarh-market",
        icon: "market",
        name: "Ballabgarh market",
        line: "A busy old market and grain mandi that keeps the area trading.",
      },
    ],
  },
];

/** Letters only, and "h" dropped, so Ballabgarh and Ballabhgarh compare equal. */
export function cityKey(raw: string | null | undefined): string {
  return (raw ?? "").toLowerCase().replace(/[^a-z]/g, "").replace(/h/g, "");
}

function entryFor(city: string, registry: readonly CityPrideEntry[]): CityPrideEntry | null {
  const key = cityKey(city);
  if (key.length < 3) return null;
  for (const entry of registry) {
    for (const name of [entry.city, ...(entry.aliases ?? [])]) {
      const n = cityKey(name);
      if (n && (key === n || key.includes(n))) return entry;
    }
  }
  return null;
}

export type CityPride = {
  /** Matched cities in the site's order, e.g. ["Faridabad", "Ballabgarh"]. */
  cities: string[];
  /** "Faridabad & Ballabgarh" / "Faridabad, Ballabgarh & Palwal". */
  title: string;
  places: PridePlace[];
};

/** "A", "A & B", "A, B & C". */
export function joinCities(cities: string[]): string {
  if (cities.length <= 1) return cities[0] ?? "";
  return `${cities.slice(0, -1).join(", ")} & ${cities[cities.length - 1]}`;
}

/**
 * The pride content for a site's cities, or null when none of them has an
 * entry (the main site, or a city we have not written up yet).
 *
 * Places are interleaved city by city (each city's best first), so a site of
 * two cities shows both even when `max` is small.
 */
export function pickCityPride(
  localCities: readonly string[] | null | undefined,
  max = 6,
  registry: readonly CityPrideEntry[] = CITY_PRIDE,
): CityPride | null {
  const matched: CityPrideEntry[] = [];
  for (const c of localCities ?? []) {
    const e = entryFor(c, registry);
    if (e && !matched.includes(e)) matched.push(e);
  }
  if (matched.length === 0) return null;

  const places: PridePlace[] = [];
  const seen = new Set<string>();
  const queues = matched.map((e) => [...e.places]);
  while (places.length < max && queues.some((q) => q.length > 0)) {
    for (const q of queues) {
      const next = q.shift();
      if (!next || seen.has(next.id)) continue;
      seen.add(next.id);
      places.push(next);
      if (places.length >= max) break;
    }
  }

  const cities = matched.map((e) => e.city);
  return { cities, title: joinCities(cities), places };
}
