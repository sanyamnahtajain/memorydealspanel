"use client";

import * as React from "react";
import * as THREE from "three";

import { fbm2, ridged2, seededRandom } from "./noise";
import { earth } from "./textures";

/** The Aravalli ridge: ridged-noise terrain rising behind the lake. */
export function AravalliHills() {
  const geo = React.useMemo(() => {
    const g = new THREE.PlaneGeometry(360, 110, 180, 55);
    g.rotateX(-Math.PI / 2);
    const pos = g.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    const low = new THREE.Color("#55623a");
    const mid = new THREE.Color("#7c6a4a");
    const rock = new THREE.Color("#9a8670");
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      // 0 at the front edge (towards the city) -> 1 at the back.
      const back = (55 - z) / 110;
      const envelope = THREE.MathUtils.smoothstep(back, 0.05, 0.6);
      const ridge = ridged2(x * 0.018, z * 0.03, 5, 4);
      const detail = fbm2(x * 0.08, z * 0.08, 4, 9);
      const y = envelope * (ridge * 26 + detail * 5) - 1.5;
      pos.setY(i, y);
      const t = THREE.MathUtils.clamp(y / 22, 0, 1);
      c.copy(low).lerp(mid, THREE.MathUtils.smoothstep(t, 0.15, 0.55)).lerp(rock, THREE.MathUtils.smoothstep(t, 0.6, 0.95));
      c.multiplyScalar(0.85 + detail * 0.3);
      colors.set([c.r, c.g, c.b], i * 3);
    }
    g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    g.computeVertexNormals();
    return g;
  }, []);
  return (
    <mesh geometry={geo} position={[0, 0, -92]} receiveShadow>
      <meshStandardMaterial vertexColors roughness={0.96} metalness={0} />
    </mesh>
  );
}

export function Ground() {
  const tex = React.useMemo(() => earth(256, 30), []);
  return (
    <mesh rotation-x={-Math.PI / 2} position={[0, 0, -30]} receiveShadow>
      <planeGeometry args={[420, 200]} />
      <meshStandardMaterial {...tex} normalScale={new THREE.Vector2(0.6, 0.6)} roughness={1} />
    </mesh>
  );
}

/** Rule that keeps trees out of the lake, roads, palace and mela plots. */
export type Keepout = (x: number, z: number) => boolean;

/** Instanced trees: trunk + two-lobed canopy, colour-varied neem/peepal greens. */
export function Trees({ count, keepout }: { count: number; keepout: Keepout }) {
  const trunk = React.useRef<THREE.InstancedMesh>(null);
  const crown = React.useRef<THREE.InstancedMesh>(null);
  React.useLayoutEffect(() => {
    const rnd = seededRandom(99);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    const p = new THREE.Vector3();
    const col = new THREE.Color();
    let i = 0;
    let guard = 0;
    while (i < count && guard++ < count * 40) {
      const x = (rnd() - 0.5) * 150;
      const z = -48 + rnd() * 70;
      if (keepout(x, z)) continue;
      const h = 1.6 + rnd() * 1.6;
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * Math.PI);
      trunk.current!.setMatrixAt(i, m.compose(p.set(x, h / 2, z), q, s.set(0.22, h, 0.22)));
      const r = 1.3 + rnd() * 1.4;
      crown.current!.setMatrixAt(i, m.compose(p.set(x, h + r * 0.6, z), q, s.set(r, r * (0.8 + rnd() * 0.4), r)));
      crown.current!.setColorAt(i, col.setHSL(0.2 + rnd() * 0.08, 0.32 + rnd() * 0.18, 0.14 + rnd() * 0.08));
      i++;
    }
    trunk.current!.count = crown.current!.count = i;
    trunk.current!.instanceMatrix.needsUpdate = crown.current!.instanceMatrix.needsUpdate = true;
    if (crown.current!.instanceColor) crown.current!.instanceColor.needsUpdate = true;
  }, [count, keepout]);
  return (
    <group>
      <instancedMesh ref={trunk} args={[undefined, undefined, count]} castShadow>
        <cylinderGeometry args={[0.6, 1, 1, 6]} />
        <meshStandardMaterial color="#4a3526" roughness={1} />
      </instancedMesh>
      <instancedMesh ref={crown} args={[undefined, undefined, count]} castShadow receiveShadow>
        <icosahedronGeometry args={[1, 3]} />
        <meshStandardMaterial roughness={0.85} />
      </instancedMesh>
    </group>
  );
}

