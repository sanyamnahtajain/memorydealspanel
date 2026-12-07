/**
 * Phone brands for the per-model picker (tempered glass, camera glass, …).
 *
 * The bug this fixes (owner, via a customer, Dec 2026): the picker listed
 * models A–Z by brand, so with nothing typed a buyer saw only Apple — even
 * on a SAMSUNG camera glass. Brands are now first-class:
 *  - `canonicalBrand` folds the master list's spellings ("APPLE", "Apple",
 *    "IPHONE X") into one label, so grouping and filtering never split;
 *  - `inferProductBrands` reads a product's own name/brand ("AR+AF CAMERA
 *    RING SAMSUNG" → Samsung) so its picker opens on the right brand.
 *
 * Pure: no server imports. Word-boundary matching only ("mi" never matches
 * inside "premium").
 */

/**
 * Canonical label → words that mean it (lowercase, matched as whole words).
 * ORDER IS THE DISPLAY ORDER of brand buttons and of an unfiltered list:
 * roughly what Indian phone shops sell most, so "All" never opens on a wall
 * of one brand. (Never alphabetical — that put Apple first for everyone.)
 */
const BRAND_WORDS: ReadonlyArray<readonly [string, readonly string[]]> = [
  ["Samsung", ["samsung", "galaxy"]],
  ["Apple", ["apple", "iphone", "ipad", "iphone x"]],
  ["Vivo", ["vivo"]],
  ["Oppo", ["oppo"]],
  ["Realme", ["realme", "narzo"]],
  ["Redmi", ["redmi"]],
  ["Xiaomi", ["xiaomi", "mi"]],
  ["Poco", ["poco"]],
  ["OnePlus", ["oneplus", "one plus", "nord"]],
  ["iQOO", ["iqoo"]],
  ["Motorola", ["motorola", "moto"]],
  ["Nothing", ["nothing", "cmf"]],
  ["Google", ["google", "pixel"]],
  ["Infinix", ["infinix"]],
  ["Tecno", ["tecno"]],
  ["Honor", ["honor"]],
  ["Nokia", ["nokia"]],
  ["Lava", ["lava"]],
  ["Micromax", ["micromax"]],
  ["Asus", ["asus", "rog"]],
  ["itel", ["itel"]],
  ["Smartwatch", ["watch", "smartwatch"]],
];

/** Label for models with no brand we can tell. Always listed last. */
export const OTHER_BRAND = "Other";

const ORDER = new Map(BRAND_WORDS.map(([label], i) => [label, i] as const));

/** Sort key for a brand label: known brands in shop order, then A–Z, "Other" last. */
export function brandRank(label: string): number {
  if (label === OTHER_BRAND) return Number.MAX_SAFE_INTEGER;
  return ORDER.get(label) ?? BRAND_WORDS.length;
}

export function compareBrands(a: string, b: string): number {
  return brandRank(a) - brandRank(b) || a.localeCompare(b);
}

const CANONICAL = new Map<string, string>();
for (const [label, words] of BRAND_WORDS) {
  CANONICAL.set(label.toLowerCase(), label);
  for (const w of words) CANONICAL.set(w, label);
}

/** "APPLE" / "apple" / "IPHONE X" → "Apple"; unknown labels pass through trimmed. */
export function canonicalBrand(label: string | null | undefined): string | null {
  const raw = (label ?? "").replace(/\s+/g, " ").trim();
  if (!raw) return null;
  return CANONICAL.get(raw.toLowerCase()) ?? raw;
}

function words(text: string): string {
  return ` ${text.toLowerCase().replace(/[^a-z0-9+]+/g, " ").trim()} `;
}

/**
 * Phone brands a product is FOR, in the order its name mentions them, read
 * from its own brand and name. Empty when it is generic ("5 in 1 UV Glass").
 */
export function inferProductBrands(product: {
  name: string;
  brand?: string | null;
}): string[] {
  const hay = words(`${product.brand ?? ""} ${product.name}`);
  const found: { label: string; at: number }[] = [];
  for (const [label, ws] of BRAND_WORDS) {
    let at = -1;
    for (const w of ws) {
      const i = hay.indexOf(` ${w} `);
      if (i >= 0 && (at < 0 || i < at)) at = i;
    }
    if (at >= 0) found.push({ label, at });
  }
  return found.sort((a, b) => a.at - b.at).map((f) => f.label);
}

/**
 * A model's brand, from its label or — when the label is missing — its name
 * ("38MM SQUARE" is a watch size). "Other" when nothing tells.
 */
export function modelBrand(model: { name: string; brandName: string | null }): string {
  return (
    canonicalBrand(model.brandName) ??
    inferProductBrands({ name: model.name })[0] ??
    (/^\d{2}\s?mm\b/i.test(model.name.trim()) ? "Smartwatch" : OTHER_BRAND)
  );
}

/** Lowercase words a model can be found by: its name, brand and the brand's aliases. */
export function modelSearchText(model: { name: string; brandName: string | null }): string {
  const brand = modelBrand(model);
  const aliases = BRAND_WORDS.find(([label]) => label === brand)?.[1] ?? [];
  return words(`${model.name} ${brand} ${aliases.join(" ")}`);
}

/** "Samsung s23" → ["samsung", "s23"]: every token must appear (any order). */
export function searchTokens(query: string): string[] {
  return words(query).trim().split(" ").filter(Boolean);
}

