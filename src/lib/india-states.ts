/**
 * Indian states and union territories for the "We deliver across India"
 * infographic: one canonical name per state, forgiving matching of what shops
 * type ("UP", "New Delhi", "orissa", "J&K"), GST state codes, and a TILE-GRID
 * layout — every state a same-size tile placed roughly where it lies.
 *
 * Why a tile grid and not an outline map: it draws no borders at all, so it
 * cannot misstate India's boundary, needs no third-party map data, and gives
 * every state (Delhi, Goa, Sikkim…) a tile big enough to tap on a phone.
 */

import { INDIAN_STATES } from "@/lib/shipping";
import { GST_STATE_CODES } from "@/lib/gstin";

export type IndianState = (typeof INDIAN_STATES)[number];

/** Short label on each tile. */
export const STATE_CODE: Record<IndianState, string> = {
  "Andaman and Nicobar Islands": "AN",
  "Andhra Pradesh": "AP",
  "Arunachal Pradesh": "AR",
  Assam: "AS",
  Bihar: "BR",
  Chandigarh: "CH",
  Chhattisgarh: "CG",
  "Dadra and Nagar Haveli and Daman and Diu": "DD",
  Delhi: "DL",
  Goa: "GA",
  Gujarat: "GJ",
  Haryana: "HR",
  "Himachal Pradesh": "HP",
  "Jammu and Kashmir": "JK",
  Jharkhand: "JH",
  Karnataka: "KA",
  Kerala: "KL",
  Ladakh: "LA",
  Lakshadweep: "LD",
  "Madhya Pradesh": "MP",
  Maharashtra: "MH",
  Manipur: "MN",
  Meghalaya: "ML",
  Mizoram: "MZ",
  Nagaland: "NL",
  Odisha: "OD",
  Puducherry: "PY",
  Punjab: "PB",
  Rajasthan: "RJ",
  Sikkim: "SK",
  "Tamil Nadu": "TN",
  Telangana: "TS",
  Tripura: "TR",
  "Uttar Pradesh": "UP",
  Uttarakhand: "UK",
  "West Bengal": "WB",
};

/**
 * Tile grid (column, row), 10 columns × 9 rows. Approximate geography, north
 * at the top; a schematic, not a map.
 */
export const STATE_TILE: Record<IndianState, [number, number]> = {
  "Jammu and Kashmir": [2, 0],
  Ladakh: [3, 0],
  Punjab: [1, 1],
  "Himachal Pradesh": [2, 1],
  Chandigarh: [3, 1],
  Uttarakhand: [4, 1],
  Rajasthan: [0, 2],
  Haryana: [1, 2],
  Delhi: [2, 2],
  "Uttar Pradesh": [3, 2],
  Bihar: [4, 2],
  Sikkim: [6, 2],
  "Arunachal Pradesh": [8, 2],
  Gujarat: [0, 3],
  "Madhya Pradesh": [1, 3],
  Chhattisgarh: [2, 3],
  Jharkhand: [3, 3],
  "West Bengal": [4, 3],
  Meghalaya: [5, 3],
  Assam: [6, 3],
  Nagaland: [7, 3],
  "Dadra and Nagar Haveli and Daman and Diu": [0, 4],
  Maharashtra: [1, 4],
  Telangana: [2, 4],
  Odisha: [3, 4],
  Tripura: [5, 4],
  Mizoram: [6, 4],
  Manipur: [7, 4],
  Goa: [1, 5],
  Karnataka: [2, 5],
  "Andhra Pradesh": [3, 5],
  Kerala: [2, 6],
  "Tamil Nadu": [3, 6],
  Puducherry: [4, 6],
  Lakshadweep: [0, 7],
  "Andaman and Nicobar Islands": [6, 7],
};

export const TILE_COLS = 9;
export const TILE_ROWS = 8;

function key(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z]/g, "");
}

/** Other names people type → canonical state. Keys are normalised by key(). */
const ALIASES: Record<string, IndianState> = {
  newdelhi: "Delhi",
  nctofdelhi: "Delhi",
  nctdelhi: "Delhi",
  delhincr: "Delhi",
  up: "Uttar Pradesh",
  uttarpardesh: "Uttar Pradesh",
  mp: "Madhya Pradesh",
  madhyapardesh: "Madhya Pradesh",
  hp: "Himachal Pradesh",
  himachal: "Himachal Pradesh",
  ap: "Andhra Pradesh",
  andhra: "Andhra Pradesh",
  orissa: "Odisha",
  uttaranchal: "Uttarakhand",
  pondicherry: "Puducherry",
  jandk: "Jammu and Kashmir",
  jk: "Jammu and Kashmir",
  jammu: "Jammu and Kashmir",
  kashmir: "Jammu and Kashmir",
  jammukashmir: "Jammu and Kashmir",
  tamilnadu: "Tamil Nadu",
  tn: "Tamil Nadu",
  wb: "West Bengal",
  bengal: "West Bengal",
  telengana: "Telangana",
  chattisgarh: "Chhattisgarh",
  chhatisgarh: "Chhattisgarh",
  damananddiu: "Dadra and Nagar Haveli and Daman and Diu",
  dadraandnagarhaveli: "Dadra and Nagar Haveli and Daman and Diu",
  andamanandnicobar: "Andaman and Nicobar Islands",
  andaman: "Andaman and Nicobar Islands",
  hr: "Haryana",
  pb: "Punjab",
  rj: "Rajasthan",
  gj: "Gujarat",
  mh: "Maharashtra",
  ka: "Karnataka",
  kl: "Kerala",
  br: "Bihar",
  uk: "Uttarakhand",
  dl: "Delhi",
};

const CANONICAL = new Map<string, IndianState>(INDIAN_STATES.map((s) => [key(s), s]));

/** What a shop typed → the canonical state name, or null when it isn't one. */
export function normalizeState(raw: unknown): IndianState | null {
  if (typeof raw !== "string") return null;
  const k = key(raw.replace(/\bstate\b/gi, ""));
  if (!k) return null;
  return CANONICAL.get(k) ?? ALIASES[k] ?? null;
}

/** A 2-digit GST state code ("06") → the canonical state, or null. */
export function stateFromGstCode(code: unknown): IndianState | null {
  if (typeof code !== "string" || !/^\d{2}$/.test(code)) return null;
  if (code === "28") return "Andhra Pradesh"; // pre-2014 code, same state
  if (code === "25") return "Dadra and Nagar Haveli and Daman and Diu"; // merged in 2020
  return normalizeState(GST_STATE_CODES[code]);
}

/** "faridabad " / "FARIDABAD" → "Faridabad". */
export function tidyCity(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const c = raw.trim().replace(/\s+/g, " ");
  if (c.length < 2 || c.length > 40 || !/[a-z]/i.test(c)) return null;
  return c
    .toLowerCase()
    .replace(/\b[a-z]/g, (m) => m.toUpperCase());
}
