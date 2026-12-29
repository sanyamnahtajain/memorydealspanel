"use client";

import * as React from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";

/** Dusk palette shared by sky, fog and water so they always agree. */
export const DUSK = {
  zenith: new THREE.Color("#1b2a4a"),
  mid: new THREE.Color("#7a4a6e"),
  horizon: new THREE.Color("#f2915a"),
  sun: new THREE.Color("#ffd08a"),
  fog: new THREE.Color("#c27a68"),
  /** Direction TO the sun (low, warm, slightly left of centre, behind the hills). */
  sunDir: new THREE.Vector3(-0.35, 0.12, -1).normalize(),
};

const skyVertex = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position = p.xyww;
  }
`;

const skyFragment = /* glsl */ `
  uniform vec3 uZenith; uniform vec3 uMid; uniform vec3 uHorizon; uniform vec3 uSun; uniform vec3 uSunDir;
  uniform float uTime;
  varying vec3 vDir;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  void main() {
    vec3 d = normalize(vDir);
    float h = clamp(d.y, -0.2, 1.0);
    vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.22, h));
    col = mix(col, uZenith, smoothstep(0.18, 0.75, h));
    float s = max(dot(d, normalize(uSunDir)), 0.0);
    col += uSun * pow(s, 1400.0) * 2.4;           // disc (HDR -> bloom)
    col += uSun * pow(s, 24.0) * 0.32;            // glow
    col += uHorizon * pow(s, 3.0) * 0.25 * (1.0 - smoothstep(0.0, 0.3, h));
    // A few early stars near the zenith, twinkling.
    vec2 g = floor(d.xz / max(d.y, 0.05) * 120.0);
    float star = step(0.9965, hash(g)) * smoothstep(0.35, 0.8, h);
    col += vec3(star) * (0.6 + 0.4 * sin(uTime * 2.0 + hash(g) * 30.0));
    gl_FragColor = vec4(col, 1.0);
  }