/* ------------------------------------------------------------------ */
/* Ranking — ONE implementation, used by the server search and by the */
/* picker on the device (which filters the whole list instantly).      */
/* ------------------------------------------------------------------ */

/** A model as pickers see it: canonical brand already resolved. */
export interface BrandedModel {
  id: string;
  name: string;
  brand: string;
}

const natural = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

/** Natural name order: "S9" before "S10". */
export function compareModelNames(a: string, b: string): number {
  return natural.compare(a, b);
}

/**
 * Default list order: brands in shop order, then the admin's sort order,
 * then natural name order.
 */
export function compareModelsDefault(
  a: { name: string; brand: string; sortOrder?: number },
  b: { name: string; brand: string; sortOrder?: number },
): number {
  return (
    compareBrands(a.brand, b.brand) ||
    (a.sortOrder ?? 0) - (b.sortOrder ?? 0) ||
    compareModelNames(a.name, b.name)
  );
}

/**
 * Filter + rank models that are ALREADY in default order.
 *
 *  - every typed word must appear in the name, brand or a brand alias
 *    ("samsung s23", "s23 galaxy");
 *  - `brand` keeps one brand;
 *  - name-prefix matches first, then a name word starting with the first
 *    typed word, then anything else; ties go to `preferBrands` (the brands
 *    the product is for), then the incoming order.
 */
export function rankModels<T extends BrandedModel>(
  models: readonly T[],
  opts: { query?: string; brand?: string | null; preferBrands?: readonly string[] } = {},
): T[] {
  const tokens = searchTokens(opts.query ?? "");
  const want = opts.brand ? (canonicalBrand(opts.brand) ?? "").toLowerCase() : null;
  const prefer = new Map((opts.preferBrands ?? []).map((b, i) => [b, i] as const));
  const q = tokens.join(" ");

  const hits: { m: T; r: number; i: number }[] = [];
  models.forEach((m, i) => {
    if (want && m.brand.toLowerCase() !== want) return;
    if (tokens.length === 0) return void hits.push({ m, r: 0, i });
    const hay = modelSearchText({ name: m.name, brandName: m.brand });
    if (!tokens.every((t) => hay.includes(t))) return;
    const name = searchTokens(m.name).join(" ");
    const r = name.startsWith(q) ? 0 : ` ${name}`.includes(` ${tokens[0]}`) ? 1 : 2;
    hits.push({ m, r, i });
  });
  const pr = (b: string) => prefer.get(b) ?? prefer.size;
  hits.sort((a, b) => a.r - b.r || pr(a.m.brand) - pr(b.m.brand) || a.i - b.i);
  return hits.map((h) => h.m);
}

/** Brand buttons: every brand present with its model count, shop order. */
export function summarizeBrands(models: readonly { brand: string }[]): { label: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const m of models) counts.set(m.brand, (counts.get(m.brand) ?? 0) + 1);
  return [...counts.entries()]
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => compareBrands(a.label, b.label));
}

/** What a brand's models are usually called ("iPhone 15", "Pixel 8"). */
export function brandFamilyLabel(brand: string): string {
  return brand === "Apple" ? "iPhone" : brand === "Google" ? "Pixel" : brand;
}

/** Lowercase words that name a brand (its label and aliases). */
export function brandWords(brand: string): readonly string[] {
  const entry = BRAND_WORDS.find(([label]) => label === brand);
  return entry ? [brand.toLowerCase(), ...entry[1]] : [brand.toLowerCase()];
}

/* ------------------------------------------------------------------ */
/* Model names — one spelling per model                                */
/* ------------------------------------------------------------------ */

const SUFFIX_WORDS = new Set(["pro", "max", "plus", "ultra", "air", "lite", "edge", "neo", "fold", "flip", "prime", "power", "play"]);

/**
 * Tidy a model name typed or pasted by an admin, so the list reads cleanly
 * and "IPHONE 11" / "Iphone 17 pro" never sit next to "iPhone 12":
 *  - iphone/ipad in any case → iPhone/iPad;
 *  - an ALL-CAPS name → title case, keeping codes upper ("GALAXY S26 ULTRA"
 *    → "Galaxy S26 Ultra", "IPHONE XR" → "iPhone XR", "5G", "FE");
 *  - otherwise only lowercase suffixes are fixed ("17 pro max" → "17 Pro
 *    Max"); deliberate casing ("iQOO", "Pixel 8a") is left alone.
 */
export function tidyModelName(name: string): string {
  const clean = name.replace(/\s+/g, " ").trim();
  const allCaps = /[A-Z]/.test(clean) && !/[a-z]/.test(clean);
  return clean
    .split(" ")
    .map((w) => {
      const lower = w.toLowerCase();
      if (lower === "iphone") return "iPhone";
      if (lower === "ipad") return "iPad";
      if (allCaps) {
        if (/\d/.test(w) || /^[A-Z]{1,2}\+?$/.test(w)) return w;
        return w[0] + w.slice(1).toLowerCase();
      }
      if (w === lower && SUFFIX_WORDS.has(lower)) return lower[0].toUpperCase() + lower.slice(1);
      return w;
    })
    .join(" ");
}

/** Duplicate key: two names with the same key are the same model. */
export function modelNameKey(name: string): string {
  return tidyModelName(name).toLowerCase();
}
