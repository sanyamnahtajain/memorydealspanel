"use client";

import * as React from "react";
import * as THREE from "three";

import { arcadeWall, chhatri, domeGeometry, mergeProjected, place } from "./geometry";
import type { PbrSet } from "./textures";

/**
 * Raja Nahar Singh Palace, Ballabgarh — procedurally modelled: a plinth, a
 * two-storey arcaded sandstone block with pointed arches, eave (chhajja)
 * bands, crenellated parapets, corner chhatris and a central domed pavilion.
 * Interiors glow warm behind the arches at dusk (emissive -> bloom).
 */
export function Palace({ stone, position, rotationY = 0 }: { stone: PbrSet; position: [number, number, number]; rotationY?: number }) {
  const { shell, glow } = React.useMemo(() => buildPalace(), []);
  return (
    <group position={position} rotation-y={rotationY}>
      <mesh geometry={shell} castShadow receiveShadow>
        <meshStandardMaterial {...stone} normalScale={new THREE.Vector2(0.9, 0.9)} color="#f0d2b0" roughness={1} metalness={0} />
      </mesh>
      <mesh geometry={glow}>
        <meshStandardMaterial color="#2a160c" emissive="#ff9a44" emissiveIntensity={2.4} roughness={1} />
      </mesh>
    </group>
  );
}

function buildPalace() {
  const parts: THREE.BufferGeometry[] = [];
  const glowParts: THREE.BufferGeometry[] = [];

  // Plinth with steps.
  parts.push(place(new THREE.BoxGeometry(26, 1.4, 15), [0, 0.7, 0]));
  parts.push(place(new THREE.BoxGeometry(8, 0.5, 2.2), [0, 0.25, 8.4]));
  parts.push(place(new THREE.BoxGeometry(6, 0.5, 1.4), [0, 0.75, 8]));

  const storey = (w: number, d: number, h: number, y: number, nFront: number, nSide: number) => {
    const t = 0.7;
    const opts = { archW: (w / nFront) * 0.62, archH: h * 0.78, sill: 0.15, pointed: true };
    const sideOpts = { ...opts, archW: (d / nSide) * 0.62 };
    // Front (+z) and back (-z) arcades.
    parts.push(place(arcadeWall(w, h, t, nFront, opts), [-w / 2, y, d / 2 - t]));
    parts.push(place(arcadeWall(w, h, t, nFront, opts), [-w / 2, y, -d / 2]));
    // Sides (rotated about Y).
    parts.push(place(arcadeWall(d, h, t, nSide, sideOpts), [w / 2 - t, y, d / 2], { rotY: Math.PI / 2 }));
    parts.push(place(arcadeWall(d, h, t, nSide, sideOpts), [-w / 2, y, d / 2], { rotY: Math.PI / 2 }));
    // Floor slab + chhajja (projecting eave) + parapet with merlons.
    parts.push(place(new THREE.BoxGeometry(w + 0.2, 0.35, d + 0.2), [0, y + h + 0.17, 0]));
    parts.push(place(new THREE.BoxGeometry(w + 1.6, 0.14, d + 1.6), [0, y + h + 0.05, 0]));
    const py = y + h + 0.35;
    parts.push(place(new THREE.BoxGeometry(w, 0.45, 0.3), [0, py + 0.22, d / 2 - 0.15]));
    parts.push(place(new THREE.BoxGeometry(w, 0.45, 0.3), [0, py + 0.22, -d / 2 + 0.15]));
    parts.push(place(new THREE.BoxGeometry(0.3, 0.45, d), [w / 2 - 0.15, py + 0.22, 0]));
    parts.push(place(new THREE.BoxGeometry(0.3, 0.45, d), [-w / 2 + 0.15, py + 0.22, 0]));
    for (let x = -w / 2 + 0.4; x <= w / 2 - 0.4; x += 0.9) {
      parts.push(place(new THREE.BoxGeometry(0.42, 0.42, 0.3), [x, py + 0.66, d / 2 - 0.15]));
    }
    // Lit interior volume behind the arches.
    glowParts.push(place(new THREE.BoxGeometry(w - 1.6, h - 0.2, d - 1.6), [0, y + h / 2, 0]));
    return py + 0.45;
  };

  const top1 = storey(24, 13, 4.6, 1.4, 9, 5);
  const top2 = storey(15, 8.5, 3.8, top1, 6, 3);

  // Corner chhatris on the lower roof, and on the upper roof.
  for (const [x, z] of [[-11, 5.4], [11, 5.4], [-11, -5.4], [11, -5.4]] as const) {
    parts.push(place(chhatri(2.3), [x, top1, z]));
  }
  for (const [x, z] of [[-6.4, 3.3], [6.4, 3.3]] as const) {
    parts.push(place(chhatri(1.8), [x, top2, z]));
  }
  // Central pavilion: drum + big dome.
  parts.push(place(new THREE.CylinderGeometry(2.1, 2.3, 1.6, 20), [0, top2 + 0.8, 0]));
  parts.push(place(domeGeometry(2.4, 24), [0, top2 + 1.6, 0]));
  // Gate arch tower on the front, slightly taller.
  parts.push(place(arcadeWall(6, 7.2, 1.2, 1, { archW: 3.2, archH: 5.6, pointed: true }), [-3, 1.4, 6.8]));
  parts.push(place(new THREE.BoxGeometry(6.6, 0.4, 1.6), [0, 8.7, 7.4]));
  parts.push(place(chhatri(1.4), [-2.4, 8.9, 7.4]));
  parts.push(place(chhatri(1.4), [2.4, 8.9, 7.4]));
  glowParts.push(place(new THREE.BoxGeometry(3.0, 5.4, 0.4), [0, 4.1, 6.9]));

  return { shell: mergeProjected(parts, 0.16), glow: mergeProjected(glowParts, 0.2) };
}
