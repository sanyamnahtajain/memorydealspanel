"use client";

import * as React from "react";
import * as THREE from "three";
import { Canvas, useFrame } from "@react-three/fiber";

import { sceneBudget } from "./capability";
import { Industry, Roads, Skyline } from "./city";
import { FpsGuard, PostFX, ProceduralEnvironment } from "./effects";
import { AravalliHills, Ground, Promenade, ShoreRocks, Trees, type Keepout } from "./landscape";
import { Mela } from "./mela";
import { Metro } from "./metro";
import { Palace } from "./palace";
import { Birds, ParticleField } from "./particles";
import { DUSK, DuskSky, Lake } from "./sky-water";
import { asphalt, brushedMetal, concrete, sandstone } from "./textures";

/**
 * "Faridabad at dusk" — the live WebGL scene. Loaded only on the client, only
 * when on screen (see FaridabadScene3D). Everything is procedural: geometry,
 * textures, water, sky. Draw calls stay low through instancing and merging.
 */

const LAKE = { center: [4, 2] as [number, number], radius: [24, 10] as [number, number] };
const ROADS = [
  { z: 22, width: 6.5 },
  { z: -24, width: 6, lamps: true },
];
const FOG_DENSITY = 0.0062;

const WATER_LIGHTS = [
  { pos: [14, 12, -36] as [number, number, number], color: "#ffb066" },
  { pos: [26, 8, -33] as [number, number, number], color: "#ffc58a" },
  { pos: [40, 4, -26] as [number, number, number], color: "#ff8a3d" },
  { pos: [44, 24, -36] as [number, number, number], color: "#ff3a2a" },
  { pos: [6, 9, -40] as [number, number, number], color: "#9fc8ff" },
  { pos: [30, 18, -44] as [number, number, number], color: "#ffd29a" },
];

const keepout: Keepout = (x, z) => {
  const lx = (x - LAKE.center[0]) / (LAKE.radius[0] + 3);
  const lz = (z - LAKE.center[1]) / (LAKE.radius[1] + 3);
  if (lx * lx + lz * lz < 1) return true;
  for (const r of ROADS) if (Math.abs(z - r.z) < r.width / 2 + 1.5) return true;
  if (x > -54 && x < -22 && z > -18 && z < 12) return true; // palace
  if (x > 14 && x < 52 && z > -6 && z < 18) return true; // mela
  if (Math.abs(x) < 30 && z > 8 && z < 20) return true; // keep the view of the lake open
  if (z < -20 && x > -26) return true; // city + industry
  if (Math.abs(z + 18) < 3.5) return true; // viaduct
  return false;
};

export interface FaridabadSceneCanvasProps {
  active: boolean;
  tier: "low" | "high";
  maxDpr: number;
  onReady?: () => void;
}

export default function FaridabadSceneCanvas({ active, tier, maxDpr, onReady }: FaridabadSceneCanvasProps) {
  const [dpr, setDpr] = React.useState(maxDpr);
  const budget = sceneBudget(tier);
  return (
    <Canvas
      shadows="percentage"
      flat
      dpr={[1, dpr]}
      frameloop={active ? "always" : "never"}
      gl={{ antialias: false, powerPreference: "high-performance", alpha: false, stencil: false }}
      camera={{ fov: 36, near: 0.5, far: 900, position: [0, 16, 60] }}
      onCreated={({ gl, scene }) => {
        gl.outputColorSpace = THREE.SRGBColorSpace;
        scene.fog = new THREE.FogExp2(DUSK.fog, FOG_DENSITY);
      }}
      aria-hidden
    >
      <FpsGuard onSlow={() => setDpr(1)} />
      <Scene budget={budget} tier={tier} />
      <FirstFrame onReady={onReady} />
      {/* The composer bypasses the canvas's own MSAA; PostFX adds SMAA where affordable. */}
      <PostFX tier={tier} />
    </Canvas>
  );
}

function FirstFrame({ onReady }: { onReady?: () => void }) {
  const done = React.useRef(false);
  useFrame(() => {
    if (done.current) return;
    done.current = true;
    // Next tick: the frame that just rendered is on screen.
    requestAnimationFrame(() => onReady?.());
  });
  return null;
}

