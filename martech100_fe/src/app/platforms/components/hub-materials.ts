import { useEffect, useState } from "react";
import {
  AdditiveBlending,
  BackSide,
  Color,
  DoubleSide,
  FrontSide,
  NormalBlending,
  type Material,
  ShaderMaterial,
  type IUniform,
  type Side,
} from "three";

// Shared clock for every hub shader. PlatformScene advances it once per frame;
// materials reference the same uniform object so no per-material bookkeeping
// is needed.
export const hubTime: IUniform<number> = { value: 0 };

/** One material instance per mount, disposed with the component. */
export function useHubMaterial<T extends Material>(factory: () => T) {
  const [material] = useState(factory);
  useEffect(() => () => material.dispose(), [material]);
  return material;
}

/**
 * Hub shaders blend additively and skip the output colour-space conversion so
 * that intensities add up the way they look on screen. Colours are therefore
 * kept in sRGB rather than three's linear working space.
 */
export function srgb(hex: string) {
  return new Color(hex).convertLinearToSRGB();
}

export const HUB_COLORS = {
  cyan: "#5BE4FF",
  sky: "#38BDF8",
  blue: "#2F7BFF",
  deepBlue: "#1849D6",
  violet: "#9A5CFF",
  pink: "#E36BFF",
  white: "#E8F7FF",
} as const;

function additiveMaterial(
  uniforms: Record<string, IUniform>,
  vertexShader: string,
  fragmentShader: string,
  side: Side = FrontSide,
  daylight = false,
) {
  return new ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: false,
    blending: daylight ? NormalBlending : AdditiveBlending,
    side,
    toneMapped: false,
  });
}

const UV_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const SURFACE_VERTEX = /* glsl */ `
varying vec3 vNormal;
varying vec3 vViewPos;
varying vec3 vObj;
void main() {
  vObj = position;
  vNormal = normalize(normalMatrix * normal);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vViewPos = mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;

/** Clear-coated pearl glass; directional reflections keep daylight from looking matte. */
export function createDaySphereMaterial() {
  return new ShaderMaterial({
    uniforms: {
      uTime: hubTime,
      uShade: { value: srgb("#4F7BFF") },
      uBody: { value: srgb("#8EC5FF") },
      uPearl: { value: srgb("#FFFFFF") },
      uRim: { value: srgb("#C3F4FF") },
      uIris: { value: srgb("#8B6CFF") },
    },
    vertexShader: SURFACE_VERTEX,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uShade, uBody, uPearl, uRim, uIris;
      varying vec3 vNormal, vViewPos, vObj;
      void main() {
        vec3 n = normalize(vNormal);
        vec3 v = normalize(-vViewPos);
        float facing = max(dot(n, v), 0.0);
        float light = dot(n, normalize(vec3(-0.45, 0.65, 0.8))) * 0.5 + 0.5;
        vec3 color = mix(uShade, uBody, smoothstep(0.08, 0.76, light));
        color = mix(color, uPearl, smoothstep(0.62, 1.0, light) * 0.32);
        color = mix(color, uIris, smoothstep(0.0, 0.9, n.x - n.y * 0.45) * 0.24);
        float rim = pow(1.0 - facing, 2.2);
        vec3 iris = mix(uRim, uIris, smoothstep(-0.7, 0.7, n.x - n.y * 0.35));
        color = mix(color, iris, rim * 0.82);
        // Moving reflected bands add a glass finish without whitening the body.
        float flow = sin(vObj.y * 3.0 + sin(vObj.x * 2.2 + uTime * 0.18) * 0.45 + vObj.z * 1.6);
        color += uPearl * flow * 0.028 * facing;
        // Reflect two studio panels: a bright ribbon and a darker counter-reflection.
        // These stay in view space, while the interior flow follows the rotating sphere.
        vec3 reflected = reflect(-v, n);
        float panel = pow(max(dot(reflected, normalize(vec3(-0.3, 0.7, 0.65))), 0.0), 18.0);
        float counterPanel = pow(max(dot(reflected, normalize(vec3(0.65, 0.35, 0.5))), 0.0), 8.0);
        color = mix(color, uPearl, panel * 0.84);
        color = mix(color, uShade, counterPanel * 0.16);
        float reflectedPanelEdge = dot(reflected, normalize(vec3(-0.55, 0.7, 0.45)));
        float clearcoatRibbon = smoothstep(0.73, 0.77, reflectedPanelEdge)
          * (1.0 - smoothstep(0.85, 0.88, reflectedPanelEdge))
          * smoothstep(0.1, 0.6, reflected.y)
          * (1.0 - smoothstep(-0.4, 0.0, reflected.x));
        color = mix(color, uPearl, clearcoatRibbon * 0.18);
        vec3 halfVector = normalize(normalize(vec3(-0.55, 0.7, 0.8)) + v);
        float broadSpec = pow(max(dot(n, halfVector), 0.0), 60.0);
        float sharpSpec = pow(max(dot(n, halfVector), 0.0), 155.0);
        color = mix(color, uPearl, broadSpec * 0.70);
        color = mix(color, vec3(1.0), sharpSpec);
        float reflectedArc = dot(n, normalize(vec3(-0.65, 0.5, 0.6)));
        float crescent = smoothstep(0.72, 0.82, reflectedArc) * (1.0 - smoothstep(0.87, 0.98, reflectedArc));
        color = mix(color, uPearl, crescent * 0.08);
        color = mix(color, mix(uPearl, iris, 0.24), pow(rim, 2.5) * 0.90);
        gl_FragColor = vec4(color, 1.0);
      }
    `,
    blending: NormalBlending,
    depthWrite: true,
    toneMapped: false,
  });
}

