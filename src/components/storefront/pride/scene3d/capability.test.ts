import { describe, expect, it } from "vitest";

import { chooseSceneMode, sceneBudget } from "./capability";
import { fbm2, ridged2, seededRandom, valueNoise2 } from "./noise";

const good = { webgl: true, reducedMotion: false, saveData: false, deviceMemory: 8, cores: 8 };

describe("chooseSceneMode", () => {
  it("runs the live scene at high quality on a capable device", () => {
    expect(chooseSceneMode(good)).toEqual({ kind: "live", tier: "high", maxDpr: 1.5 });
  });
  it("shows the poster without WebGL, with reduced motion, or on Save-Data", () => {
    expect(chooseSceneMode({ ...good, webgl: false })).toEqual({ kind: "poster", reason: "no-webgl" });
    expect(chooseSceneMode({ ...good, reducedMotion: true })).toEqual({ kind: "poster", reason: "reduced-motion" });
    expect(chooseSceneMode({ ...good, saveData: true })).toEqual({ kind: "poster", reason: "save-data" });
  });
  it("shows the poster on low-end phones (<=2 GB or <=2 cores)", () => {
    expect(chooseSceneMode({ ...good, deviceMemory: 2 })).toMatchObject({ kind: "poster", reason: "low-end" });
    expect(chooseSceneMode({ ...good, cores: 2 })).toMatchObject({ kind: "poster", reason: "low-end" });
  });
  it("uses the low tier (DPR 1) on modest devices and when deviceMemory is unknown but cores are few", () => {
    expect(chooseSceneMode({ ...good, deviceMemory: 4 })).toEqual({ kind: "live", tier: "low", maxDpr: 1 });
    expect(chooseSceneMode({ ...good, deviceMemory: undefined, cores: 4 })).toEqual({ kind: "live", tier: "low", maxDpr: 1 });
  });
  it("treats unknown signals (Safari has no deviceMemory) as capable", () => {
    expect(chooseSceneMode({ ...good, deviceMemory: undefined, cores: undefined })).toEqual({ kind: "live", tier: "high", maxDpr: 1.5 });
  });
  it("keeps the low tier's particle and instance budgets below the high tier's", () => {
    const hi = sceneBudget("high");
    const lo = sceneBudget("low");
    for (const k of ["lanterns", "fireflies", "smoke", "cars", "birds", "trees"] as const) expect(lo[k]).toBeLessThan(hi[k]);
    expect(lo.shadowMap).toBeLessThanOrEqual(1024);
  });
});

describe("noise", () => {
  it("is deterministic and in range", () => {
    const a = seededRandom(7);
    const b = seededRandom(7);
    for (let i = 0; i < 100; i++) {
      const x = a();
      expect(x).toBe(b());
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
    for (let i = 0; i < 200; i++) {
      const x = i * 0.37, y = i * 0.91;
      for (const v of [valueNoise2(x, y), fbm2(x, y), ridged2(x, y)]) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      }
    }
    expect(fbm2(3.3, 4.4, 5, 2)).toBe(fbm2(3.3, 4.4, 5, 2));
  });
  it("is continuous (no jumps between neighbouring samples)", () => {
    for (let i = 0; i < 100; i++) {
      const x = i * 0.13;
      expect(Math.abs(valueNoise2(x, 1.5) - valueNoise2(x + 0.001, 1.5))).toBeLessThan(0.01);
    }
  });
});
