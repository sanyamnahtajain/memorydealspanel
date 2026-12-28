/**
 * Typo- and spacing-tolerant search (owner request, 28 Dec: "spelling galat
 * ho ya space na ho, tab bhi sahi product mile").
 *
 * When a search finds nothing, the query is corrected against the words the
 * catalogue actually uses (product names, brands, SKUs, categories), and the
 * search runs again with the corrected words:
 *
 *   "powerbank"  → "power bank"     (split into two known words)
 *   "air pods"   → "airpods"        (two words that are one known word)
 *   "chargr"     → "charger"        (one letter off)
 *   "ambrnae"    → "ambrane"        (two letters swapped)
 *
 * Pure and isomorphic. The vocabulary is built once per search-index build
 * (src/server/storefront/search-index.ts), so a correction costs a few
 * milliseconds even with a large catalogue: candidates are only compared
 * against words of a similar length, bucketed by first letter.
 */

export interface Vocabulary {
  /** word → how many catalogue entries use it (picks the likelier word). */
  counts: Map<string, number>;
  /** first letter → words, for a cheap candidate list. */
  byFirst: Map<string, string[]>;
}

const WORD = /[a-z0-9]+/g;
const MIN_LEN = 3;

export function buildVocabulary(texts: Iterable<string>): Vocabulary {
  const counts = new Map<string, number>();
  for (const t of texts) {
    for (const w of t.toLowerCase().match(WORD) ?? []) {
      if (w.length < MIN_LEN) continue;
      counts.set(w, (counts.get(w) ?? 0) + 1);
    }
  }
  const byFirst = new Map<string, string[]>();
  for (const w of counts.keys()) {
    const k = w[0];
    const list = byFirst.get(k);
    if (list) list.push(w);
    else byFirst.set(k, [w]);
  }
  return { counts, byFirst };
}

/** Damerau–Levenshtein (adjacent swaps count as one), capped for speed. */
export function editDistance(a: string, b: string, cap = 3): number {
  if (Math.abs(a.length - b.length) > cap) return cap + 1;
  const prev2: number[] = new Array(b.length + 1).fill(0);
  let prev: number[] = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur: number[] = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      cur[j] = v;
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > cap) return cap + 1;
    for (let j = 0; j <= b.length; j++) prev2[j] = prev[j];
    prev = cur;
  }
  return prev[b.length];
}

/** How many mistakes a word of this length may carry. */
function allowance(len: number): number {
  if (len < 4) return 0;
  if (len < 8) return 1;
  return 2;
}

function bestNear(word: string, v: Vocabulary): string | null {
  const max = allowance(word.length);
  if (max === 0) return null;
  // Typos are rarely in the first letter, so only same-first-letter words are
  // compared — that keeps a correction cheap on a big catalogue.
  const pools = [v.byFirst.get(word[0]) ?? []];
  let best: { w: string; d: number; n: number } | null = null;
  for (const pool of pools) {
    for (const cand of pool) {
      if (Math.abs(cand.length - word.length) > max) continue;
      const d = editDistance(word, cand, max);
      if (d > max) continue;
      const n = v.counts.get(cand) ?? 0;
      if (!best || d < best.d || (d === best.d && n > best.n)) best = { w: cand, d, n };
    }
  }
  return best?.w ?? null;
}

/** "powerbank" → "power bank" when both halves are catalogue words. */
function splitKnown(word: string, v: Vocabulary): string | null {
  let best: { s: string; n: number } | null = null;
  for (let i = MIN_LEN; i <= word.length - MIN_LEN; i++) {
    const a = word.slice(0, i);
    const b = word.slice(i);
    const na = v.counts.get(a);
    const nb = v.counts.get(b);
    if (na && nb) {
      const n = Math.min(na, nb);
      if (!best || n > best.n) best = { s: `${a} ${b}`, n };
    }
  }
  return best?.s ?? null;
}

/**
 * The corrected query, or null when nothing would change. Words the
 * catalogue already uses are kept as they are.
 */
export function correctQuery(raw: string, v: Vocabulary): string | null {
  const words = raw.toLowerCase().match(WORD) ?? [];
  if (words.length === 0) return null;
  const out: string[] = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const next = words[i + 1];
    // "air pods" → "airpods"
    if (next && !v.counts.has(w) && v.counts.has(w + next)) {
      out.push(w + next);
      i++;
      continue;
    }
    if (v.counts.has(w) || w.length < MIN_LEN || /^\d+$/.test(w)) {
      out.push(w);
      continue;
    }
    out.push(splitKnown(w, v) ?? bestNear(w, v) ?? w);
  }
  const corrected = out.join(" ");
  return corrected === words.join(" ") ? null : corrected;
}