/** Instanced shoreline boulders around the lake. */
export function ShoreRocks({ center, radius }: { center: [number, number]; radius: [number, number] }) {
  const ref = React.useRef<THREE.InstancedMesh>(null);
  const count = 70;
  React.useLayoutEffect(() => {
    const rnd = seededRandom(31);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const s = new THREE.Vector3();
    const p = new THREE.Vector3();
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + rnd() * 0.05;
      const k = 1.02 + rnd() * 0.06;
      p.set(center[0] + Math.cos(a) * radius[0] * k, 0.1, center[1] + Math.sin(a) * radius[1] * k);
      q.setFromEuler(e.set(rnd(), rnd() * 3, rnd()));
      const r = 0.35 + rnd() * 0.6;
      ref.current!.setMatrixAt(i, m.compose(p, q, s.set(r * 1.4, r * 0.7, r)));
    }
    ref.current!.instanceMatrix.needsUpdate = true;
  }, [center, radius]);
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, count]} receiveShadow castShadow>
      <dodecahedronGeometry args={[1, 0]} />
      <meshStandardMaterial color="#8a7a66" roughness={0.95} flatShading />
    </instancedMesh>
  );
}

/**
 * A paved promenade ring around the lake with instanced lamp posts whose warm
 * heads glow (and show up in the water's reflection).
 */
export function Promenade({ center, radius, stone }: { center: [number, number]; radius: [number, number]; stone: { map: THREE.Texture; normalMap: THREE.Texture; roughnessMap: THREE.Texture } }) {
  const poles = React.useRef<THREE.InstancedMesh>(null);
  const heads = React.useRef<THREE.InstancedMesh>(null);
  const n = 26;
  const ring = React.useMemo(() => {
    const g = new THREE.RingGeometry(1.02, 1.16, 96, 1);
    return g;
  }, []);
  React.useLayoutEffect(() => {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    const p = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const x = center[0] + Math.cos(a) * radius[0] * 1.14;
      const z = center[1] + Math.sin(a) * radius[1] * 1.2;
      poles.current!.setMatrixAt(i, m.compose(p.set(x, 1.6, z), q, s.set(0.07, 3.2, 0.07)));
      heads.current!.setMatrixAt(i, m.compose(p.set(x, 3.3, z), q, s.setScalar(0.2)));
    }
    poles.current!.instanceMatrix.needsUpdate = heads.current!.instanceMatrix.needsUpdate = true;
  }, [center, radius]);
  return (
    <group>
      <mesh geometry={ring} rotation-x={-Math.PI / 2} position={[center[0], 0.04, center[1]]} scale={[radius[0], radius[1], 1]} receiveShadow>
        <meshStandardMaterial {...stone} color="#d8b894" roughness={0.9} />
      </mesh>
      <instancedMesh ref={poles} args={[undefined, undefined, n]} castShadow>
        <cylinderGeometry args={[1, 1, 1, 6]} />
        <meshStandardMaterial color="#2b2e33" metalness={0.7} roughness={0.4} />
      </instancedMesh>
      <instancedMesh ref={heads} args={[undefined, undefined, n]}>
        <sphereGeometry args={[1, 10, 8]} />
        <meshBasicMaterial color={new THREE.Color(9, 6.5, 3.6)} toneMapped={false} />
      </instancedMesh>
    </group>
  );
}
