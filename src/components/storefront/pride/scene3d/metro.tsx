"use client";

import * as React from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";

import { mergeProjected, place } from "./geometry";
import type { PbrSet } from "./textures";

const SPAN = 240;
const DECK_Y = 8;

/**
 * Delhi Metro Violet Line viaduct with a train gliding across: instanced
 * T-piers, a merged deck with parapets, and a six-car train whose window
 * band and headlights are emissive (bloom gives the evening glow).
 */
export function Metro({ concrete, z }: { concrete: PbrSet; z: number }) {
  const piers = React.useRef<THREE.InstancedMesh>(null);
  const train = React.useRef<THREE.Group>(null);
  const pierCount = Math.floor(SPAN / 12) + 1;

  const deck = React.useMemo(() => {
    const parts = [
      place(new THREE.BoxGeometry(SPAN, 0.9, 4.2), [0, DECK_Y, 0]),
      place(new THREE.BoxGeometry(SPAN, 0.7, 0.18), [0, DECK_Y + 0.8, 2.0]),
      place(new THREE.BoxGeometry(SPAN, 0.7, 0.18), [0, DECK_Y + 0.8, -2.0]),
      // Underside girder for depth.
      place(new THREE.BoxGeometry(SPAN, 0.6, 2.4), [0, DECK_Y - 0.7, 0]),
    ];
    return mergeProjected(parts, 0.3);
  }, []);

  const pierGeo = React.useMemo(
    () =>
      mergeProjected(
        [
          place(new THREE.CylinderGeometry(0.7, 0.85, DECK_Y - 1, 14), [0, (DECK_Y - 1) / 2, 0]),
          place(new THREE.BoxGeometry(1.4, 0.9, 4.6), [0, DECK_Y - 1.1, 0]),
        ],
        0.4,
      ),
    [],
  );

  React.useLayoutEffect(() => {
    const m = new THREE.Matrix4();
    for (let i = 0; i < pierCount; i++) {
      m.makeTranslation(-SPAN / 2 + i * 12, 0, 0);
      piers.current!.setMatrixAt(i, m);
    }
    piers.current!.instanceMatrix.needsUpdate = true;
  }, [pierCount]);

  // Train: one car = body + roof + emissive window band; 6 cars.
  const car = React.useMemo(() => {
    const body = new THREE.BoxGeometry(9.4, 2.4, 2.9);
    body.translate(0, DECK_Y + 1.85, 0);
    return body;
  }, []);
  const band = React.useMemo(() => {
    const g = new THREE.BoxGeometry(8.6, 0.75, 3.0);
    g.translate(0, DECK_Y + 2.1, 0);
    return g;
  }, []);
  const stripe = React.useMemo(() => {
    const g = new THREE.BoxGeometry(9.45, 0.22, 2.95);
    g.translate(0, DECK_Y + 1.15, 0);
    return g;
  }, []);

  useFrame((_, dt) => {
    if (!train.current) return;
    train.current.position.x += dt * 9;
    if (train.current.position.x > SPAN / 2 + 40) train.current.position.x = -SPAN / 2 - 40;
  });

  return (
    <group position={[0, 0, z]}>
      <mesh geometry={deck} castShadow receiveShadow>
        <meshStandardMaterial {...concrete} color="#c9c4bd" roughness={0.9} />
      </mesh>
      <instancedMesh ref={piers} args={[pierGeo, undefined, pierCount]} castShadow receiveShadow>
        <meshStandardMaterial {...concrete} color="#b9b3ab" roughness={0.92} />
      </instancedMesh>
      <group ref={train} position={[-30, 0, 0]}>
        {Array.from({ length: 6 }, (_, i) => (
          <group key={i} position={[-i * 9.8, 0, 0]}>
            <mesh geometry={car} castShadow>
              <meshPhysicalMaterial color="#d9dde3" metalness={0.85} roughness={0.28} clearcoat={0.6} clearcoatRoughness={0.2} />
            </mesh>
            <mesh geometry={stripe}>
              <meshStandardMaterial color="#6d2bb5" emissive="#8d3cff" emissiveIntensity={1.6} />
            </mesh>
            <mesh geometry={band}>
              <meshBasicMaterial color={new THREE.Color(5.5, 4.6, 3.2)} toneMapped={false} />
            </mesh>
          </group>
        ))}
        {/* Headlights on the lead car. */}
        <mesh position={[4.8, DECK_Y + 1.3, 0.9]}>
          <sphereGeometry args={[0.22, 10, 8]} />
          <meshBasicMaterial color={new THREE.Color(12, 11, 9)} toneMapped={false} />
        </mesh>
        <mesh position={[4.8, DECK_Y + 1.3, -0.9]}>
          <sphereGeometry args={[0.22, 10, 8]} />
          <meshBasicMaterial color={new THREE.Color(12, 11, 9)} toneMapped={false} />
        </mesh>
      </group>
    </group>
  );
}
