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
