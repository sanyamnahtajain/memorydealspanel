import * as THREE from "three";

import { fbm2, seededRandom, valueNoise2 } from "./noise";

/**
 * Procedural PBR texture sets (albedo + normal + roughness), drawn into canvases
 * at runtime. Nothing is downloaded, so there is no asset licence and no extra
 * request; a 256² set costs a few ms once.
 */

export interface PbrSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

type Rgb = [number, number, number];
type Field = (u: number, v: number) => { h: number; c: Rgb; r: number };

function canvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const ctx = c.getContext("2d", { willReadFrequently: false });
  if (!ctx) throw new Error("2D canvas unavailable");
  return [c, ctx];
}

function toTexture(c: HTMLCanvasElement, srgb: boolean, repeat: number): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = 4;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.needsUpdate = true;
  return t;
}

/** Bake a field into albedo / normal (Sobel on height) / roughness canvases. */
function bake(field: Field, size: number, repeat: number, normalStrength: number): PbrSet {
  const heights = new Float32Array(size * size);
  const [cc, cx] = canvas(size);
  const [rc, rx] = canvas(size);
  const albedo = cx.createImageData(size, size);
  const rough = rx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const s = field(x / size, y / size);
      heights[i] = s.h;
      albedo.data[i * 4] = s.c[0];
      albedo.data[i * 4 + 1] = s.c[1];
      albedo.data[i * 4 + 2] = s.c[2];
      albedo.data[i * 4 + 3] = 255;
      const r = Math.max(0, Math.min(255, s.r * 255));
      rough.data[i * 4] = rough.data[i * 4 + 1] = rough.data[i * 4 + 2] = r;
      rough.data[i * 4 + 3] = 255;
    }
  }
  cx.putImageData(albedo, 0, 0);
  rx.putImageData(rough, 0, 0);

  const [nc, nx] = canvas(size);
  const normal = nx.createImageData(size, size);
  const at = (x: number, y: number) => heights[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * normalStrength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * normalStrength;
      const len = Math.hypot(dx, dy, 1);
      const i = (y * size + x) * 4;
      normal.data[i] = ((-dx / len) * 0.5 + 0.5) * 255;
      normal.data[i + 1] = ((dy / len) * 0.5 + 0.5) * 255;
      normal.data[i + 2] = ((1 / len) * 0.5 + 0.5) * 255;
      normal.data[i + 3] = 255;
    }
  }
  nx.putImageData(normal, 0, 0);

  return {
    map: toTexture(cc, true, repeat),
    normalMap: toTexture(nc, false, repeat),
    roughnessMap: toTexture(rc, false, repeat),
  };
}

const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** Mughal-era red/buff sandstone ashlar: coursed blocks, worn mortar, grain. */
export function sandstone(size = 256, repeat = 2): PbrSet {
  const rows = 14;
  const light: Rgb = [226, 178, 128];
  const dark: Rgb = [190, 126, 82];
  const mortar: Rgb = [150, 118, 88];
  return bake((u, v) => {
    const row = Math.floor(v * rows);
    const offset = row % 2 ? 0.5 / 4 : 0;
    const bu = (u * 4 + offset) % 1;
    const bv = (v * rows) % 1;
    const joint = Math.min(bu, 1 - bu, bv * 0.4, (1 - bv) * 0.4);
    const inJoint = joint < 0.025;
    const block = valueNoise2(Math.floor(u * 4 + offset), row, 7);
    const grain = fbm2(u * 24, v * 24, 4, 3);
    const stain = fbm2(u * 3, v * 3, 3, 11);
    const base = mix(mix(light, dark, block * 0.6 + stain * 0.4), [236, 196, 146], grain * 0.25);
    return {
      h: inJoint ? 0 : 0.6 + grain * 0.4,
      c: inJoint ? mortar : base,
      r: inJoint ? 0.95 : 0.72 + grain * 0.2,
    };
  }, size, repeat, 1.6);
}

/** Weathered concrete for viaduct, roads and towers. */
export function concrete(size = 256, repeat = 3): PbrSet {
  return bake((u, v) => {
    const n = fbm2(u * 10, v * 10, 5, 21);
    const pores = valueNoise2(u * 90, v * 90, 5) > 0.93 ? -0.4 : 0;
    const streak = fbm2(u * 2, v * 14, 3, 9) * 0.25;
    const g = 128 + n * 60 - streak * 40;
    return { h: n + pores, c: [g, g * 0.99, g * 0.97], r: 0.85 + n * 0.12 };
  }, size, repeat, 2.5);
}

/** Brushed, slightly rusty steel for factories, cranes and chimneys. */
export function brushedMetal(size = 256, repeat = 2): PbrSet {
  const rnd = seededRandom(5);
  const lines = Array.from({ length: size }, () => rnd());
  return bake((u, v) => {
    const brush = lines[Math.floor(v * size) % size] * 0.5 + fbm2(u * 40, v * 2, 3, 13) * 0.5;
    const rust = Math.max(0, fbm2(u * 5, v * 5, 4, 41) - 0.62) * 2.6;
    const steel: Rgb = [150, 156, 164];
    const c = mix(mix(steel, [118, 124, 132], brush), [128, 72, 44], Math.min(1, rust));
    return { h: brush * 0.3 + rust * 0.4, c, r: 0.32 + brush * 0.18 + rust * 0.5 };
  }, size, repeat, 1.5);
}

/** Fine asphalt for roads (dark, slightly sparkly). */
export function asphalt(size = 256, repeat = 8): PbrSet {
  return bake((u, v) => {
    const n = fbm2(u * 30, v * 30, 4, 61);
    const chip = valueNoise2(u * 140, v * 140, 3) > 0.9 ? 18 : 0;
    const g = 46 + n * 22 + chip;
    return { h: n, c: [g, g, g * 1.04], r: 0.78 + n * 0.15 };
  }, size, repeat, 1.2);
}

/** Dry Haryana earth with grass patches, for the open ground. */
export function earth(size = 256, repeat = 14): PbrSet {
  const grass: Rgb = [92, 112, 58];
  const dry: Rgb = [150, 128, 86];
  const soil: Rgb = [112, 86, 60];
  return bake((u, v) => {
    const patch = fbm2(u * 4, v * 4, 4, 71);
    const blade = fbm2(u * 60, v * 60, 3, 73);
    const g = mix(mix(soil, dry, patch), grass, Math.max(0, Math.min(1, (patch - 0.45) * 3)));
    return { h: blade * 0.6 + patch * 0.4, c: mix(g, [g[0] * 1.15, g[1] * 1.15, g[2] * 1.1], blade * 0.5), r: 0.92 };
  }, size, repeat, 1.6);
}
