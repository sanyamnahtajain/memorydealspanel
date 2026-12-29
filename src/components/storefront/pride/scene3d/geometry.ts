import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/**
 * Procedural-modelling helpers. Pieces that share a material are merged into
 * one geometry (one draw call), and get world-scale box-projected UVs so a
 * texture keeps the same size on a 1 m pillar and a 20 m wall.
 */

/** Place a geometry: scale, rotate (Y, then X), translate. Returns it. */
export function place(
  g: THREE.BufferGeometry,
  at: [number, number, number],
  opts: { rotY?: number; rotX?: number; scale?: [number, number, number] } = {},
): THREE.BufferGeometry {
  if (opts.scale) g.scale(...opts.scale);
  if (opts.rotX) g.rotateX(opts.rotX);
  if (opts.rotY) g.rotateY(opts.rotY);
  g.translate(...at);
  return g;
}

/** Merge geometries (indexed or not) into one non-indexed geometry with box-projected UVs. */
export function mergeProjected(parts: THREE.BufferGeometry[], uvScale = 0.25): THREE.BufferGeometry {
  const flat = parts.map((g) => {
    const n = g.index ? g.toNonIndexed() : g;
    // Keep only the attributes every part has, so the merge never fails.
    for (const name of Object.keys(n.attributes)) {
      if (name !== "position" && name !== "normal" && name !== "uv") n.deleteAttribute(name);
    }
    if (!n.attributes.normal) n.computeVertexNormals();
    if (!n.attributes.uv) n.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(n.attributes.position.count * 2), 2));
    n.clearGroups();
    return n;
  });
  const merged = mergeGeometries(flat, false);
  if (!merged) throw new Error("mergeGeometries failed");
  boxProjectUVs(merged, uvScale);
  merged.computeBoundingSphere();
  return merged;
}

/** UVs from world position, picking the plane by the dominant normal axis. */
export function boxProjectUVs(g: THREE.BufferGeometry, scale: number): void {
  const pos = g.attributes.position as THREE.BufferAttribute;
  const nor = g.attributes.normal as THREE.BufferAttribute;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const ax = Math.abs(nor.getX(i)), ay = Math.abs(nor.getY(i)), az = Math.abs(nor.getZ(i));
    let u: number, v: number;
    if (ay >= ax && ay >= az) { u = x; v = z; }
    else if (ax >= az) { u = z; v = y; }
    else { u = x; v = y; }
    uv[i * 2] = u * scale;
    uv[i * 2 + 1] = v * scale;
  }
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
}

/** Outline of a pointed (Mughal) or round arch opening, base at y=0. */
function archPath(path: THREE.Path | THREE.Shape, cx: number, w: number, h: number, pointed: boolean) {
  const r = w / 2;
  const spring = h - (pointed ? r * 1.15 : r);
  path.moveTo(cx - r, 0);
  path.lineTo(cx - r, spring);
  if (pointed) {
    // Two arcs meeting at a point: the classic four-centred look, simplified.
    path.quadraticCurveTo(cx - r, spring + r * 0.95, cx, h);
    path.quadraticCurveTo(cx + r, spring + r * 0.95, cx + r, spring);
  } else {
    path.absarc(cx, spring, r, Math.PI, 0, true);
  }
  path.lineTo(cx + r, 0);
  path.lineTo(cx - r, 0);
}

/**
 * A wall pierced by `n` arches, extruded `depth`, lying in the XY plane with
 * its bottom-left at the origin. Arch openings start at `sill`.
 */
export function arcadeWall(width: number, height: number, depth: number, n: number, opts: { archW: number; archH: number; sill?: number; pointed?: boolean }) {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.lineTo(width, 0);
  s.lineTo(width, height);
  s.lineTo(0, height);
  s.lineTo(0, 0);
  const sill = opts.sill ?? 0;
  const step = width / n;
  for (let i = 0; i < n; i++) {
    const hole = new THREE.Path();
    archPath(hole, step * (i + 0.5), opts.archW, opts.archH, opts.pointed ?? true);
    hole.getPoints(); // ensure curves are generated
    // Lift the arch to the sill height.
    const pts = hole.getPoints(10).map((p) => new THREE.Vector2(p.x, p.y + sill));
    s.holes.push(new THREE.Path(pts));
  }
  return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 10 });
}

/** A solid arch-topped gateway slab (the opening is a hole), XY plane. */
export function gatewaySlab(width: number, height: number, depth: number, openW: number, openH: number) {
  return arcadeWall(width, height, depth, 1, { archW: openW, archH: openH, pointed: true });
}

/** Dome with a lotus-ish bulge + finial, base at y=0. */
export function domeGeometry(radius: number, segments = 18): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  const steps = 14;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    // Onion profile: bulges past the drum, then tapers to a point.
    const a = t * Math.PI * 0.62;
    const r = radius * (Math.sin(a + 0.35) * 1.05) * (1 - t * t * 0.95);
    pts.push(new THREE.Vector2(Math.max(0.001, r), t * radius * 1.45));
  }
  const dome = new THREE.LatheGeometry(pts, segments);
  const finial = new THREE.ConeGeometry(radius * 0.08, radius * 0.7, 8);
  finial.translate(0, radius * 1.45 + radius * 0.3, 0);
  const knob = new THREE.SphereGeometry(radius * 0.1, 8, 6);
  knob.translate(0, radius * 1.5, 0);
  return mergeProjected([dome, finial, knob], 1);
}

/** A chhatri: four pillars, an eave slab and a dome. Base at y=0. */
export function chhatri(size: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const h = size * 1.3;
  const o = size * 0.42;
  for (const [x, z] of [[-o, -o], [o, -o], [-o, o], [o, o]] as const) {
    parts.push(place(new THREE.CylinderGeometry(size * 0.06, size * 0.07, h, 8), [x, h / 2, z]));
  }
  parts.push(place(new THREE.BoxGeometry(size * 1.25, size * 0.08, size * 1.25), [0, h, 0]));
  parts.push(place(new THREE.BoxGeometry(size * 1.0, size * 0.16, size * 1.0), [0, h + size * 0.12, 0]));
  const dome = domeGeometry(size * 0.48);
  dome.translate(0, h + size * 0.2, 0);
  parts.push(dome);
  return mergeProjected(parts, 0.5);
}
