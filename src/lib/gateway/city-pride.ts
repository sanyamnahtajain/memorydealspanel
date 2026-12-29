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
 *
 * PICTURES: REAL photos only (the owner turned down AI-made art on 29 Dec
 * 2026). Drop the file in public/brand/ and add it here — `hero` for a wide
 * city photo, `image` on a place, `host.photo`, `store.storePhotos`. Give the
 * real pixel size and a one-line alt text. Without a picture the layout
 * simply leaves the slot out, so nothing ever points at a missing file.
 */

export type PrideImage = {
  /** Path under public/, e.g. "/brand/raghav-photo.webp". */
  src: string;
  /** Real pixel size of the file (sets the aspect ratio). */
  width: number;
  height: number;
  alt: string;
  /** Optional smaller file of the same picture for phones. */
  small?: { src: string; width: number; height: number };
};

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
  /** Optional picture for the place's card. */
  image?: PrideImage;
};

/**
 * The person who welcomes shops on a city site's shop-code page (owner
 * request, 29 Dec 2026). REAL photos only — the owner turned down AI-made
 * portraits and panoramas ("looks AI generated"). `photo` is shown small
 * (an avatar / modest card), so a phone snapshot is enough; swap in a
 * sharper one by replacing the file and its size here.
 */
export type PrideHost = {
  photo: PrideImage;
  /** Shown next to the picture, e.g. "Raghav". */
  name: string;
  /** e.g. "Owner, The Memory Deals Faridabad". */
  role: string;
};

/**
 * The city's own shop (real, public facts only — the address is the one on
 * the shop's public Instagram bio). `storePhotos` are real photos of the
 * store; the page looks complete with none and fills a small gallery with
 * 2–4. Add a file to public/brand/ and list it here.
 */
export type PrideStore = {
  /** One line, e.g. "Basement Shop No. 55, Sector 15, Faridabad, Haryana". */
  address: string;
  /** Text for the Google Maps search link (defaults to the address). */
  mapsQuery?: string;
  storePhotos?: PrideImage[];
};

/** A Google Maps search link for the store (opens the app on phones). */
export function mapsLink(store: PrideStore): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(store.mapsQuery ?? store.address)}`;
}

export const RAGHAV_HOST: PrideHost = {
  // A real photo of Raghav in the shop (29 Dec 2026), cropped, light levels only.
  photo: {
    src: "/brand/raghav-photo.webp",
    width: 333,
    height: 416,
    alt: "Raghav, owner of The Memory Deals Faridabad, in his shop",
  },
  name: "Raghav",
  role: "Owner, The Memory Deals Faridabad",
};

export type CityPrideEntry = {
  /** Display name of the city. */
  city: string;
  /** Other spellings people type. */
  aliases?: string[];
  /** Optional wide banner picture for the city. */
  hero?: PrideImage;
  /** Optional host who welcomes shops on the shop-code page. */
  host?: PrideHost;
  /** Optional: the city's own shop (address, real photos). */
  store?: PrideStore;
  /** The city's places, most loved first. */
  places: PridePlace[];
};

export const CITY_PRIDE: readonly CityPrideEntry[] = [
  {
    city: "Faridabad",
    host: RAGHAV_HOST,
    store: {
      // From the shop's public Instagram bio (@the_memory_deals).
      address: "Basement Shop No. 55, Sector 15, Faridabad, Haryana",
      mapsQuery: "The Memory Deals, Sector 15, Faridabad, Haryana",
      // Real photos of the store, sent by the team (29 Dec 2026). The first
      // is the shop's main picture (shop-code page + homepage section).
      storePhotos: [
        {
          src: "/brand/tmd-fbd-shop-1.webp",
          width: 1280,
          height: 720,
          small: { src: "/brand/tmd-fbd-shop-1-640.webp", width: 640, height: 360 },
          alt: "Inside The Memory Deals in Sector 15, Faridabad: shelves of boAt earbuds, smartwatches and speakers around the lit TMD sign",
        },
        {
          src: "/brand/tmd-fbd-shop-2.webp",
          width: 1280,
          height: 720,
          small: { src: "/brand/tmd-fbd-shop-2-640.webp", width: 640, height: 360 },
          alt: "A long wall of shelves stocked with neckbands, earbuds, chargers and power banks",
        },
        {
          src: "/brand/tmd-fbd-shop-3.webp",
          width: 1280,
          height: 720,
          small: { src: "/brand/tmd-fbd-shop-3-640.webp", width: 640, height: 360 },
          alt: "Speakers, gimbals and ring lights on the upper shelves, cables and chargers hanging below",
        },
        {
          src: "/brand/tmd-fbd-shop-4.webp",
          width: 1280,
          height: 720,
          small: { src: "/brand/tmd-fbd-shop-4-640.webp", width: 640, height: 360 },
          alt: "A corner of the store with kitchen appliances, speakers and microphones stacked to the ceiling",
        },
      ],
    },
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
  /** The first matched city's banner picture, if it has one. */
  hero: PrideImage | null;
  /** The first matched city's host, if it has one. */
  host: PrideHost | null;
  /** The first matched city's own shop, if it has one. */
  store: PrideStore | null;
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
  const hero = matched.find((e) => e.hero)?.hero ?? null;
  const host = matched.find((e) => e.host)?.host ?? null;
  const store = matched.find((e) => e.store)?.store ?? null;
  return { cities, title: joinCities(cities), places, hero, host, store };
}
