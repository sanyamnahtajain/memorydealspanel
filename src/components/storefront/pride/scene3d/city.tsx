"use client";

import * as React from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";

import { mergeProjected, place } from "./geometry";
import { fbm2, seededRandom } from "./noise";
import type { PbrSet } from "./textures";

/**
 * Patch a MeshStandardMaterial so building facades get procedural windows:
 * a world-space grid, a per-window hash deciding lit/dark (warm or cool
 * light), glass darkening for unlit panes. Works with InstancedMesh, so a
 * whole skyline is one draw call with no per-building texture.
 */
function withWindows(mat: THREE.MeshStandardMaterial, intensity: number, cell: [number, number]) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWinIntensity = { value: intensity };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWNormal;")
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
        vec4 wpW = vec4(transformed, 1.0);
        vec3 wnW = objectNormal;
        #ifdef USE_INSTANCING
          wpW = instanceMatrix * wpW;
          wnW = mat3(instanceMatrix) * wnW;
        #endif
        vWPos = (modelMatrix * wpW).xyz;
        vWNormal = normalize(mat3(modelMatrix) * wnW);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vWPos; varying vec3 vWNormal; uniform float uWinIntensity;
        float wHash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 15731.743); }`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        {
          float facade = 1.0 - step(0.6, abs(vWNormal.y));
          float across = abs(vWNormal.z) > abs(vWNormal.x) ? vWPos.x : vWPos.z;
          vec2 g = vec2(across, vWPos.y - 0.8) / vec2(${cell[0].toFixed(2)}, ${cell[1].toFixed(2)});
          vec2 id = floor(g); vec2 f = fract(g);
          float win = step(0.2, f.x) * step(f.x, 0.8) * step(0.28, f.y) * step(f.y, 0.78) * step(0.0, vWPos.y - 1.2);
          float h = wHash(id + vec2(floor(vWPos.x * 0.07) * 17.0, floor(vWPos.z * 0.07) * 31.0));
          float lit = step(0.6, h);
          vec3 warm = mix(vec3(1.0, 0.68, 0.36), vec3(0.72, 0.84, 1.0), step(0.86, h));
          totalEmissiveRadiance += warm * win * lit * facade * uWinIntensity * (0.55 + 0.45 * fract(h * 9.7));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.04, 0.06, 0.09), win * facade * 0.85);
        }`,
      );
  };
  mat.customProgramCacheKey = () => `windows-${intensity}-${cell.join("x")}`;
  return mat;
}

/** Modern residential/office towers (Greater Faridabad / NIT skyline). */
export function Skyline({ concrete }: { concrete: PbrSet }) {
  const ref = React.useRef<THREE.InstancedMesh>(null);
  const roofLights = React.useRef<THREE.InstancedMesh>(null);
  const towers = React.useMemo(() => {
    const rnd = seededRandom(44);
    const out: Array<{ x: number; z: number; w: number; d: number; h: number }> = [];
    for (let i = 0; i < 34; i++) {
      const x = -22 + rnd() * 54;
      const z = -32 - rnd() * 22;
      const cluster = 1 - Math.min(1, Math.abs(x - 12) / 34);
      const h = 9 + fbm2(x * 0.08, z * 0.08, 3, 2) * 14 + cluster * 22 * rnd();
      out.push({ x, z, w: 4 + rnd() * 3.5, d: 4 + rnd() * 3.5, h });
    }
    return out;
  }, []);
  const mat = React.useMemo(
    () => withWindows(new THREE.MeshStandardMaterial({ ...concrete, color: "#ffffff", roughness: 0.55, metalness: 0.25, emissive: "#000000" }), 1.9, [1.05, 1.9]),
    [concrete],
  );
  React.useLayoutEffect(() => {
    const m = new THREE.Matrix4();
    const tints = ["#d9cbb6", "#a9b3bd", "#c79a7c", "#8fa3b8", "#e3ddd2", "#7d8d9e"];
    const c = new THREE.Color();
    towers.forEach((t, i) => {
      ref.current!.setMatrixAt(i, m.compose(new THREE.Vector3(t.x, t.h / 2, t.z), new THREE.Quaternion(), new THREE.Vector3(t.w, t.h, t.d)));
      ref.current!.setColorAt(i, c.set(tints[i % tints.length]));
      roofLights.current!.setMatrixAt(i, m.compose(new THREE.Vector3(t.x, t.h + 0.4, t.z), new THREE.Quaternion(), new THREE.Vector3(0.25, 0.25, 0.25)));
    });
    ref.current!.instanceMatrix.needsUpdate = true;
    if (ref.current!.instanceColor) ref.current!.instanceColor.needsUpdate = true;
    roofLights.current!.instanceMatrix.needsUpdate = true;
  }, [towers]);
  const blink = React.useRef<THREE.MeshBasicMaterial>(null);
  useFrame(({ clock }) => {
    if (blink.current) blink.current.color.setRGB(1, 0.08, 0.05).multiplyScalar(Math.sin(clock.elapsedTime * 3) > 0.2 ? 9 : 0.6);
  });
  return (
    <group>
      <instancedMesh ref={ref} args={[undefined, undefined, towers.length]} material={mat} castShadow receiveShadow>
        <boxGeometry />
      </instancedMesh>
      <instancedMesh ref={roofLights} args={[undefined, undefined, towers.length]}>
        <sphereGeometry args={[1, 8, 6]} />
        <meshBasicMaterial ref={blink} toneMapped={false} />
      </instancedMesh>
    </group>
  );
}

