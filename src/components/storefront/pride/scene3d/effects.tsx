"use client";

import * as React from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";
import {
  BloomEffect,
  EffectComposer,
  EffectPass,
  RenderPass,
  SMAAEffect,
  ToneMappingEffect,
  ToneMappingMode,
  VignetteEffect,
} from "postprocessing";

/**
 * Post-processing and environment, wired directly on `postprocessing` and
 * three's PMREM (instead of the React wrapper libraries, which pulled ~100 KB
 * of effects and HDR loaders this scene never uses).
 */

/** HDR pipeline: bloom (half resolution) -> vignette -> ACES tone map (-> SMAA). */
export function PostFX({ tier }: { tier: "low" | "high" }) {
  const { gl, scene, camera, size, viewport } = useThree();
  const composer = React.useMemo(() => {
    const c = new EffectComposer(gl, { frameBufferType: THREE.HalfFloatType });
    c.addPass(new RenderPass(scene, camera));
    const bloom = new BloomEffect({
      mipmapBlur: true,
      luminanceThreshold: 1.0,
      luminanceSmoothing: 0.25,
      intensity: tier === "high" ? 0.9 : 0.75,
      radius: 0.72,
      resolutionScale: 0.5,
    });
    const effects = [bloom, new VignetteEffect({ offset: 0.28, darkness: 0.62 }), new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC })];
    c.addPass(new EffectPass(camera, ...effects));
    // SMAA after tone mapping (it works on display-referred colour).
    if (tier === "high") c.addPass(new EffectPass(camera, new SMAAEffect()));
    return c;
  }, [gl, scene, camera, tier]);

  React.useEffect(() => () => composer.dispose(), [composer]);
  React.useEffect(() => {
    composer.setSize(size.width, size.height, false);
  }, [composer, size.width, size.height, viewport.dpr]);

  // Priority 1: we take over rendering from the default loop.
  useFrame((_, dt) => composer.render(dt), 1);
  return null;
}

/**
 * Image-based lighting for the PBR materials, from a tiny procedural "studio":
 * a warm horizon band (the dusk), a cool sky dome and a side key, prefiltered
 * with PMREM once. No HDR file is downloaded.
 */
export function ProceduralEnvironment() {
  const get = useThree((st) => st.get);
  React.useEffect(() => {
    const { gl, scene } = get();
    const envScene = new THREE.Scene();
    const add = (color: string, intensity: number, w: number, h: number, pos: [number, number, number], rot: [number, number, number]) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), side: THREE.DoubleSide }));
      m.position.set(...pos);
      m.rotation.set(...rot);
      envScene.add(m);
    };
    envScene.background = new THREE.Color("#141a2c");
    add("#ff9a5c", 3.2, 220, 10, [0, 3, -60], [0, 0, 0]);
    add("#3a4f86", 0.9, 220, 220, [0, 70, 0], [Math.PI / 2, 0, 0]);
    add("#ffcf9a", 1.4, 80, 12, [-60, 8, 0], [0, Math.PI / 2, 0]);
    add("#26324f", 0.6, 220, 30, [0, 10, 60], [0, Math.PI, 0]);
    const pmrem = new THREE.PMREMGenerator(gl);
    const rt = pmrem.fromScene(envScene, 0.04);
    const prev = scene.environment;
    scene.environment = rt.texture;
    return () => {
      scene.environment = prev;
      rt.dispose();
      pmrem.dispose();
      envScene.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          (o.material as THREE.Material).dispose();
        }
      });
    };
  }, [get]);
  return null;
}

/**
 * Drops the resolution once if the scene can't hold ~45 fps for two 2-second
 * windows in a row (slow phones, battery saver). One-way: no flip-flopping.
 */
export function FpsGuard({ onSlow }: { onSlow: () => void }) {
  const acc = React.useRef({ t: 0, frames: 0, slow: 0, done: false });
  useFrame((_, dt) => {
    const a = acc.current;
    if (a.done) return;
    a.t += dt;
    a.frames += 1;
    if (a.t < 2) return;
    const fps = a.frames / a.t;
    a.t = 0;
    a.frames = 0;
    a.slow = fps < 45 ? a.slow + 1 : 0;
    if (a.slow >= 2) {
      a.done = true;
      onSlow();
    }
  });
  return null;
}