/** Soft radial glow for camera-facing planes (halos, core light). */
export function createGlowMaterial(color: string, intensity: number, falloff = 2.2) {
  return additiveMaterial(
    {
      uColor: { value: srgb(color) },
      uIntensity: { value: intensity },
      uFalloff: { value: falloff },
    },
    UV_VERTEX,
    /* glsl */ `
    uniform vec3 uColor;
    uniform float uIntensity;
    uniform float uFalloff;
    varying vec2 vUv;
    void main() {
      float d = length(vUv - 0.5) * 2.0;
      float a = pow(clamp(1.0 - d, 0.0, 1.0), uFalloff) * uIntensity;
      gl_FragColor = vec4(uColor, a);
    }`,
  );
}

/** Halo that hugs a rounded rectangle — sits behind each DOM platform card. */
export function createCardGlowMaterial(color: string, planeSize: [number, number], halfSize: [number, number]) {
  return additiveMaterial(
    {
      uColor: { value: srgb(color) },
      uIntensity: { value: 0.22 },
      uPlane: { value: planeSize },
      uHalf: { value: halfSize },
    },
    UV_VERTEX,
    /* glsl */ `
    uniform vec3 uColor;
    uniform float uIntensity;
    uniform vec2 uPlane;
    uniform vec2 uHalf;
    varying vec2 vUv;
    float sdRoundBox(vec2 p, vec2 b, float r) {
      vec2 q = abs(p) - b + r;
      return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
    }
    void main() {
      vec2 p = (vUv - 0.5) * uPlane;
      float d = sdRoundBox(p, uHalf, 0.26);
      float halo = exp(-max(d, 0.0) * 3.6);
      float edgeFade = 1.0 - smoothstep(0.55, 1.0, length((vUv - 0.5) * 2.0));
      float a = halo * uIntensity * edgeFade;
      gl_FragColor = vec4(uColor, a);
    }`,
  );
}

/**
 * Holographic glass: fresnel rim with iridescent thin-film banding, faint
 * swirling body and fake specular highlights. No transmission pass — the
 * whole look is additive, which keeps the core at a single cheap draw.
 */
