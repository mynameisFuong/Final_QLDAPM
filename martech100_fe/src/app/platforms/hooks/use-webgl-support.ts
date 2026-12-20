"use client";

import { useEffect, useState } from "react";

function detectWebglSupport() {
  try {
    const canvas = document.createElement("canvas");
    return Boolean(
      canvas.getContext("webgl2") ||
        canvas.getContext("webgl") ||
        canvas.getContext("experimental-webgl"),
    );
  } catch {
    return false;
  }
}

/**
 * Some browsers report as capable but still fail to create a context —
 * hardware acceleration disabled, a sandboxed/headless renderer, a
 * blocklisted GPU driver. `getContext` returning something is necessary but
 * not sufficient, so the 3D hub additionally wraps its scene in
 * `SceneErrorBoundary` to catch a `WebGLRenderer` construction that throws
 * despite this check passing.
 */
export function useWebglSupport() {
  const [supported, setSupported] = useState(true);

  useEffect(() => {
    const update = () => setSupported(detectWebglSupport());
    update();
  }, []);

  return supported;
}
