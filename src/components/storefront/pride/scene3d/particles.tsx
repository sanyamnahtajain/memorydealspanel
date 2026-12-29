"use client";

import * as React from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";

import { seededRandom } from "./noise";

/**
 * GPU particles: every particle's motion is computed in the vertex shader from
 * its seed + time, so the CPU does nothing per frame but bump one uniform.
 */

const pointVertex = /* glsl */ `
  attribute vec4 aSeed;          // x,z spread, phase, speed
  uniform float uTime; uniform float uPixelRatio; uniform float uSize;
  uniform vec3 uOrigin; uniform vec3 uSpread; uniform float uRise; uniform float uMode;
  varying float vFade; varying float vSeed;
  void main() {
    float life = fract(aSeed.z + uTime * aSeed.w);
    vec3 p = uOrigin;
    if (uMode < 0.5) {
      // Lanterns: rise and drift with a gentle sway, fade in and out.
      p += vec3((aSeed.x - 0.5) * uSpread.x, life * uRise, (aSeed.y - 0.5) * uSpread.z);
      p.x += sin(life * 6.2831 + aSeed.z * 20.0) * 0.8 + life * 3.0;
      vFade = smoothstep(0.0, 0.08, life) * (1.0 - smoothstep(0.7, 1.0, life));
    } else if (uMode < 1.5) {
      // Fireflies: wander on noise-like loops near the ground.
      float t = uTime * aSeed.w * 2.0 + aSeed.z * 50.0;
      p += vec3((aSeed.x - 0.5) * uSpread.x + sin(t) * 1.6, 0.6 + aSeed.y * uSpread.y + sin(t * 1.3) * 0.5, (aSeed.y - 0.5) * uSpread.z + cos(t * 0.8) * 1.6);
      vFade = 0.4 + 0.6 * pow(max(0.0, sin(t * 2.7)), 4.0);
    } else {
      // Smoke: rises from a chimney top, widening and thinning.
      p += vec3((aSeed.x - 0.5) * life * 5.0 + life * 7.0, life * uRise, (aSeed.y - 0.5) * life * 5.0);
      vFade = (1.0 - life) * smoothstep(0.0, 0.1, life);
    }
    vSeed = aSeed.z;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    float grow = uMode > 1.5 ? (1.0 + life * 5.0) : 1.0;
    gl_PointSize = uSize * grow * uPixelRatio * (60.0 / -mv.z);
    gl_Position = projectionMatrix * mv;
  }
`;

const pointFragment = /* glsl */ `
  uniform vec3 uColor; uniform float uMode;
  varying float vFade; varying float vSeed;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c);
    if (d > 0.5) discard;
    float core = smoothstep(0.5, 0.0, d);
    vec3 col = uColor;
    if (uMode < 0.5) col *= mix(vec3(1.0, 0.75, 0.5), vec3(1.0), core) * (0.8 + 0.4 * fract(vSeed * 13.0));
    float a = uMode > 1.5 ? core * 0.35 * vFade : core * vFade;
    gl_FragColor = vec4(col * (uMode > 1.5 ? 1.0 : 1.0 + core * 2.0), a);
  }
`;

type Mode = "lantern" | "firefly" | "smoke";

export function ParticleField({
  mode,
  count,
  origin,
  spread,
  rise = 30,
  color,
  size,
  seed,
}: {
  mode: Mode;
  count: number;
  origin: [number, number, number];
  spread: [number, number, number];
  rise?: number;
  color: THREE.ColorRepresentation;
  size: number;
  seed: number;
}) {
  const geo = React.useMemo(() => {
    const rnd = seededRandom(seed);
    const g = new THREE.BufferGeometry();
    const seeds = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      seeds[i * 4] = rnd();
      seeds[i * 4 + 1] = rnd();
      seeds[i * 4 + 2] = rnd();
      seeds[i * 4 + 3] = (mode === "lantern" ? 0.025 : mode === "smoke" ? 0.06 : 0.3) * (0.6 + rnd() * 0.8);
    }
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    g.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 4));
    return g;
  }, [count, mode, seed]);

  const mat = React.useMemo(() => {
    const smoke = mode === "smoke";
    return new THREE.ShaderMaterial({
      vertexShader: pointVertex,
      fragmentShader: pointFragment,
      transparent: true,
      depthWrite: false,
      blending: smoke ? THREE.NormalBlending : THREE.AdditiveBlending,
      toneMapped: false,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: 1 },
        uSize: { value: size },
        uOrigin: { value: new THREE.Vector3(...origin) },
        uSpread: { value: new THREE.Vector3(...spread) },
        uRise: { value: rise },
        uMode: { value: mode === "lantern" ? 0 : mode === "firefly" ? 1 : 2 },
        uColor: { value: new THREE.Color(color) },
      },
    });
  }, [mode, size, origin, spread, rise, color]);

  const pts = React.useRef<THREE.Points>(null);
  useFrame(({ gl }, dt) => {
    const m = pts.current?.material as THREE.ShaderMaterial | undefined;
    if (!m) return;
    m.uniforms.uTime.value += Math.min(dt, 0.05);
    m.uniforms.uPixelRatio.value = gl.getPixelRatio();
  });

  return <points ref={pts} geometry={geo} material={mat} frustumCulled={false} />;
}

/** A small flock: instanced wing pairs flapping along a slow loop. */
export function Birds({ count }: { count: number }) {
  const ref = React.useRef<THREE.InstancedMesh>(null);
  const seeds = React.useMemo(() => {
    const rnd = seededRandom(17);
    return Array.from({ length: count }, () => ({ r: 18 + rnd() * 14, y: 22 + rnd() * 8, phase: rnd() * Math.PI * 2, speed: 0.08 + rnd() * 0.04, flap: 6 + rnd() * 3 }));
  }, [count]);
  const wing = React.useMemo(() => {
    const g = new THREE.BufferGeometry();
    // One wing: a thin triangle from the body outwards.
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array([0, 0, -0.15, 0, 0, 0.15, 0.9, 0, 0]), 3));
    g.computeVertexNormals();
    return g;
  }, []);
  const m = React.useMemo(() => new THREE.Matrix4(), []);
  const q = React.useMemo(() => new THREE.Quaternion(), []);
  const e = React.useMemo(() => new THREE.Euler(), []);
  const p = React.useMemo(() => new THREE.Vector3(), []);
  const s = React.useMemo(() => new THREE.Vector3(1, 1, 1), []);
  useFrame(({ clock }) => {
    const inst = ref.current;
    if (!inst) return;
    const t = clock.elapsedTime;
    seeds.forEach((b, i) => {
      const a = b.phase + t * b.speed;
      p.set(Math.cos(a) * b.r - 10, b.y + Math.sin(t * 0.6 + b.phase) * 1.2, Math.sin(a) * b.r * 0.5 - 30);
      const heading = -a;
      const flap = Math.sin(t * b.flap + b.phase) * 0.7;
      for (const side of [1, -1] as const) {
        q.setFromEuler(e.set(0, heading + (side < 0 ? Math.PI : 0), side * flap, "YXZ"));
        inst.setMatrixAt(i * 2 + (side > 0 ? 0 : 1), m.compose(p, q, s));
      }
    });
    inst.instanceMatrix.needsUpdate = true;
  });
  return (
    <instancedMesh ref={ref} args={[wing, undefined, count * 2]} frustumCulled={false}>
      <meshBasicMaterial color="#1a1420" side={THREE.DoubleSide} />
    </instancedMesh>
  );
}