export function createGlassMaterial({ back = false, strength = 1 } = {}) {
  return additiveMaterial(
    {
      uTime: hubTime,
      uStrength: { value: strength },
      uBack: { value: back ? 1 : 0 },
      uCyan: { value: srgb(HUB_COLORS.cyan) },
      uBlue: { value: srgb(HUB_COLORS.blue) },
      uViolet: { value: srgb(HUB_COLORS.violet) },
      uPink: { value: srgb(HUB_COLORS.pink) },
    },
    SURFACE_VERTEX,
    /* glsl */ `
    uniform float uTime;
    uniform float uStrength;
    uniform float uBack;
    uniform vec3 uCyan;
    uniform vec3 uBlue;
    uniform vec3 uViolet;
    uniform vec3 uPink;
    varying vec3 vNormal;
    varying vec3 vViewPos;
    varying vec3 vObj;
    void main() {
      vec3 n = normalize(vNormal);
      if (uBack > 0.5) n = -n;
      vec3 v = normalize(-vViewPos);
      float ndv = clamp(dot(n, v), 0.0, 1.0);
      float fres = pow(1.0 - ndv, 2.3);

      float hue = n.x * 0.62 - n.y * 0.48 + sin(uTime * 0.35 + vObj.y * 1.6) * 0.14;
      vec3 rim = mix(uCyan, uViolet, smoothstep(-0.7, 0.6, hue));
      rim = mix(rim, uPink, smoothstep(0.45, 1.0, hue) * 0.55);

      float film = 0.5 + 0.5 * sin((1.0 - ndv) * 16.0 - uTime * 0.5 + vObj.x * 2.4 + vObj.y * 1.4);
      vec3 col = rim * fres * (1.2 + film * 0.5);
      col += uBlue * 0.02;

      float swirl = sin(vObj.x * 3.1 + uTime * 0.25) * sin(vObj.y * 2.7 - uTime * 0.2) * sin(vObj.z * 2.3 + uTime * 0.15);
      col += mix(uBlue, uViolet, 0.5 + 0.5 * swirl) * pow(abs(swirl), 3.0) * 0.16 * (1.0 - fres);

      if (uBack < 0.5) {
        vec3 h1 = normalize(normalize(vec3(-0.6, 0.75, 0.9)) + v);
        float spec = pow(max(dot(n, h1), 0.0), 110.0);
        vec3 h2 = normalize(normalize(vec3(0.75, -0.55, 0.8)) + v);
        float spec2 = pow(max(dot(n, h2), 0.0), 36.0);
        float c = dot(n, normalize(vec3(-0.52, 0.6, 0.6)));
        float crescent = smoothstep(0.78, 0.85, c) * (1.0 - smoothstep(0.9, 0.97, c));
        col += vec3(1.0) * spec * 1.6;
        col += uViolet * spec2 * 0.45;
        col += vec3(0.78, 0.94, 1.0) * crescent * 0.32;
      }

      gl_FragColor = vec4(col * uStrength, 1.0);
    }`,
    back ? BackSide : FrontSide,
  );
}

/** Slowly flowing plasma filaments inside the glass sphere. */
export function createPlasmaMaterial() {
  return additiveMaterial(
    {
      uTime: hubTime,
      uCyan: { value: srgb(HUB_COLORS.cyan) },
      uBlue: { value: srgb(HUB_COLORS.blue) },
      uViolet: { value: srgb(HUB_COLORS.violet) },
    },
    SURFACE_VERTEX,
    /* glsl */ `
    uniform float uTime;
    uniform vec3 uCyan;
    uniform vec3 uBlue;
    uniform vec3 uViolet;
    varying vec3 vNormal;
    varying vec3 vViewPos;
    varying vec3 vObj;
    void main() {
      vec3 n = normalize(vNormal);
      vec3 v = normalize(-vViewPos);
      float ndv = clamp(dot(n, v), 0.0, 1.0);
      float core = pow(ndv, 2.2);
      vec3 p = normalize(vObj);
      float flow = sin(p.x * 4.2 + uTime * 0.6) + sin(p.y * 5.1 - uTime * 0.45) + sin((p.x + p.z) * 3.6 + uTime * 0.35);
      float filaments = pow(0.5 + 0.5 * sin(flow * 2.4), 7.0);
      vec3 col = mix(uBlue, uCyan, core) * core * 0.12;
      col += mix(uViolet, uCyan, 0.5 + 0.5 * sin(flow + uTime * 0.2)) * filaments * 0.22 * (0.3 + ndv);
      gl_FragColor = vec4(col, 1.0);
    }`,
  );
}

