"use client";

import { useMemo, useRef, type RefObject } from "react";
import { Sparkles } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import {
  type BufferAttribute,
  type BufferGeometry,
  type Group,
  type NormalOrGLBufferAttributes,
  type Points,
} from "three";
import { MartechCore } from "./martech-core";
import { PlatformOrbit, type OrbitDomState } from "./platform-orbit";
import {
  HUB_COLORS,
  createGlowMaterial,
  createPointsMaterial,
  createRingMaterial,
  hubRandom,
  hubTime,
  srgb,
  useHubMaterial,
} from "./hub-materials";

const STAR_COUNT = 120;
const SCENE_CENTER_Y = 0.68;
const STAR_PALETTE = ["#DCEBFF", "#8FD3FF", "#5BA8FF", "#B9A2FF"].map(
  (hex) => srgb(hex),
);

function createStarAttributes() {
  const positions = new Float32Array(STAR_COUNT * 3);
  const colors = new Float32Array(STAR_COUNT * 3);
  const sizes = new Float32Array(STAR_COUNT);
  const phases = new Float32Array(STAR_COUNT);
  for (let index = 0; index < STAR_COUNT; index += 1) {
    positions[index * 3] = (hubRandom(index, 1.7) - 0.5) * 22;
    positions[index * 3 + 1] = (hubRandom(index, 4.2) - 0.5) * 12;
    positions[index * 3 + 2] = -1.5 - hubRandom(index, 8.6) * 6;
    const color = STAR_PALETTE[Math.floor(hubRandom(index, 2.9) * STAR_PALETTE.length)];
    colors.set([color.r, color.g, color.b], index * 3);
    const bright = hubRandom(index, 6.1) > 0.92;
    sizes[index] = bright ? 3.2 + hubRandom(index, 7.3) * 2.2 : 0.9 + hubRandom(index, 7.3) * 1.5;
    phases[index] = hubRandom(index, 9.4);
  }
  return { positions, colors, sizes, phases };
}

const STAR_ATTRIBUTES = createStarAttributes();

type HubPoints = Points<BufferGeometry<NormalOrGLBufferAttributes>>;

function Starfield({ reducedMotion, light }: { reducedMotion: boolean; light: boolean }) {
  const groupRef = useRef<Group>(null);
  const pointsRef = useRef<HubPoints>(null);
  const material = useHubMaterial(() => createPointsMaterial(light ? 0.25 : 0.65, light));

  useFrame(({ gl }, delta) => {
    const points = pointsRef.current;
    if (points) {
      (points.material as typeof material).uniforms.uPixelRatio.value = gl.getPixelRatio();
    }
    if (!groupRef.current || reducedMotion) return;
    groupRef.current.rotation.z += delta * 0.006;
  });

  return (
    <group ref={groupRef}>
      <points ref={pointsRef} material={material}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[STAR_ATTRIBUTES.positions, 3]} />
          <bufferAttribute attach="attributes-aColor" args={[STAR_ATTRIBUTES.colors, 3]} />
          <bufferAttribute attach="attributes-aSize" args={[STAR_ATTRIBUTES.sizes, 1]} />
          <bufferAttribute attach="attributes-aPhase" args={[STAR_ATTRIBUTES.phases, 1]} />
        </bufferGeometry>
      </points>
    </group>
  );
}

const BEADS_PER_TRAIL = 4;

// One attribute set per trail, built once so re-renders never recreate them.
const BEAD_ATTRIBUTES = [0, 1].map((trailIndex) => {
  const colors = new Float32Array(BEADS_PER_TRAIL * 3);
  const sizes = new Float32Array(BEADS_PER_TRAIL);
  const phases = new Float32Array(BEADS_PER_TRAIL);
  const cyan = srgb(HUB_COLORS.cyan);
  const violet = srgb(HUB_COLORS.violet);
  for (let index = 0; index < BEADS_PER_TRAIL; index += 1) {
    const color = (index + trailIndex) % 2 === 0 ? cyan : violet;
    colors.set([color.r, color.g, color.b], index * 3);
    sizes[index] = index % 3 === 0 ? 9 : 6.5;
    phases[index] = hubRandom(index + trailIndex * BEADS_PER_TRAIL, 3.3);
  }
  return { colors, sizes, phases };
});