/** Faridabad's industrial belt: sawtooth-roof halls, chimneys, cranes. */
export function Industry({ metal, concrete, onChimneys }: { metal: PbrSet; concrete: PbrSet; onChimneys?: (tops: THREE.Vector3[]) => void }) {
  const { halls, chimneys, bands, cranes, tops, glow } = React.useMemo(() => {
    const hallParts: THREE.BufferGeometry[] = [];
    const glowParts: THREE.BufferGeometry[] = [];
    const sawtooth = (L: number, H: number, D: number, teeth: number) => {
      const s = new THREE.Shape();
      const tw = L / teeth;
      s.moveTo(0, 0);
      s.lineTo(L, 0);
      s.lineTo(L, H);
      for (let i = teeth; i > 0; i--) {
        s.lineTo(i * tw - tw, H + tw * 0.55);
        s.lineTo(i * tw - tw, H);
      }
      s.lineTo(0, 0);
      return new THREE.ExtrudeGeometry(s, { depth: D, bevelEnabled: false });
    };
    const layout: Array<[number, number, number, number, number]> = [
      // x, z, length, height, depth
      [36, -26, 18, 5, 9],
      [50, -30, 14, 6, 10],
      [40, -40, 20, 7, 11],
      [58, -42, 16, 5.5, 9],
      [30, -46, 12, 6, 8],
    ];
    for (const [x, z, L, H, D] of layout) {
      hallParts.push(place(sawtooth(L, H, D, Math.round(L / 3.5)), [x - L / 2, 0, z - D / 2]));
      // Lit clerestory windows along the front.
      glowParts.push(place(new THREE.BoxGeometry(L * 0.86, 0.7, 0.1), [x, H * 0.7, z + D / 2 + 0.02]));
    }
    const chimneyParts: THREE.BufferGeometry[] = [];
    const bandParts: THREE.BufferGeometry[] = [];
    const chimneyTops: THREE.Vector3[] = [];
    for (const [x, z, h] of [[44, -36, 24], [47, -36.5, 20], [62, -48, 28], [33, -40, 18]] as const) {
      chimneyParts.push(place(new THREE.CylinderGeometry(0.75, 1.25, h, 18), [x, h / 2, z]));
      for (const t of [0.82, 0.92]) bandParts.push(place(new THREE.CylinderGeometry(0.85, 0.9, h * 0.05, 18), [x, h * t, z]));
      chimneyTops.push(new THREE.Vector3(x, h + 0.4, z));
    }
    const craneParts: THREE.BufferGeometry[] = [];
    for (const [x, z, h, rot] of [[6, -44, 34, 0.4], [24, -50, 38, -0.7]] as const) {
      craneParts.push(place(new THREE.BoxGeometry(0.9, h, 0.9), [x, h / 2, z]));
      const jib = new THREE.BoxGeometry(26, 0.7, 0.7);
      jib.translate(7, 0, 0);
      craneParts.push(place(jib, [x, h + 0.5, z], { rotY: rot }));
      const counter = new THREE.BoxGeometry(2.2, 1.3, 1.4);
      counter.translate(-6, 0, 0);
      craneParts.push(place(counter, [x, h + 0.2, z], { rotY: rot }));
      craneParts.push(place(new THREE.BoxGeometry(1.6, 1.4, 1.6), [x, h - 0.6, z]));
      const cable = new THREE.BoxGeometry(0.05, 9, 0.05);
      cable.translate(14, -4.5, 0);
      craneParts.push(place(cable, [x, h + 0.2, z], { rotY: rot }));
    }
    return {
      halls: mergeProjected(hallParts, 0.25),
      glow: mergeProjected(glowParts, 0.3),
      chimneys: mergeProjected(chimneyParts, 0.3),
      bands: mergeProjected(bandParts, 0.3),
      cranes: mergeProjected(craneParts, 0.35),
      tops: chimneyTops,
    };
  }, []);

  React.useEffect(() => {
    onChimneys?.(tops);
  }, [onChimneys, tops]);

  const aviation = React.useRef<THREE.MeshBasicMaterial>(null);
  useFrame(({ clock }) => {
    if (aviation.current) aviation.current.color.setRGB(1, 0.05, 0.03).multiplyScalar(0.8 + 8 * Math.max(0, Math.sin(clock.elapsedTime * 2.4 + 1)));
  });

  return (
    <group>
      <mesh geometry={halls} castShadow receiveShadow>
        <meshStandardMaterial {...metal} color="#aab2bb" metalness={0.75} roughness={0.55} />
      </mesh>
      <mesh geometry={glow}>
        <meshBasicMaterial color={new THREE.Color(5, 3.4, 1.6)} toneMapped={false} />
      </mesh>
      <mesh geometry={chimneys} castShadow>
        <meshStandardMaterial {...concrete} color="#b8aea3" roughness={0.9} />
      </mesh>
      <mesh geometry={bands}>
        <meshStandardMaterial color="#b3261e" roughness={0.6} />
      </mesh>
      <mesh geometry={cranes} castShadow>
        <meshStandardMaterial {...metal} color="#f2b21d" metalness={0.6} roughness={0.45} />
      </mesh>
      {tops.map((t, i) => (
        <mesh key={i} position={t}>
          <sphereGeometry args={[0.28, 8, 6]} />
          <meshBasicMaterial ref={i === 0 ? aviation : undefined} color={new THREE.Color(8, 0.4, 0.2)} toneMapped={false} />
        </mesh>
      ))}
    </group>
  );
}

