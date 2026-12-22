"use client";

import { useRef, type RefObject } from "react";
import { useFrame } from "@react-three/fiber";
import {
  MathUtils,
  Plane,
  Raycaster,
  Vector2,
  Vector3,
  type Group,
} from "three";
import { PlatformNode } from "./platform-node";
import { platforms } from "../platforms.config";

const ORBIT_SPEED = (Math.PI * 2) / 32;
const CATCH_UP_STIFFNESS = 7;
const CATCH_UP_DAMPING = 5.2;
const MAX_CATCH_UP_SPEED = ORBIT_SPEED * 4;
const CATCH_UP_EPSILON = 0.012;
const VELOCITY_EPSILON = 0.025;
const DRAG_FOLLOW_SPEED = 18;
const REFERENCE_PHASE_OFFSET = (Math.PI * 7) / 9;
let sharedOrbitPhase = REFERENCE_PHASE_OFFSET;

type MotionMode = "ORBITING" | "HOVERED" | "DRAGGING" | "CATCHING_UP";

type PlatformMotion = {
  mode: MotionMode;
  currentAngle: number;
  angularVelocity: number;
};

export type OrbitDragState = {
  platformId: string;
  pointerId: number;
  clientX: number;
  clientY: number;
};

export type OrbitDomState = {
  cards: Array<HTMLDivElement | null>;
  hoveredId: string | null;
  drag: OrbitDragState | null;
};

type PlatformOrbitProps = {
  light: boolean;
  radiusX: number;
  radiusY: number;
  centerY: number;
  reducedMotion: boolean;
  selectedId: string | null;
  hoveredId: string | null;
  orbitDomState: RefObject<OrbitDomState>;
};

