"use client";

import { useRef, type RefObject } from "react";
import { Float } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import type { Group } from "three";
import {
  HUB_COLORS,
  createDaySphereMaterial,
  createBeamMaterial,
  createFloorMaterial,
  createGlassMaterial,
  createGlowMaterial,
  createPedestalMaterial,
  createPlasmaMaterial,
  createPlatformMaterial,
  createRingMaterial,
  useHubMaterial,
} from "./hub-materials";

const SPHERE_RADIUS = 1.72;
const PLATFORM_Y = -1.92;

type Vec3 = [number, number, number];

// Rings are a tilted torus inside a group rotated about the view axis, so the
// tilt reads as "lower-left to upper-right" like the reference.
const ENERGY_RINGS = [
  { radius: 2.62, tube: 0.024, tiltX: -1.33, tiltZ: 0.28, colorA: HUB_COLORS.cyan, colorB: HUB_COLORS.white, intensity: 1.7, speed: 0.07, arcs: 1 },
  { radius: 2.4, tube: 0.014, tiltX: -1.42, tiltZ: 0.1, colorA: HUB_COLORS.violet, colorB: HUB_COLORS.pink, intensity: 1.15, speed: -0.05, arcs: 1 },
] as const;

const BUBBLES: Array<{ position: Vec3; radius: number; phase: number }> = [
  { position: [-1.76, 1.62, 0.3], radius: 0.13, phase: 0.4 },
  { position: [2.28, 1.66, 0.1], radius: 0.11, phase: 2.2 },
  { position: [1.52, -1.32, 0.6], radius: 0.13, phase: 3.9 },
  { position: [-2.05, -0.86, 0.2], radius: 0.075, phase: 1.5 },
];

function EnergyRing({ ring, light }: { ring: (typeof ENERGY_RINGS)[number]; light: boolean }) {
  const line = useHubMaterial(() =>
    createRingMaterial({
      colorA: light ? "#4F7BFF" : ring.colorA,
      colorB: light ? "#8B6CFF" : ring.colorB,
      intensity: ring.intensity * (light ? 0.95 : 1),
      speed: ring.speed,
      arcs: ring.arcs,
      daylight: light,
    }),
  );
  const glow = useHubMaterial(() =>
    createRingMaterial({
      colorA: light ? "#4F7BFF" : ring.colorA,
      colorB: light ? "#8B6CFF" : ring.colorB,
      intensity: ring.intensity * (light ? 0.13 : 0.3),
      speed: ring.speed,
      arcs: ring.arcs,
      softness: 2.6,
      daylight: light,
    }),
  );

  return (
    <group rotation={[0, 0, ring.tiltZ]}>
      <group rotation={[ring.tiltX, 0, 0]}>
        <mesh material={line}>
          <torusGeometry args={[ring.radius, ring.tube, 10, 240]} />
        </mesh>
        <mesh material={glow}>
          <torusGeometry args={[ring.radius, ring.tube * 7, 10, 240]} />
        </mesh>
      </group>
    </group>
  );
}

function DaylightSphere({ spinRef }: { spinRef: RefObject<Group | null> }) {
  const surface = useHubMaterial(createDaySphereMaterial);
  return (
    <group ref={spinRef}>
      <mesh material={surface}>
        <sphereGeometry args={[SPHERE_RADIUS, 64, 48]} />
      </mesh>
    </group>
  );
}

function HolographicSphere({ spinRef }: { spinRef: RefObject<Group | null> }) {
  const glassFront = useHubMaterial(() => createGlassMaterial());
  const glassBack = useHubMaterial(() => createGlassMaterial({ back: true, strength: 0.3 }));
  const plasma = useHubMaterial(() => createPlasmaMaterial());
  const coreGlow = useHubMaterial(() => createGlowMaterial("#C9F2FF", 0.95, 2.3));
  const innerGlow = useHubMaterial(() => createGlowMaterial(HUB_COLORS.blue, 0.26, 1.6));

  return (
    <group>
      <group ref={spinRef}>
        <mesh scale={0.985}>
          <sphereGeometry args={[SPHERE_RADIUS, 64, 48]} />
          <meshPhysicalMaterial
            color="#082F72"
            emissive="#063D9C"
            emissiveIntensity={0.28}
            roughness={0.16}
            metalness={0.04}
            transmission={0.8}
            thickness={1.25}
            ior={1.24}
            clearcoat={1}
            clearcoatRoughness={0.1}
            transparent
            opacity={0.44}
          />
        </mesh>
        <mesh scale={0.72}>
          <sphereGeometry args={[SPHERE_RADIUS, 48, 32]} />
          <meshBasicMaterial color="#168BFF" transparent opacity={0.09} depthWrite={false} />
        </mesh>
        <mesh material={glassBack}>
          <sphereGeometry args={[SPHERE_RADIUS * 0.995, 64, 48]} />
        </mesh>
        <mesh material={plasma} scale={0.8}>
          <sphereGeometry args={[SPHERE_RADIUS, 48, 32]} />
        </mesh>
        <mesh material={glassFront}>
          <sphereGeometry args={[SPHERE_RADIUS, 64, 48]} />
        </mesh>
      </group>
      <mesh material={innerGlow} position={[0, 0, -1.35]}>
        <planeGeometry args={[SPHERE_RADIUS * 2.1, SPHERE_RADIUS * 2.1]} />
      </mesh>
      <mesh material={coreGlow} position={[0, 0.02, -1.3]}>
        <planeGeometry args={[2.5, 2.5]} />
      </mesh>
    </group>
  );
}