/**
 * Thin energy ring on a torus. A bright arc travels around the ring and the
 * half closest to the camera is brighter, which reads as depth without
 * needing depth writes against the glass.
 */
export function createRingMaterial({
  colorA,
  colorB,
  intensity,
  speed,
  arcs = 1,
  depthRange = 2.5,
  softness = 1.4,
  daylight = false,
}: {
  colorA: string;
  colorB: string;
  intensity: number;
  speed: number;
  arcs?: number;
  depthRange?: number;
  softness?: number;
  daylight?: boolean;
}) {
  return additiveMaterial(
    {
      uTime: hubTime,
      uColorA: { value: srgb(colorA) },
      uColorB: { value: srgb(colorB) },
      uIntensity: { value: intensity },
      uSpeed: { value: speed },
      uArcs: { value: arcs },
      uDepthRange: { value: depthRange },
      uSoft: { value: softness },
      uDaylight: { value: daylight ? 1 : 0 },
    },
    /* glsl */ `
    varying vec2 vUv;
    varying float vDepth;
    varying vec3 vN;
    varying vec3 vV;
    void main() {
      vUv = uv;
      vec4 world = modelMatrix * vec4(position, 1.0);
      vDepth = world.z;
      vec4 mv = viewMatrix * world;
      vV = normalize(-mv.xyz);
      vN = normalize(normalMatrix * normal);
      gl_Position = projectionMatrix * mv;
    }`,
    /* glsl */ `
    uniform float uTime;
    uniform vec3 uColorA;
    uniform vec3 uColorB;
    uniform float uIntensity;
    uniform float uSpeed;
    uniform float uArcs;
    uniform float uDepthRange;
    uniform float uSoft;
    uniform float uDaylight;
    varying vec2 vUv;
    varying float vDepth;
    varying vec3 vN;
    varying vec3 vV;
    void main() {
      float phase = vUv.x - uTime * uSpeed;
      float arc = pow(0.5 + 0.5 * cos(phase * 6.28318 * uArcs), 5.0);
      float shade = pow(abs(dot(normalize(vN), normalize(vV))), uSoft);
      float depth = mix(0.28, 1.0, smoothstep(-uDepthRange, uDepthRange * 0.7, vDepth));
      vec3 col = mix(uColorA, uColorB, 0.5 + 0.5 * sin(vUv.x * 12.566 + uTime * 0.2));
      col = mix(col, vec3(1.0), arc * mix(0.4, 0.34, uDaylight));
      float a = (0.38 + arc * 1.35) * shade * depth * uIntensity;
      gl_FragColor = vec4(col, a);
    }`,
    FrontSide,
    daylight,
  );
}

/** Concentric holographic platform under the core (drawn on a flat disc). */
export function createPlatformMaterial(intensity = 1, daylight = false) {
  return additiveMaterial(
    {
      uTime: hubTime,
      uIntensity: { value: intensity },
      uCyan: { value: srgb(daylight ? "#36B5DA" : HUB_COLORS.cyan) },
      uBlue: { value: srgb(daylight ? "#4F7BFF" : HUB_COLORS.blue) },
      uViolet: { value: srgb(daylight ? "#8B6CFF" : HUB_COLORS.violet) },
    },
    UV_VERTEX,
    /* glsl */ `
    uniform float uTime;
    uniform float uIntensity;
    uniform vec3 uCyan;
    uniform vec3 uBlue;
    uniform vec3 uViolet;
    varying vec2 vUv;
    float ring(float r, float c, float w) {
      float x = (r - c) / w;
      return exp(-x * x);
    }
    void main() {
      vec2 p = (vUv - 0.5) * 2.0;
      float r = length(p);
      if (r > 1.0) discard;
      float ang = atan(p.y, p.x) / 6.28318;
      float rings =
        ring(r, 0.28, 0.014) * 0.9 +
        ring(r, 0.44, 0.010) * 1.0 +
        ring(r, 0.60, 0.016) * 0.9 +
        ring(r, 0.80, 0.010) * 0.75 +
        ring(r, 0.95, 0.022) * 0.55;
      float dashes = step(0.45, fract(ang * 56.0 + uTime * 0.04)) * ring(r, 0.71, 0.012);
      float ticks = step(0.82, fract(ang * 140.0 - uTime * 0.025)) * ring(r, 0.52, 0.022) * 0.55;
      float t = fract(uTime * 0.2);
      float pulse = ring(r, t, 0.035) * (1.0 - t);
      float center = pow(clamp(1.0 - r / 0.5, 0.0, 1.0), 2.0);
      vec3 col = mix(uCyan, uBlue, smoothstep(0.15, 0.85, r));
      col = mix(col, uViolet, smoothstep(0.72, 1.0, r) * 0.55);
      float a = (rings + dashes * 0.75 + ticks + pulse * 0.6 + center * 0.75) * uIntensity;
      a *= 1.0 - smoothstep(0.92, 1.0, r) * 0.6;
      gl_FragColor = vec4(col, a);
    }`,
    FrontSide,
    daylight,
  );
}

