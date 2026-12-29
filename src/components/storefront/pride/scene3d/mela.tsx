"use client";

import * as React from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";

import { arcadeWall, chhatri, mergeProjected, place } from "./geometry";
import { seededRandom } from "./noise";
import type { PbrSet } from "./textures";

const CANOPY = ["#e8532a", "#d61f6c", "#f5b014", "#1b9aa0", "#7b3fa0", "#e9762b", "#c2185b", "#2e7d32"];
const BULBS = ["#ffcf70", "#ff8a3d", "#ff5d8f", "#7ee1ff", "#fff1b0"];

/**
 * Surajkund International Crafts Mela: rows of instanced craft stalls with
 * colourful pitched canopies, a sandstone arched gateway, and string lights
 * strung on catenaries between poles (instanced emissive bulbs that twinkle).
 */
export function Mela({ stone, position, lightCount, rotationY = 0 }: { stone: PbrSet; position: [number, number, number]; lightCount: number; rotationY?: number }) {
  const body = React.useRef<THREE.InstancedMesh>(null);
  const roof = React.useRef<THREE.InstancedMesh>(null);
  const poles = React.useRef<THREE.InstancedMesh>(null);
  const bulbs = React.useRef<THREE.InstancedMesh>(null);
  const bulbBase = React.useRef<THREE.Color[]>([]);

  const stalls = React.useMemo(() => {
    const out: Array<{ x: number; z: number; rot: number; w: number; color: string }> = [];
    const rnd = seededRandom(12);
    for (let row = 0; row < 3; row++) {
      for (let i = 0; i < 7; i++) {
        out.push({
          x: -10 + i * 3.3 + (row % 2) * 1.5,
          z: -6 + row * 4.2,
          rot: (rnd() - 0.5) * 0.12,
          w: 2.4 + rnd() * 0.5,
          color: CANOPY[Math.floor(rnd() * CANOPY.length)],
        });
      }
    }
    return out;
  }, []);

  // Catenary strings: between consecutive poles along two lanes.
  const strings = React.useMemo(() => {
    const polesAt: THREE.Vector3[] = [];
    for (let i = 0; i <= 8; i++) {
      polesAt.push(new THREE.Vector3(-12 + i * 3.2, 4.2, -3.9));
      polesAt.push(new THREE.Vector3(-12 + i * 3.2, 4.2, 0.3));
    }
    const pts: THREE.Vector3[] = [];
    const segs: Array<[THREE.Vector3, THREE.Vector3]> = [];
    for (let i = 0; i + 2 < polesAt.length; i++) segs.push([polesAt[i], polesAt[i + 2]]);
    // Cross-strings for a canopy-of-lights look.
    for (let i = 0; i + 1 < polesAt.length; i += 2) segs.push([polesAt[i], polesAt[i + 1]]);
    const perSeg = Math.max(4, Math.floor(lightCount / segs.length));
    for (const [a, b] of segs) {
      for (let k = 0; k < perSeg; k++) {
        const t = (k + 0.5) / perSeg;
        const p = a.clone().lerp(b, t);
        p.y -= Math.sin(t * Math.PI) * 0.9; // sag
        pts.push(p);
      }
    }
    return { poles: polesAt, points: pts };
  }, [lightCount]);

  React.useLayoutEffect(() => {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    const p = new THREE.Vector3();
    const c = new THREE.Color();
    stalls.forEach((st, i) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), st.rot);
      body.current!.setMatrixAt(i, m.compose(p.set(st.x, 1.05, st.z), q, s.set(st.w, 2.1, 2.2)));
      roof.current!.setMatrixAt(i, m.compose(p.set(st.x, 2.55, st.z), q, s.set(st.w * 1.12, 0.9, 2.7)));
      roof.current!.setColorAt(i, c.set(st.color));
    });
    strings.poles.forEach((pt, i) => {
      poles.current!.setMatrixAt(i, m.compose(p.set(pt.x, 2.1, pt.z), q.identity(), s.set(0.08, 4.2, 0.08)));
    });
    const rnd = seededRandom(3);
    bulbBase.current = strings.points.map(() => new THREE.Color(BULBS[Math.floor(rnd() * BULBS.length)]).multiplyScalar(6));
    strings.points.forEach((pt, i) => {
      bulbs.current!.setMatrixAt(i, m.compose(pt, q.identity(), s.setScalar(0.09)));
      bulbs.current!.setColorAt(i, bulbBase.current[i]);
    });
    for (const r of [body, roof, poles, bulbs]) r.current!.instanceMatrix.needsUpdate = true;
    if (roof.current!.instanceColor) roof.current!.instanceColor.needsUpdate = true;
    if (bulbs.current!.instanceColor) bulbs.current!.instanceColor.needsUpdate = true;
  }, [stalls, strings]);

  // Twinkle: a few bulbs dim/brighten each frame (cheap: only colours change).
  const tmp = React.useMemo(() => new THREE.Color(), []);
  useFrame(({ clock }) => {
    const b = bulbs.current;
    if (!b || !b.instanceColor) return;
    const t = clock.elapsedTime;
    const n = strings.points.length;
    for (let i = 0; i < n; i++) {
      const f = 0.65 + 0.35 * Math.sin(t * 2.2 + i * 1.7) * Math.sin(t * 0.7 + i * 0.37);
      b.setColorAt(i, tmp.copy(bulbBase.current[i]).multiplyScalar(f));
    }
    b.instanceColor.needsUpdate = true;
  });

  const roofGeo = React.useMemo(() => {
    // Pitched canopy: a triangular prism (extruded triangle), unit-sized.
    const s = new THREE.Shape();
    s.moveTo(-0.5, 0);
    s.lineTo(0.5, 0);
    s.lineTo(0, 1);
    s.lineTo(-0.5, 0);
    const g = new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false });
    g.translate(0, -0.5, -0.5);
    g.rotateY(Math.PI / 2);
    return g;
  }, []);

  const gate = React.useMemo(() => {
    const parts: THREE.BufferGeometry[] = [];
    parts.push(place(arcadeWall(9, 7.5, 1.4, 1, { archW: 4.2, archH: 6.2, pointed: true }), [-4.5, 0, 0]));
    // Flanking towers with chhatris.
    for (const x of [-5.6, 5.6]) {
      parts.push(place(new THREE.BoxGeometry(2.2, 8.6, 2.2), [x, 4.3, 0.7]));
      parts.push(place(new THREE.BoxGeometry(2.8, 0.3, 2.8), [x, 8.7, 0.7]));
      parts.push(place(chhatri(1.9), [x, 8.85, 0.7]));
    }
    parts.push(place(new THREE.BoxGeometry(10, 0.5, 2.2), [0, 7.75, 0.7]));
    return mergeProjected(parts, 0.16);
  }, []);

  return (
    <group position={position} rotation-y={rotationY}>
      <instancedMesh ref={body} args={[undefined, undefined, stalls.length]} castShadow receiveShadow>
        <boxGeometry />
        <meshStandardMaterial color="#6b4a33" roughness={0.9} />
      </instancedMesh>
      <instancedMesh ref={roof} args={[roofGeo, undefined, stalls.length]} castShadow>
        <meshStandardMaterial roughness={0.75} side={THREE.DoubleSide} />
      </instancedMesh>
      <instancedMesh ref={poles} args={[undefined, undefined, strings.poles.length]}>
        <cylinderGeometry args={[1, 1, 1, 6]} />
        <meshStandardMaterial color="#3b2b20" roughness={0.8} metalness={0.2} />
      </instancedMesh>
      <instancedMesh ref={bulbs} args={[undefined, undefined, strings.points.length]}>
        <sphereGeometry args={[1, 8, 6]} />
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>
      <mesh geometry={gate} position={[-15.5, 0, -1]} rotation-y={-Math.PI / 2} scale={0.7} castShadow receiveShadow>
        <meshStandardMaterial {...stone} color="#f3d2ad" roughness={1} />
      </mesh>
    </group>
  );
}