type TrailConfig = {
  radiusX: number;
  radiusY: number;
  rotation: [number, number, number];
  colorA: string;
  colorB: string;
  intensity: number;
  speed: number;
};

function OrbitTrail({ trail, light }: { trail: TrailConfig; light: boolean }) {
  const line = useHubMaterial(() =>
    createRingMaterial({
      colorA: trail.colorA,
      colorB: trail.colorB,
      intensity: trail.intensity,
      speed: trail.speed,
      arcs: 2,
      depthRange: 1.5,
      daylight: light,
    }),
  );
  const glow = useHubMaterial(() =>
    createRingMaterial({
      colorA: trail.colorA,
      colorB: trail.colorB,
      intensity: trail.intensity * 0.2,
      speed: trail.speed,
      arcs: 2,
      depthRange: 1.5,
      softness: 2.6,
      daylight: light,
    }),
  );

  return (
    <group rotation={trail.rotation}>
      <group scale={[1, trail.radiusY / trail.radiusX, 1]}>
        <mesh material={line}>
          <torusGeometry args={[trail.radiusX, 0.011, 8, 320]} />
        </mesh>
        <mesh material={glow}>
          <torusGeometry args={[trail.radiusX, 0.06, 8, 320]} />
        </mesh>
      </group>
    </group>
  );
}

function OrbitTrails({
  light,
  radiusX,
  radiusY,
  centerY,
  reducedMotion,
}: {
  light: boolean;
  radiusX: number;
  radiusY: number;
  centerY: number;
  reducedMotion: boolean;
}) {
  const trails = useMemo<TrailConfig[]>(
    () => [
      {
        radiusX: radiusX * 1.02,
        radiusY: radiusY * 1.06,
        rotation: [0.32, 0, 0.06],
        colorA: light ? "#4F7BFF" : HUB_COLORS.blue,
        colorB: light ? "#159DBD" : HUB_COLORS.cyan,
        intensity: light ? 1.05 : 1.0,
        speed: 0.025,
      },
      {
        radiusX: radiusX * 0.94,
        radiusY: radiusY * 1.2,
        rotation: [0.42, 0, -0.1],
        colorA: light ? "#8B6CFF" : HUB_COLORS.violet,
        colorB: light ? "#4F7BFF" : HUB_COLORS.blue,
        intensity: light ? 0.95 : 0.8,
        speed: -0.02,
      },
    ],
    [radiusX, radiusY, light],
  );
  const beadsRefs = useRef<Array<HubPoints | null>>([]);
  const beadMaterial = useHubMaterial(() => createPointsMaterial(light ? 0.12 : 0.35, light));
  const beadPositions = useMemo(
    () => trails.map(() => new Float32Array(BEADS_PER_TRAIL * 3)),
    [trails],
  );

  useFrame(({ clock, gl }) => {
    const time = reducedMotion ? 0 : clock.elapsedTime;
    trails.forEach((trail, trailIndex) => {
      const points = beadsRefs.current[trailIndex];
      if (!points) return;
      (points.material as typeof beadMaterial).uniforms.uPixelRatio.value = gl.getPixelRatio();
      const position = points.geometry.getAttribute("position") as BufferAttribute;
      const direction = trailIndex === 0 ? 1 : -1;
      for (let index = 0; index < BEADS_PER_TRAIL; index += 1) {
        const angle =
          (index / BEADS_PER_TRAIL) * Math.PI * 2 +
          trailIndex * 0.7 +
          time * 0.05 * direction;
        position.setXYZ(
          index,
          Math.cos(angle) * trail.radiusX,
          Math.sin(angle) * trail.radiusY,
          0,
        );
      }
      position.needsUpdate = true;
    });
  });

  return (
    <group position={[0, centerY, 0]}>
      {trails.map((trail, trailIndex) => (
        <group key={trailIndex}>
          <OrbitTrail trail={trail} light={light} />
          <group rotation={trail.rotation}>
            <points
              ref={(points) => {
                beadsRefs.current[trailIndex] = points;
              }}
              material={beadMaterial}
              frustumCulled={false}
            >
              <bufferGeometry>
                <bufferAttribute attach="attributes-position" args={[beadPositions[trailIndex], 3]} />
                <bufferAttribute attach="attributes-aColor" args={[BEAD_ATTRIBUTES[trailIndex].colors, 3]} />
                <bufferAttribute attach="attributes-aSize" args={[BEAD_ATTRIBUTES[trailIndex].sizes, 1]} />
                <bufferAttribute attach="attributes-aPhase" args={[BEAD_ATTRIBUTES[trailIndex].phases, 1]} />
              </bufferGeometry>
            </points>
          </group>
        </group>
      ))}
    </group>
  );
}