export function normalizeAngle(angle: number) {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

export function shortestAngleDelta(current: number, target: number) {
  return normalizeAngle(target - current);
}

function dampAngle(current: number, target: number, lambda: number, delta: number) {
  const difference = shortestAngleDelta(current, target);
  return normalizeAngle(current + MathUtils.damp(0, difference, lambda, delta));
}

function createMotionState(baseAngle = sharedOrbitPhase): PlatformMotion[] {
  return platforms.map((platform) => ({
    mode: "ORBITING",
    currentAngle: normalizeAngle(baseAngle + platform.initialOffset),
    angularVelocity: ORBIT_SPEED,
  }));
}

export function PlatformOrbit({
  light,
  radiusX,
  radiusY,
  centerY,
  reducedMotion,
  selectedId,
  hoveredId,
  orbitDomState,
}: PlatformOrbitProps) {
  const nodeRefs = useRef<Array<Group | null>>([]);
  const globalAngleRef = useRef(sharedOrbitPhase);
  const motionStateRef = useRef<PlatformMotion[]>(createMotionState(sharedOrbitPhase));
  const projectedPosition = useRef(new Vector3());
  const dragIntersection = useRef(new Vector3());
  const dragPointer = useRef(new Vector2());
  const dragPlane = useRef(new Plane(new Vector3(0, 0, 1), 0));
  const dragRaycaster = useRef(new Raycaster());

  useFrame(({ camera, gl, size }, delta) => {
    const safeDelta = Math.min(delta, 1 / 20);
    if (!reducedMotion && selectedId === null) {
      globalAngleRef.current = normalizeAngle(
        globalAngleRef.current + safeDelta * ORBIT_SPEED,
      );
      sharedOrbitPhase = globalAngleRef.current;
    }

    const drag = orbitDomState.current.drag;
    let pointerAngle: number | null = null;
    if (drag) {
      const bounds = gl.domElement.getBoundingClientRect();
      dragPointer.current.set(
        ((drag.clientX - bounds.left) / bounds.width) * 2 - 1,
        -((drag.clientY - bounds.top) / bounds.height) * 2 + 1,
      );
      dragRaycaster.current.setFromCamera(dragPointer.current, camera);
      const intersection = dragRaycaster.current.ray.intersectPlane(
        dragPlane.current,
        dragIntersection.current,
      );
      if (intersection) {
        pointerAngle = Math.atan2(
          (intersection.y - centerY) / radiusY,
          intersection.x / radiusX,
        );
      }
    }

    platforms.forEach((platform, index) => {
      const node = nodeRefs.current[index];
      const card = orbitDomState.current.cards[index];
      if (!node || !card) return;

      const motion = motionStateRef.current[index];
      const isHovered = orbitDomState.current.hoveredId === platform.id;
      const isDragging = drag?.platformId === platform.id;
      const isSelected = selectedId === platform.id;
      const expectedAngle = normalizeAngle(
        globalAngleRef.current + platform.initialOffset,
      );

      if (isDragging && motion.mode !== "DRAGGING") {
        motion.mode = "DRAGGING";
        motion.angularVelocity = 0;
      } else if (!isDragging && motion.mode === "DRAGGING") {
        motion.mode = "CATCHING_UP";
        motion.angularVelocity = 0;
      } else if (motion.mode === "ORBITING" && isHovered) {
        motion.mode = "HOVERED";
        motion.angularVelocity = 0;
      } else if (motion.mode === "HOVERED" && !isHovered) {
        motion.mode = "CATCHING_UP";
        motion.angularVelocity = 0;
      } else if (motion.mode === "CATCHING_UP" && isHovered) {
        motion.mode = "HOVERED";
        motion.angularVelocity = 0;
      }

      if (reducedMotion) {
        motion.currentAngle = normalizeAngle(platform.initialOffset);
        motion.angularVelocity = 0;
      } else if (motion.mode === "ORBITING") {
        motion.currentAngle = expectedAngle;
        motion.angularVelocity = ORBIT_SPEED;
      } else if (motion.mode === "DRAGGING" && pointerAngle !== null) {
        motion.currentAngle = dampAngle(
          motion.currentAngle,
          pointerAngle,
          DRAG_FOLLOW_SPEED,
          safeDelta,
        );
      } else if (motion.mode === "CATCHING_UP") {
        const angleError = shortestAngleDelta(
          motion.currentAngle,
          expectedAngle,
        );
        const acceleration =
          angleError * CATCH_UP_STIFFNESS +
          (ORBIT_SPEED - motion.angularVelocity) * CATCH_UP_DAMPING;
        motion.angularVelocity = MathUtils.clamp(
          motion.angularVelocity + acceleration * safeDelta,
          -MAX_CATCH_UP_SPEED,
          MAX_CATCH_UP_SPEED,
        );
        motion.currentAngle = normalizeAngle(
          motion.currentAngle + motion.angularVelocity * safeDelta,
        );

        if (
          Math.abs(angleError) < CATCH_UP_EPSILON &&
          Math.abs(motion.angularVelocity - ORBIT_SPEED) < VELOCITY_EPSILON
        ) {
          motion.currentAngle = expectedAngle;
          motion.angularVelocity = ORBIT_SPEED;
          motion.mode = "ORBITING";
        }
      }

      const angle = motion.currentAngle;
      const targetX = isSelected ? 0 : Math.cos(angle) * radiusX;
      const targetY = isSelected
        ? centerY - 0.05
        : centerY + Math.sin(angle) * radiusY;
      const targetZ = isSelected
        ? 2.45
        : Math.sin(angle + 0.45) * 0.55 +
          (motion.mode === "HOVERED" ? 0.4 : 0);
      const targetScale = isSelected
        ? 1.28
        : motion.mode === "HOVERED" || motion.mode === "DRAGGING"
          ? 1.08
          : 1;

      if (reducedMotion) {
        node.position.set(targetX, targetY, targetZ);
      } else {
        node.position.x = MathUtils.damp(node.position.x, targetX, 9, safeDelta);
        node.position.y = MathUtils.damp(node.position.y, targetY, 9, safeDelta);
        node.position.z = MathUtils.damp(node.position.z, targetZ, 9, safeDelta);
      }
      const meshScale = reducedMotion ? targetScale : MathUtils.damp(
        node.scale.x,
        targetScale,
        10,
        safeDelta,
      );
      node.scale.setScalar(meshScale);

      projectedPosition.current.copy(node.position).project(camera);
      const rawX = (projectedPosition.current.x * 0.5 + 0.5) * size.width;
      const rawY = (-projectedPosition.current.y * 0.5 + 0.5) * size.height;
      const baseScale = size.width < 880 ? 0.68 : size.width < 1040 ? 0.76 : 0.82;
      const cardScale = baseScale * meshScale;
      const halfW = ((card.offsetWidth || 354) * cardScale) / 2;
      const halfH = ((card.offsetHeight || 190) * cardScale) / 2;
      const screenX = isSelected
        ? rawX
        : MathUtils.clamp(rawX, halfW + 12, Math.max(halfW + 12, size.width - halfW - 12));
      const screenY = isSelected
        ? rawY
        : MathUtils.clamp(rawY, halfH + 8, Math.max(halfH + 8, size.height - halfH - 96));

      card.style.transform = `translate3d(${screenX}px, ${screenY}px, 0) translate(-50%, -50%) scale(${cardScale})`;
      card.style.zIndex = String(100 + Math.round(node.position.z * 10));
      card.style.opacity = selectedId && !isSelected ? "0.15" : "1";
      card.style.pointerEvents = selectedId ? "none" : "auto";
      card.style.cursor = motion.mode === "DRAGGING" ? "grabbing" : "grab";
      card.dataset.orbitState = motion.mode;
      card.dataset.orbitAngle = motion.currentAngle.toFixed(5);
      card.dataset.orbitExpectedAngle = expectedAngle.toFixed(5);
    });
  });

  return (
    <group>
      {platforms.map((platform, index) => (
        <PlatformNode
          key={platform.id}
          ref={(node) => {
            nodeRefs.current[index] = node;
          }}
          platform={platform}
          light={light}
          emphasized={
            hoveredId === platform.id ||
            orbitDomState.current.drag?.platformId === platform.id ||
            selectedId === platform.id
          }
        />
      ))}
    </group>
  );
}