function Scene({ budget, tier }: { budget: ReturnType<typeof sceneBudget>; tier: "low" | "high" }) {
  const tex = React.useMemo(
    () => ({ stone: sandstone(256, 1), concrete: concrete(256, 1), metal: brushedMetal(256, 1), asphalt: asphalt(256, 1) }),
    [],
  );
  React.useEffect(() => () => {
    for (const set of Object.values(tex)) for (const t of Object.values(set)) t.dispose();
  }, [tex]);

  const [chimneys, setChimneys] = React.useState<THREE.Vector3[]>([]);

  return (
    <>
      <CameraRig />
      <DuskSky />
      <hemisphereLight args={["#6476b3", "#5a4030", 1.0]} />
      {/* Cool fill from the viewer's side so facades facing us aren't black. */}
      <directionalLight position={[40, 30, 80]} intensity={0.45} color="#8a9bd6" />
      <Sun size={budget.shadowMap} />
      <ProceduralEnvironment />

      <Ground />
      <AravalliHills />
      <Lake center={LAKE.center} radius={LAKE.radius} lights={WATER_LIGHTS} fogDensity={FOG_DENSITY} reflectionSize={tier === "high" ? 768 : 0} />
      <Promenade center={LAKE.center} radius={LAKE.radius} stone={tex.stone} />
      <ShoreRocks center={LAKE.center} radius={LAKE.radius} />
      <Palace stone={tex.stone} position={[-38, 0, -2]} rotationY={0.55} />
      <Mela stone={tex.stone} position={[33, 0, 6]} rotationY={-0.5} lightCount={tier === "high" ? 220 : 120} />
      <Metro concrete={tex.concrete} z={-18} />
      <Skyline concrete={tex.concrete} />
      <Industry metal={tex.metal} concrete={tex.concrete} onChimneys={setChimneys} />
      <Roads asphalt={tex.asphalt} roads={ROADS} carCount={budget.cars} />
      <Trees count={budget.trees} keepout={keepout} />

      <ParticleField mode="lantern" count={budget.lanterns} origin={[32, 4, 6]} spread={[22, 0, 14]} rise={42} color="#ffb35c" size={1.7} seed={5} />
      <ParticleField mode="firefly" count={budget.fireflies} origin={[0, 0, 4]} spread={[90, 2.5, 34]} color="#d8ff7a" size={0.55} seed={9} />
      {chimneys.map((c, i) => (
        <ParticleField key={i} mode="smoke" count={Math.round(budget.smoke / Math.max(1, chimneys.length))} origin={[c.x, c.y, c.z]} spread={[1, 0, 1]} rise={22} color="#9c8f8a" size={2.6} seed={30 + i} />
      ))}
      <Birds count={budget.birds} />
    </>
  );
}

function Sun({ size }: { size: number }) {
  const light = React.useRef<THREE.DirectionalLight>(null);
  const target = React.useMemo(() => new THREE.Object3D(), []);
  React.useLayoutEffect(() => {
    const l = light.current;
    if (!l) return;
    l.target = target;
    target.position.set(0, 0, -10);
    const cam = l.shadow.camera as THREE.OrthographicCamera;
    cam.left = -95;
    cam.right = 95;
    cam.top = 70;
    cam.bottom = -70;
    cam.near = 1;
    cam.far = 420;
    cam.updateProjectionMatrix();
    l.shadow.bias = -0.0004;
    l.shadow.normalBias = 0.05;
    l.shadow.radius = 4;
  }, [target]);
  const p = DUSK.sunDir.clone().multiplyScalar(180).add(new THREE.Vector3(0, 0, -10));
  return (
    <>
      <primitive object={target} />
      <directionalLight ref={light} position={p} intensity={2.8} color="#ffab70" castShadow shadow-mapSize={[size, size]} />
    </>
  );
}

/** Slow cinematic drift + a little pointer parallax; widens on portrait screens. */
function CameraRig() {
  const look = React.useMemo(() => new THREE.Vector3(2, 7, -14), []);
  const smoothed = React.useRef({ x: 0, y: 0 });
  useFrame((state, dt) => {
    // Wider lens on portrait / squarer boxes so the whole panorama fits.
    const cam = state.camera as THREE.PerspectiveCamera;
    const fov = state.size.width / Math.max(1, state.size.height) < 1 ? 62 : state.size.width / Math.max(1, state.size.height) < 1.4 ? 46 : 36;
    if (cam.fov !== fov) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
    const t = state.clock.elapsedTime;
    const k = 1 - Math.exp(-dt * 2);
    smoothed.current.x += (state.pointer.x - smoothed.current.x) * k;
    smoothed.current.y += (state.pointer.y - smoothed.current.y) * k;
    const aspect = state.size.width / Math.max(1, state.size.height);
    const back = aspect < 1 ? 78 : 60;
    state.camera.position.set(Math.sin(t * 0.05) * 8 + smoothed.current.x * 3, 16 + Math.sin(t * 0.07) * 1.2 + smoothed.current.y * 1.5, back + Math.cos(t * 0.05) * 3);
    state.camera.lookAt(look);
  });
  return null;
}