function BackgroundGlow() {
  const deep = useHubMaterial(() => createGlowMaterial("#123C9C", 0.32, 1.5));
  const violet = useHubMaterial(() => createGlowMaterial("#4A2A9E", 0.16, 1.8));

  return (
    <group>
      <mesh material={deep} position={[0, 0, -5]}>
        <planeGeometry args={[18, 14]} />
      </mesh>
      <mesh material={violet} position={[-5.5, -3, -4.5]}>
        <planeGeometry args={[9, 9]} />
      </mesh>
    </group>
  );
}

function SceneContent({
  light,
  reducedMotion,
  selectedId,
  hoveredId,
  orbitDomState,
}: {
  light: boolean;
  reducedMotion: boolean;
  selectedId: string | null;
  hoveredId: string | null;
  orbitDomState: RefObject<OrbitDomState>;
}) {
  const { viewport } = useThree();
  // Light and dark intentionally share one fixed orbit composition.
  // Only their materials and colors differ.
  const radiusX = viewport.width < 11
    ? Math.min(2.85, Math.max(2.05, viewport.width * 0.275))
    : Math.min(4.85, viewport.width * 0.34);
  const radiusY = viewport.width < 11 ? 1.85 : 2.2;

  useFrame((_state, delta) => {
    if (reducedMotion) return;
    hubTime.value += Math.min(delta, 1 / 20);
  });

  return (
    <>
      {!light && <BackgroundGlow />}
      <Starfield reducedMotion={reducedMotion} light={light} />
      <ambientLight intensity={light ? 1.15 : 0.5} color={light ? "#D7E7F0" : "#70A7FF"} />
      <directionalLight position={[-3, 5, 6]} intensity={light ? 0.9 : 1.35} color={light ? "#F0F6FA" : "#C5EDFF"} />
      <pointLight position={[2.8, -0.4, 3.5]} intensity={light ? 0.65 : 2.4} color="#2A7FFF" distance={9} />
      <pointLight position={[-3, -1, 2.5]} intensity={light ? 0.42 : 1.45} color="#8B5CFF" distance={8} />
      <OrbitTrails
        light={light}
        radiusX={radiusX}
        radiusY={radiusY}
        centerY={SCENE_CENTER_Y}
        reducedMotion={reducedMotion}
      />
      <Sparkles
        count={24}
        scale={[7.5, 5, 2.5]}
        position={[0, SCENE_CENTER_Y + 0.1, 0.6]}
        size={2.4}
        speed={reducedMotion ? 0 : 0.28}
        noise={0.6}
        opacity={light ? 0.22 : 0.58}
        color={light ? "#4F7BFF" : "#9FE3FF"}
      />

      <group position={[0, SCENE_CENTER_Y, 0]}>
        <MartechCore key={light ? "day" : "night"} light={light} reducedMotion={reducedMotion || selectedId !== null} />
      </group>
      <PlatformOrbit
        light={light}
        radiusX={radiusX}
        radiusY={radiusY}
        centerY={SCENE_CENTER_Y}
        reducedMotion={reducedMotion}
        selectedId={selectedId}
        hoveredId={hoveredId}
        orbitDomState={orbitDomState}
      />
    </>
  );
}

export function PlatformScene({
  light,
  reducedMotion,
  selectedId,
  hoveredId,
  orbitDomState,
}: {
  light: boolean;
  reducedMotion: boolean;
  selectedId: string | null;
  hoveredId: string | null;
  orbitDomState: RefObject<OrbitDomState>;
}) {
  return (
    <Canvas
      flat
      dpr={[1, 1.5]}
      camera={{ position: [0, 0.2, 10], fov: 45, near: 0.1, far: 50 }}
      gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
      frameloop={reducedMotion ? "demand" : "always"}
      style={{ background: "transparent" }}
    >
      <SceneContent
        light={light}
        reducedMotion={reducedMotion}
        selectedId={selectedId}
        hoveredId={hoveredId}
        orbitDomState={orbitDomState}
      />
    </Canvas>
  );
}