/** Very faint wide floor rings that echo the platform across the scene. */
export function createFloorMaterial(daylight = false) {
  return additiveMaterial(
    {
      uTime: hubTime,
      uColor: { value: srgb(daylight ? "#4F7BFF" : HUB_COLORS.blue) },
      uViolet: { value: srgb(daylight ? "#8B6CFF" : HUB_COLORS.violet) },
    },
    UV_VERTEX,
    /* glsl */ `
    uniform float uTime;
    uniform vec3 uColor;
    uniform vec3 uViolet;
    varying vec2 vUv;
    void main() {
      vec2 p = (vUv - 0.5) * 2.0;
      float r = length(p);
      if (r > 1.0) discard;
      float band = fract(r * 6.0 - uTime * 0.03);
      float line = smoothstep(0.06, 0.0, abs(band - 0.5));
      float fade = smoothstep(0.18, 0.4, r) * (1.0 - smoothstep(0.7, 1.0, r));
      vec3 col = mix(uColor, uViolet, smoothstep(0.3, 1.0, r));
      gl_FragColor = vec4(col, line * fade * 0.2);
    }`,
    FrontSide,
    daylight,
  );
}

/** Vertical light column from the platform up into the sphere. */
export function createBeamMaterial(daylight = false) {
  return additiveMaterial(
    {
      uTime: hubTime,
      uColor: { value: srgb(daylight ? "#428DAD" : HUB_COLORS.cyan) },
    },
    /* glsl */ `
    varying vec2 vUv;
    varying vec3 vN;
    varying vec3 vV;
    void main() {
      vUv = uv;
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      vV = normalize(-mv.xyz);
      vN = normalize(normalMatrix * normal);
      gl_Position = projectionMatrix * mv;
    }`,
    /* glsl */ `
    uniform float uTime;
    uniform vec3 uColor;
    varying vec2 vUv;
    varying vec3 vN;
    varying vec3 vV;
    void main() {
      float facing = pow(abs(dot(normalize(vN), normalize(vV))), 1.6);
      float vertical = pow(1.0 - vUv.y, 1.7);
      float shimmer = 0.85 + 0.15 * sin(vUv.x * 50.0 + uTime * 1.4);
      gl_FragColor = vec4(uColor, vertical * facing * shimmer * 0.32);
    }`,
    // Both faces so the column reads as a volume.
    DoubleSide,
    daylight,
  );
}