/** Roads with headlight / taillight streaks and lamp posts. */
export function Roads({ asphalt, roads, carCount }: { asphalt: PbrSet; roads: Array<{ z: number; width: number; lamps?: boolean }>; carCount: number }) {
  const cars = React.useRef<THREE.InstancedMesh>(null);
  const lampHeads = React.useRef<THREE.InstancedMesh>(null);
  const lampPoles = React.useRef<THREE.InstancedMesh>(null);
  const LEN = 230;
  const state = React.useMemo(() => {
    const rnd = seededRandom(8);
    return Array.from({ length: carCount }, (_, i) => {
      const road = roads[i % roads.length];
      const dir = rnd() > 0.5 ? 1 : -1;
      return { x: (rnd() - 0.5) * LEN, z: road.z + (dir > 0 ? road.width * 0.22 : -road.width * 0.22), dir, speed: 9 + rnd() * 8 };
    });
  }, [carCount, roads]);
  const lamps = React.useMemo(() => {
    const out: THREE.Vector3[] = [];
    for (const r of roads) if (r.lamps) for (let x = -100; x <= 100; x += 11) out.push(new THREE.Vector3(x, 0, r.z - r.width / 2 - 0.6));
    return out;
  }, [roads]);

  React.useLayoutEffect(() => {
    const c = new THREE.Color();
    state.forEach((s, i) => cars.current!.setColorAt(i, s.dir > 0 ? c.setRGB(9, 8, 6) : c.setRGB(8, 0.5, 0.3)));
    if (cars.current!.instanceColor) cars.current!.instanceColor.needsUpdate = true;
    const m = new THREE.Matrix4();
    lamps.forEach((p, i) => {
      lampPoles.current!.setMatrixAt(i, m.compose(new THREE.Vector3(p.x, 2.6, p.z), new THREE.Quaternion(), new THREE.Vector3(0.09, 5.2, 0.09)));
      lampHeads.current!.setMatrixAt(i, m.compose(new THREE.Vector3(p.x, 5.25, p.z + 0.5), new THREE.Quaternion(), new THREE.Vector3(0.5, 0.14, 0.28)));
    });
    lampPoles.current!.instanceMatrix.needsUpdate = lampHeads.current!.instanceMatrix.needsUpdate = true;
  }, [state, lamps]);

  const m = React.useMemo(() => new THREE.Matrix4(), []);
  const q = React.useMemo(() => new THREE.Quaternion(), []);
  const scl = React.useMemo(() => new THREE.Vector3(3.4, 0.08, 0.3), []);
  const pos = React.useMemo(() => new THREE.Vector3(), []);
  useFrame((_, dt) => {
    const c = cars.current;
    if (!c) return;
    const step = Math.min(dt, 0.05);
    state.forEach((s, i) => {
      s.x += s.dir * s.speed * step;
      if (s.x > LEN / 2) s.x = -LEN / 2;
      if (s.x < -LEN / 2) s.x = LEN / 2;
      c.setMatrixAt(i, m.compose(pos.set(s.x, 0.55, s.z), q, scl));
    });
    c.instanceMatrix.needsUpdate = true;
  });

  return (
    <group>
      {roads.map((r) => (
        <mesh key={r.z} rotation-x={-Math.PI / 2} position={[0, 0.03, r.z]} receiveShadow>
          <planeGeometry args={[LEN, r.width]} />
          <meshStandardMaterial {...asphalt} roughness={0.85} />
        </mesh>
      ))}
      <instancedMesh ref={cars} args={[undefined, undefined, carCount]} frustumCulled={false}>
        <boxGeometry />
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>
      <instancedMesh ref={lampPoles} args={[undefined, undefined, lamps.length]} castShadow>
        <cylinderGeometry args={[1, 1, 1, 6]} />
        <meshStandardMaterial color="#2f3337" metalness={0.7} roughness={0.4} />
      </instancedMesh>
      <instancedMesh ref={lampHeads} args={[undefined, undefined, lamps.length]}>
        <boxGeometry />
        <meshBasicMaterial color={new THREE.Color(9, 7, 4.2)} toneMapped={false} />
      </instancedMesh>
    </group>
  );
}
