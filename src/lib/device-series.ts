/**
 * Series inside a brand — "S series", "A series", "iPhone 15", "Redmi Note" —
 * so a brand with 100+ models reads as a handful of labelled sections with
 * jump buttons instead of one long wall (model picker, Dec 2026).
 *
 * Derived from the model NAME alone, so new models land in the right section
 * with no admin work. Pure: no server imports.
 */

import { brandFamilyLabel, brandWords, compareModelNames } from "./device-brands";

export interface ModelSeries {
  /** Stable key within a brand ("s", "15", "note"). */
  key: string;
  /** Short label for a jump button ("S", "15", "Note"). */
  short: string;
  /** Section heading ("Galaxy S series", "iPhone 15", "Redmi Note"). */
  label: string;
  /** Numbered generations ("iPhone 15") — sections sort newest first. */
  generation: number | null;
  /** This model's own number (S23 → 23) — models sort newest first. */
  number: number | null;
}

const SERIES_WORDS = new Set(["nord", "narzo"]);

const title = (w: string) => (w.length <= 2 ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1));

/** Word after which the series starts, per brand ("galaxy", "iphone", …). */
function familyPrefix(brand: string): string {
  return brand === "Samsung" ? "Galaxy " : "";
}

export function modelSeries(name: string, brand: string): ModelSeries {
  const tokens = name.toLowerCase().replace(/[^a-z0-9+]+/g, " ").trim().split(" ").filter(Boolean);
  // Brand words lead the name; sub-brands that ARE series ("Nord", "Narzo") stay.
  const skip = new Set(
    [...brandWords(brand), "galaxy", "iphone", "pixel", "moto"].filter((w) => !SERIES_WORDS.has(w)),
  );
  let i = 0;
  while (i < tokens.length - 1 && skip.has(tokens[i])) i += 1;
  const t = tokens[i] ?? "";
  const family = brandFamilyLabel(brand);
  const own = /\d+/.exec(tokens.slice(i).join(" "));
  const number = own ? Number(own[0]) : null;

  // Watch sizes: "44MM SQUARE" → Square.
  if (/^\d+mm$/.test(t)) {
    const shape = tokens[i + 1] ?? "other";
    return { key: shape, short: title(shape), label: title(shape), generation: null, number };
  }
  // "S23", "A55", "Y28", "G05" → the letter family.
  const lettered = /^([a-z]{1,2})\d/.exec(t);
  if (lettered) {
    const L = lettered[1].toUpperCase();
    return { key: L.toLowerCase(), short: L, label: `${familyPrefix(brand)}${L} series`, generation: null, number };
  }
  // "15", "8a", "11R" → a numbered generation ("iPhone 15", "Pixel 8").
  const numbered = /^(\d+)/.exec(t);
  if (numbered) {
    const n = Number(numbered[1]);
    return { key: String(n), short: String(n), label: `${family} ${n}`, generation: n, number };
  }
  // "Note", "Nord", "Reno", "Z" (Fold/Flip), "X"/"XR"/"XS".
  if (/^[a-z]+$/.test(t)) {
    const isApple = brand === "Apple" && /^x[rs]?$/.test(t);
    const key = isApple ? "x" : t;
    const short = isApple ? "X" : title(t);
    const label = isApple
      ? "iPhone X"
      : t.length === 1
        ? `${familyPrefix(brand)}${short} series`
        : `${family === brand ? brand : family} ${short}`;
    return { key, short, label, generation: null, number };
  }
  return { key: "other", short: "Other", label: "Other models", generation: null, number };
}

export interface SeriesSection<T> {
  series: ModelSeries;
  models: T[];
}

/**
 * Group one brand's models (already in display order) into series sections.
 * Numbered generations come newest first; lettered/named series keep the
 * order of their first model (the admin's sort order); whichever of the two
 * kinds holds more models goes first; "Other" goes last.
 * Inside a section, newest first (S25 before S21), then natural name order
 * ("15", "15 Plus", "15 Pro", "15 Pro Max").
 */
export function groupBySeries<T extends { name: string; brand: string }>(models: readonly T[]): SeriesSection<T>[] {
  const byKey = new Map<string, SeriesSection<T> & { first: number }>();
  const num = new Map<T, number>();
  models.forEach((m, idx) => {
    const s = modelSeries(m.name, m.brand);
    num.set(m, s.number ?? -1);
    const hit = byKey.get(s.key);
    if (hit) hit.models.push(m);
    else byKey.set(s.key, { series: s, models: [m], first: idx });
  });
  const sections = [...byKey.values()];
  // Whichever kind holds more models leads: Apple opens on iPhone 17 (its
  // X/SE are old), Realme on GT/Narzo/C (its numbered line is smaller).
  let numbered = 0;
  for (const s of sections) if (s.series.generation !== null) numbered += s.models.length;
  const generationsFirst = numbered * 2 > models.length;
  sections.sort((a, b) => {
    const ao = a.series.key === "other" ? 1 : 0;
    const bo = b.series.key === "other" ? 1 : 0;
    if (ao !== bo) return ao - bo;
    const ag = a.series.generation;
    const bg = b.series.generation;
    if (ag !== null && bg !== null) return bg - ag;
    if (ag !== null) return generationsFirst ? -1 : 1;
    if (bg !== null) return generationsFirst ? 1 : -1;
    return a.first - b.first;
  });
  for (const s of sections) {
    s.models.sort((x, y) => num.get(y)! - num.get(x)! || compareModelNames(x.name, y.name));
  }
  return sections.map(({ series, models: ms }) => ({ series, models: ms }));
}

/** Sections are worth showing only for a long, varied list. */
export function shouldShowSeries(sections: readonly SeriesSection<unknown>[], total: number): boolean {
  return total > 10 && sections.length >= 2;
}