/** Glowing rim on the pedestal cylinder. */
export function createPedestalMaterial(intensity = 1, daylight = false) {
  return additiveMaterial(
    {
      uColor: { value: srgb(daylight ? "#4184B0" : HUB_COLORS.cyan) },
      uDeep: { value: srgb(daylight ? "#426189" : HUB_COLORS.deepBlue) },
      uIntensity: { value: intensity },
    },
    /* glsl */ `
    varying vec2 vUv;
    varying vec3 vN;
    varying vec3 vV;
    void main() {
      vUv = uv;
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      vV = normalize(-mv.xyz);
      vN = normalize(normalMatrix * normal);
      gl_Position = projectionMatrix * mv;
    }`,
    /* glsl */ `
    uniform vec3 uColor;
    uniform vec3 uDeep;
    uniform float uIntensity;
    varying vec2 vUv;
    varying vec3 vN;
    varying vec3 vV;
    void main() {
      float ndv = abs(dot(normalize(vN), normalize(vV)));
      float top = pow(vUv.y, 7.0) * 1.3;
      float bottom = pow(1.0 - vUv.y, 10.0) * 0.5;
      float silhouette = pow(1.0 - ndv, 2.0) * 0.35;
      vec3 col = mix(uDeep, uColor, vUv.y);
      gl_FragColor = vec4(col, (top + bottom + silhouette + 0.1) * uIntensity);
    }`,
    FrontSide,
    daylight,
  );
}

/** Faceted holographic crystal; facet normals come from screen derivatives. */
export function createCrystalMaterial() {
  return additiveMaterial(
    {
      uTime: hubTime,
      uCyan: { value: srgb(HUB_COLORS.cyan) },
      uViolet: { value: srgb(HUB_COLORS.violet) },
    },
    SURFACE_VERTEX,
    /* glsl */ `
    uniform float uTime;
    uniform vec3 uCyan;
    uniform vec3 uViolet;
    varying vec3 vNormal;
    varying vec3 vViewPos;
    varying vec3 vObj;
    void main() {
      vec3 n = normalize(cross(dFdx(vViewPos), dFdy(vViewPos)));
      vec3 v = normalize(-vViewPos);
      float ndv = abs(dot(n, v));
      float fres = pow(1.0 - ndv, 1.4);
      float facet = 0.5 + 0.5 * dot(n, normalize(vec3(-0.4, 0.8, 0.5)));
      vec3 col = mix(uViolet, uCyan, facet) * (0.28 + fres * 1.1);
      col += vec3(0.85, 0.96, 1.0) * pow(facet, 9.0) * 0.9;
      gl_FragColor = vec4(col, 1.0);
    }`,
  );
}

/** Round, soft, optionally twinkling point sprites (stars, orbit beads). */
export function createPointsMaterial(twinkle: number, daylight = false) {
  return additiveMaterial(
    {
      uTime: hubTime,
      uPixelRatio: { value: 1 },
      uTwinkle: { value: twinkle },
      uDaylight: { value: daylight ? 1 : 0 },
    },
    /* glsl */ `
    attribute float aSize;
    attribute float aPhase;
    attribute vec3 aColor;
    uniform float uTime;
    uniform float uPixelRatio;
    uniform float uTwinkle;
    varying vec3 vColor;
    varying float vAlpha;
    void main() {
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      gl_Position = projectionMatrix * mv;
      float wave = 0.5 + 0.5 * sin(uTime * (0.7 + aPhase * 1.8) + aPhase * 6.28318);
      vAlpha = 1.0 - uTwinkle * wave;
      vColor = aColor;
      gl_PointSize = aSize * uPixelRatio * (10.0 / -mv.z);
    }`,
    /* glsl */ `
    varying vec3 vColor;
    varying float vAlpha;
    uniform float uDaylight;
    void main() {
      float d = length(gl_PointCoord - 0.5) * 2.0;
      float glow = pow(clamp(1.0 - d, 0.0, 1.0), 2.4);
      float core = smoothstep(0.35, 0.0, d);
      vec3 color = mix(vColor, vec3(1.0), core * mix(0.6, 0.08, uDaylight));
      color = mix(color, color * vec3(0.36, 0.46, 0.62), uDaylight);
      gl_FragColor = vec4(color, (glow + core * 0.6) * vAlpha);
    }`,
    FrontSide,
    daylight,
  );
}

/** Deterministic pseudo-random in [0, 1) so SSR/hydration and reloads match. */
export function hubRandom(index: number, salt: number) {
  const value = Math.sin(index * 12.9898 + salt) * 43758.5453;
  return value - Math.floor(value);
}