function CoreHalo() {
  const blue = useHubMaterial(() => createGlowMaterial("#1E6BFF", 0.34, 1.9));
  const violet = useHubMaterial(() => createGlowMaterial(HUB_COLORS.violet, 0.2, 2.2));
  const cyan = useHubMaterial(() => createGlowMaterial(HUB_COLORS.cyan, 0.16, 2.6));

  return (
    <group>
      <mesh material={blue} position={[0, 0, -1.6]}>
        <planeGeometry args={[8.4, 8.4]} />
      </mesh>
      <mesh material={violet} position={[0.9, -0.5, -1.4]}>
        <planeGeometry args={[6.4, 6.4]} />
      </mesh>
      <mesh material={cyan} position={[-0.8, 0.6, -1.2]}>
        <planeGeometry args={[5.4, 5.4]} />
      </mesh>
    </group>
  );
}

function EnergyPlatform({ light }: { light: boolean }) {
  const disc = useHubMaterial(() => createPlatformMaterial(light ? 0.68 : 1, light));
  const outerDisc = useHubMaterial(() => createPlatformMaterial(light ? 0.22 : 0.35, light));
  const floor = useHubMaterial(() => createFloorMaterial(light));
  const pedestal = useHubMaterial(() => createPedestalMaterial(light ? 0.72 : 1, light));
  const lowerRim = useHubMaterial(() => createPedestalMaterial(light ? 0.32 : 0.45, light));
  const beam = useHubMaterial(() => createBeamMaterial(light));
  const baseGlow = useHubMaterial(() => createGlowMaterial(HUB_COLORS.sky, light ? 0.18 : 0.55, 1.8));

  return (
    <group position={[0, PLATFORM_Y, 0]}>
      <mesh material={floor} position={[0, -0.34, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[11, 11]} />
      </mesh>
      <mesh material={outerDisc} position={[0, -0.2, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[4.9, 4.9]} />
      </mesh>
      <mesh material={lowerRim} position={[0, -0.16, 0]}>
        <cylinderGeometry args={[1.78, 1.84, 0.06, 128, 1, true]} />
      </mesh>
      <mesh material={pedestal} position={[0, -0.08, 0]}>
        <cylinderGeometry args={[1.5, 1.6, 0.16, 128, 1, true]} />
      </mesh>
      <mesh material={disc} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[3.9, 3.9]} />
      </mesh>
      <mesh material={beam} position={[0, 0.4, 0]}>
        <cylinderGeometry args={[1.0, 1.42, 0.8, 64, 1, true]} />
      </mesh>
      <mesh visible={!light} material={baseGlow} position={[0, 0.05, 0.4]} scale={[1, 0.34, 1]}>
        <planeGeometry args={[4, 4]} />
      </mesh>
    </group>
  );
}

function FloatingNodes({ reducedMotion, light }: { reducedMotion: boolean; light: boolean }) {
  const bubbleGlass = useHubMaterial(() => light ? createDaySphereMaterial() : createGlassMaterial({ strength: 1.25 }));
  const bubbleGlow = useHubMaterial(() => createGlowMaterial(HUB_COLORS.cyan, light ? 0.16 : 0.5, 2.4));
  const bubbleRefs = useRef<Array<Group | null>>([]);

  useFrame(({ clock }) => {
    if (reducedMotion) return;
    const time = clock.elapsedTime;
    BUBBLES.forEach((config, index) => {
      const bubble = bubbleRefs.current[index];
      if (!bubble) return;
      bubble.position.y = config.position[1] + Math.sin(time * 0.7 + config.phase) * 0.08;
    });
  });

  return (
    <group>
      {BUBBLES.map((config, index) => (
        <group
          key={index}
          ref={(group) => {
            bubbleRefs.current[index] = group;
          }}
          position={config.position}
        >
          <mesh visible={!light} material={bubbleGlow}>
            <planeGeometry args={[config.radius * 6, config.radius * 6]} />
          </mesh>
          <mesh material={bubbleGlass}>
            <sphereGeometry args={[config.radius, 24, 16]} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

export function MartechCore({ reducedMotion, light }: { reducedMotion: boolean; light: boolean }) {
  const sphereRef = useRef<Group>(null);
  const ringsRef = useRef<Group>(null);

  useFrame(({ clock }, delta) => {
    if (reducedMotion) return;
    if (sphereRef.current) sphereRef.current.rotation.y += delta * 0.08;
    if (ringsRef.current) {
      ringsRef.current.rotation.y = Math.sin(clock.elapsedTime * 0.12) * 0.1;
      ringsRef.current.rotation.x = Math.sin(clock.elapsedTime * 0.09 + 1) * 0.04;
    }
  });

  return (
    <group>
      {!light && <CoreHalo />}
      <EnergyPlatform light={light} />
      <Float
        speed={reducedMotion ? 0 : 1}
        floatIntensity={reducedMotion ? 0 : 0.1}
        rotationIntensity={0}
      >
        {light ? <DaylightSphere spinRef={sphereRef} /> : <HolographicSphere spinRef={sphereRef} />}
        <group ref={ringsRef}>
          {ENERGY_RINGS.map((ring, index) => (
            <EnergyRing key={index} ring={ring} light={light} />
          ))}
        </group>
      </Float>
      <FloatingNodes reducedMotion={reducedMotion} light={light} />
    </group>
  );
}