`;

export function DuskSky() {
  const mat = React.useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: skyVertex,
        fragmentShader: skyFragment,
        side: THREE.BackSide,
        depthWrite: false,
        toneMapped: false,
        uniforms: {
          uZenith: { value: DUSK.zenith },
          uMid: { value: DUSK.mid },
          uHorizon: { value: DUSK.horizon },
          uSun: { value: DUSK.sun },
          uSunDir: { value: DUSK.sunDir },
          uTime: { value: 0 },
        },
      }),
    [],
  );
  const mesh = React.useRef<THREE.Mesh>(null);
  useFrame((_, dt) => {
    const m = mesh.current?.material as THREE.ShaderMaterial | undefined;
    if (m) m.uniforms.uTime.value += dt;
  });
  return (
    <mesh ref={mesh} material={mat} renderOrder={-1} frustumCulled={false}>
      <sphereGeometry args={[500, 32, 16]} />
    </mesh>
  );
}

const waterVertex = /* glsl */ `
  uniform mat4 uTexMatrix;
  varying vec3 vWorld;
  varying vec2 vUv;
  varying vec4 vReflUv;
  void main() {
    vUv = uv;
    vec4 w = modelMatrix * vec4(position, 1.0);
    vWorld = w.xyz;
    vReflUv = uTexMatrix * w;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;

const waterFragment = /* glsl */ `
  uniform float uTime;
  uniform vec3 uZenith; uniform vec3 uHorizon; uniform vec3 uSun; uniform vec3 uSunDir;
  uniform vec3 uDeep; uniform vec3 uShallow;
  uniform vec3 uFogColor; uniform float uFogDensity;
  uniform vec3 uLights[6]; uniform vec3 uLightCol[6];
  uniform sampler2D tReflection; uniform float uHasReflection;
  varying vec3 vWorld;
  varying vec2 vUv;
  varying vec4 vReflUv;

  // Sum of directional waves + a moving noise ripple -> analytic normal.
  vec2 wave(vec2 p, vec2 dir, float freq, float speed, float amp) {
    float ph = dot(p, dir) * freq + uTime * speed;
    return dir * cos(ph) * amp * freq;
  }
  float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  void main() {
    vec2 p = vWorld.xz;
    vec2 g = wave(p, normalize(vec2(1.0, 0.3)), 0.55, 1.1, 0.06)
           + wave(p, normalize(vec2(-0.4, 1.0)), 0.9, 1.6, 0.035)
           + wave(p, normalize(vec2(0.7, -0.8)), 1.7, 2.3, 0.018);
    float n = noise(p * 2.2 + uTime * 0.35) - noise(p * 2.2 + vec2(1.7, 0.0) + uTime * 0.35);
    g += vec2(n, -n) * 0.018;
    vec3 N = normalize(vec3(-g.x, 1.0, -g.y));
    vec3 V = normalize(cameraPosition - vWorld);
    vec3 R = reflect(-V, N);
    // Reflected dusk sky (same gradient as the sky dome).
    float h = clamp(R.y, 0.0, 1.0);
    vec3 sky = mix(uHorizon, uZenith, smoothstep(0.05, 0.6, h));
    float sunR = max(dot(R, normalize(uSunDir)), 0.0);
    sky += uSun * (pow(sunR, 220.0) * 3.0 + pow(sunR, 12.0) * 0.3);
    float fres = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
    // Planar mirror (rendered by <Lake>) distorted by the wave normal;
    // the procedural sky is the fallback on devices without it.
    vec4 ruv = vReflUv;
    ruv.xy += N.xz * 0.12 * ruv.w;
    vec3 mirror = texture2DProj(tReflection, ruv).rgb;
    vec3 refl = mix(sky, mirror, uHasReflection);
    vec3 body = mix(uShallow, uDeep, smoothstep(0.0, 0.6, length(vUv - 0.5) * 2.0));
    vec3 col = mix(body, refl, clamp(fres * 1.25 + 0.6 * uHasReflection, 0.0, 0.96));
    // Long shimmering reflections of the mela / palace lights (HDR -> bloom).
    for (int i = 0; i < 6; i++) {
      // A light's reflection runs along the line from below the light toward
      // the viewer; brightness falls off with the distance from that line.
      vec2 a = uLights[i].xz;
      vec2 dirLine = normalize(cameraPosition.xz - a);
      vec2 ap = p - a;
      float along = dot(ap, dirLine);
      float perp = length(ap - dirLine * along);
      float wobble = 0.65 + 0.35 * sin(along * 5.0 - uTime * 3.0 + float(i) * 2.1) + n * 0.6;
      float streak = exp(-perp * perp * 2.2) * smoothstep(0.0, 1.5, along) * smoothstep(26.0, 4.0, along);
      col += uLightCol[i] * streak * wobble * mix(1.4, 0.5, uHasReflection);
    }
    // Shoreline foam.
    float edge = smoothstep(0.42, 0.5, length(vUv - 0.5));
    col = mix(col, vec3(0.75, 0.68, 0.62), edge * 0.12 * (0.5 + 0.5 * noise(p * 6.0 + uTime)));
    float fogF = 1.0 - exp(-pow(uFogDensity * length(cameraPosition - vWorld), 2.0));
    col = mix(col, uFogColor, fogF);
    gl_FragColor = vec4(col, 1.0);
  }
`;

export interface LakeProps {
  center: [number, number];
  radius: [number, number];
  lights: Array<{ pos: [number, number, number]; color: string }>;
  fogDensity: number;
  /** Width of the mirror render target in px (0 = no planar reflection). */
  reflectionSize: number;
}

const WATER_Y = 0.06;

/** Badkhal Lake: an elliptical water surface with a custom shader. */
export function Lake({ center, radius, lights, fogDensity, reflectionSize }: LakeProps) {
  const mat = React.useMemo(() => {
    const L = Array.from({ length: 6 }, (_, i) => new THREE.Vector3(...(lights[i]?.pos ?? [0, -100, 0])));
    const C = Array.from({ length: 6 }, (_, i) => new THREE.Color(lights[i]?.color ?? "#000000"));
    return new THREE.ShaderMaterial({
      vertexShader: waterVertex,
      fragmentShader: waterFragment,
      toneMapped: false,
      uniforms: {
        uTime: { value: 0 },
        uZenith: { value: DUSK.zenith },
        uHorizon: { value: DUSK.horizon },
        uSun: { value: DUSK.sun },
        uSunDir: { value: DUSK.sunDir },
        uDeep: { value: new THREE.Color("#0d2a3a") },
        uShallow: { value: new THREE.Color("#2b5d66") },
        uFogColor: { value: DUSK.fog },
        uFogDensity: { value: fogDensity },
        uLights: { value: L },
        uLightCol: { value: C },
        tReflection: { value: null },
        uHasReflection: { value: 0 },
        uTexMatrix: { value: new THREE.Matrix4() },
      },
    });
  }, [lights, fogDensity]);

  // Planar reflection: a camera mirrored across the water plane renders the
  // scene (minus the water, clipped to above the surface) into a small target.
  type Mirror = { rt: THREE.WebGLRenderTarget; cam: THREE.PerspectiveCamera; clip: THREE.Plane; bias: THREE.Matrix4; target: THREE.Vector3 };
  const mirrorRef = React.useRef<Mirror | null>(null);
  React.useEffect(() => {
    if (!reflectionSize) return;
    const m: Mirror = {
      rt: new THREE.WebGLRenderTarget(reflectionSize, Math.round(reflectionSize * 0.56), { type: THREE.HalfFloatType }),
      cam: new THREE.PerspectiveCamera(),
      clip: new THREE.Plane(new THREE.Vector3(0, 1, 0), -WATER_Y),
      bias: new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1),
      target: new THREE.Vector3(),
    };
    mirrorRef.current = m;
    return () => {
      mirrorRef.current = null;
      m.rt.dispose();
    };
  }, [reflectionSize]);
  const mesh = React.useRef<THREE.Mesh>(null);
  useFrame((state, dt) => {
    const water = mesh.current;
    const m = water?.material as THREE.ShaderMaterial | undefined;
    if (!water || !m) return;
    m.uniforms.uTime.value += dt;
    const mirror = mirrorRef.current;
    if (!mirror) return;
    const target = mirror.target;
    const { gl, scene, camera } = state;
    const cam = camera as THREE.PerspectiveCamera;
    // Mirror the eye and its look target across y = WATER_Y.
    mirror.cam.position.set(cam.position.x, 2 * WATER_Y - cam.position.y, cam.position.z);
    cam.getWorldDirection(target).multiplyScalar(10).add(cam.position);
    target.y = 2 * WATER_Y - target.y;
    mirror.cam.up.set(0, -1, 0);
    mirror.cam.lookAt(target);
    mirror.cam.fov = cam.fov;
    mirror.cam.aspect = mirror.rt.width / mirror.rt.height;
    mirror.cam.near = cam.near;
    mirror.cam.far = cam.far;
    mirror.cam.updateProjectionMatrix();
    mirror.cam.updateMatrixWorld();
    m.uniforms.uTexMatrix.value.copy(mirror.bias).multiply(mirror.cam.projectionMatrix).multiply(mirror.cam.matrixWorldInverse);
    water.visible = false;
    const prevTarget = gl.getRenderTarget();
    const prevClip = gl.clippingPlanes;
    const prevShadow = gl.shadowMap.autoUpdate;
    gl.shadowMap.autoUpdate = false;
    gl.clippingPlanes = [mirror.clip];
    gl.setRenderTarget(mirror.rt);
    gl.clear();
    gl.render(scene, mirror.cam);
    gl.setRenderTarget(prevTarget);
    gl.clippingPlanes = prevClip;
    gl.shadowMap.autoUpdate = prevShadow;
    water.visible = true;
    m.uniforms.tReflection.value = mirror.rt.texture;
    m.uniforms.uHasReflection.value = 1;
  });
  return (
    <mesh ref={mesh} material={mat} position={[center[0], WATER_Y, center[1]]} rotation-x={-Math.PI / 2} scale={[radius[0], radius[1], 1]} receiveShadow>
      <circleGeometry args={[1, 96]} />
    </mesh>
  );
}
