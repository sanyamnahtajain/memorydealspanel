import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { join } from "node:path";

import { CITY_PRIDE, cityKey, joinCities, mapsLink, pickCityPride, type CityPrideEntry } from "./city-pride";

describe("cityKey", () => {
  it("treats Ballabgarh and Ballabhgarh as the same town", () => {
    expect(cityKey("Ballabgarh")).toBe(cityKey("Ballabhgarh"));
    expect(cityKey(" BALLABH-GARH ")).toBe(cityKey("ballabgarh"));
  });
});

describe("pickCityPride", () => {
  it("returns null for the main site and for unknown cities", () => {
    expect(pickCityPride([])).toBeNull();
    expect(pickCityPride(null)).toBeNull();
    expect(pickCityPride(["Jaipur", "Pune"])).toBeNull();
  });

  it("matches the Faridabad site's cities, once each, in the site's order", () => {
    const p = pickCityPride(["Faridabad", "Ballabgarh", "Ballabhgarh", "Palwal"]);
    expect(p?.cities).toEqual(["Faridabad", "Ballabgarh"]);
    expect(p?.title).toBe("Faridabad & Ballabgarh");
  });

  it("matches a city written with extra words", () => {
    expect(pickCityPride(["NIT Faridabad"])?.cities).toEqual(["Faridabad"]);
  });

  it("does not match a too-short or empty name", () => {
    expect(pickCityPride(["", "  ", "Fa"])).toBeNull();
  });

  it("interleaves cities so each shows up, and caps the count", () => {
    const p = pickCityPride(["Faridabad", "Ballabgarh"], 4)!;
    expect(p.places).toHaveLength(4);
    expect(p.places.map((x) => x.id)).toEqual(["surajkund", "nahar-singh-palace", "industry", "ballabgarh-market"]);
  });

  it("never repeats a place and never exceeds what exists", () => {
    const p = pickCityPride(["Faridabad", "Ballabgarh"], 50)!;
    const ids = p.places.map((x) => x.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBe(CITY_PRIDE.reduce((n, e) => n + e.places.length, 0));
  });

  it("uses the first matched city's picture and host, none for a city without", () => {
    // Real photos only: no AI-made city banner any more.
    expect(pickCityPride(["Faridabad"])?.hero).toBeNull();
    expect(pickCityPride(["Faridabad"])?.host?.name).toBe("Raghav");
    expect(pickCityPride(["Faridabad"])?.host?.photo.src).toBe("/brand/raghav-photo.webp");
    expect(pickCityPride(["Faridabad"])?.store?.address).toMatch(/Sector 15, Faridabad/);
    expect(pickCityPride(["Faridabad"])?.store?.storePhotos?.length).toBe(4);
    expect(pickCityPride(["Ballabgarh"])?.store).toBeNull();
    expect(pickCityPride(["Ballabgarh"])?.hero).toBeNull();
    expect(pickCityPride(["Ballabgarh"])?.host).toBeNull();
    expect(pickCityPride(["Ballabgarh", "Faridabad"])?.host?.name).toBe("Raghav");
    const hero = { src: "/brand/x.webp", width: 1600, height: 700, alt: "X" };
    const registry: CityPrideEntry[] = [
      { city: "Alpha", places: [] },
      { city: "Bravo", hero, places: [] },
    ];
    expect(pickCityPride(["Alpha", "Bravo"], 6, registry)?.hero).toEqual(hero);
  });

  it("works with a new city added to the registry", () => {
    const registry: CityPrideEntry[] = [
      { city: "Palwal", places: [{ id: "p1", icon: "market", name: "Palwal market", line: "A line." }] },
    ];
    expect(pickCityPride(["Palwal"], 6, registry)?.places.map((x) => x.id)).toEqual(["p1"]);
  });
});

describe("mapsLink", () => {
  it("builds a Google Maps search link from the store's query or address", () => {
    expect(mapsLink({ address: "Shop 1, Sector 15, Faridabad" })).toBe(
      "https://www.google.com/maps/search/?api=1&query=Shop%201%2C%20Sector%2015%2C%20Faridabad",
    );
    expect(mapsLink({ address: "x", mapsQuery: "TMD Faridabad" })).toContain("query=TMD%20Faridabad");
  });
});

describe("joinCities", () => {
  it("joins names for a heading", () => {
    expect(joinCities(["A"])).toBe("A");
    expect(joinCities(["A", "B"])).toBe("A & B");
    expect(joinCities(["A", "B", "C"])).toBe("A, B & C");
  });

  it("never points at a picture file that is not in public/", () => {
    const files: string[] = [];
    for (const e of CITY_PRIDE) {
      if (e.hero) files.push(e.hero.src, ...(e.hero.small ? [e.hero.small.src] : []));
      if (e.host) files.push(e.host.photo.src);
      for (const ph of e.store?.storePhotos ?? []) files.push(ph.src, ...(ph.small ? [ph.small.src] : []));
      for (const p of e.places) if (p.image) files.push(p.image.src);
    }
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) expect(existsSync(join(process.cwd(), "public", f)), f).toBe(true);
  });
});
