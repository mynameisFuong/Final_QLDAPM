"use client";

import { forwardRef, useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { MathUtils, type Group, type Mesh, type ShaderMaterial } from "three";
import { createCardGlowMaterial } from "./hub-materials";
import type { PlatformConfig } from "../platforms.config";

type PlatformNodeProps = {
  platform: PlatformConfig;
  emphasized: boolean;
  light: boolean;
};

// Halo plane sized to sit just outside the DOM card that tracks this node.
const GLOW_PLANE: [number, number] = [5.2, 3.4];
const CARD_HALF_SIZE: [number, number] = [1.6, 0.82];

export const PlatformNode = forwardRef<Group, PlatformNodeProps>(
  function PlatformNode({ platform, emphasized, light }, ref) {
    const glowRef = useRef<Mesh>(null);
    const material = useMemo(
      () => createCardGlowMaterial(platform.glow, GLOW_PLANE, CARD_HALF_SIZE),
      [platform.glow],
    );
    useEffect(() => () => material.dispose(), [material]);

    useFrame((_state, delta) => {
      if (light) return;
      const glow = glowRef.current;
      if (!glow) return;
      const uniforms = (glow.material as ShaderMaterial).uniforms;
      uniforms.uIntensity.value = MathUtils.damp(
        uniforms.uIntensity.value,
        emphasized ? 0.62 : 0.24,
        8,
        Math.min(delta, 1 / 20),
      );
    });

    return (
      <group ref={ref}>
        <mesh visible={!light} ref={glowRef} material={material} position={[0, 0, -0.05]}>
          <planeGeometry args={GLOW_PLANE} />
        </mesh>
      </group>
    );
  },
);
