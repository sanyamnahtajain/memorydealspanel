/**
 * Whether this device should run the live 3D scene, and at what quality.
 * Pure (inputs are passed in) so it is unit-tested; the client wrapper reads
 * the real browser signals and calls it once.
 */

export interface DeviceSignals {
  webgl: boolean;
  reducedMotion: boolean;
  saveData: boolean;
  /** navigator.deviceMemory in GB (Chrome/Android only; undefined elsewhere). */
  deviceMemory?: number;
  /** navigator.hardwareConcurrency (logical cores). */
  cores?: number;
}

export type SceneMode =
  /** Poster image only. */
  | { kind: "poster"; reason: "no-webgl" | "reduced-motion" | "save-data" | "low-end" }
  /** Live scene. `low` = DPR 1, fewer particles, no shadows softening. */
  | { kind: "live"; tier: "low" | "high"; maxDpr: number };

export function chooseSceneMode(s: DeviceSignals): SceneMode {
  if (!s.webgl) return { kind: "poster", reason: "no-webgl" };
  if (s.reducedMotion) return { kind: "poster", reason: "reduced-motion" };
  if (s.saveData) return { kind: "poster", reason: "save-data" };
  if ((s.deviceMemory !== undefined && s.deviceMemory <= 2) || (s.cores !== undefined && s.cores <= 2)) {
    return { kind: "poster", reason: "low-end" };
  }
  const modest = (s.deviceMemory !== undefined && s.deviceMemory <= 4) || (s.cores !== undefined && s.cores <= 4);
  return modest ? { kind: "live", tier: "low", maxDpr: 1 } : { kind: "live", tier: "high", maxDpr: 1.5 };
}

/** Particle / instance budgets per tier (kept here so tests pin them). */
export function sceneBudget(tier: "low" | "high") {
  return tier === "high"
    ? { lanterns: 140, fireflies: 160, smoke: 90, cars: 56, birds: 14, trees: 150, shadowMap: 1024 }
    : { lanterns: 70, fireflies: 70, smoke: 45, cars: 32, birds: 8, trees: 90, shadowMap: 1024 };
}
