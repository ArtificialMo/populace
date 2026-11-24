/**
 * RENDERING CONFIG — art direction and performance budgets.
 * Colours are linear-space RGB unless noted. The sky horizon and the fog
 * colour MUST match, which is what makes the plane read as endless.
 */

export const palette = {
  skyZenith: [0.2, 0.39, 0.74],
  skyHorizon: [0.92, 0.78, 0.66],
  skyMid: [0.62, 0.72, 0.9],
  /** Colour of the haze just below the horizon line (ground fog). */
  fog: [0.92, 0.78, 0.66],
  sunColor: [1.0, 0.86, 0.7],
  ground: [0.66, 0.55, 0.45],
  groundLine: [0.42, 0.33, 0.27],
  hemiSky: [0.55, 0.66, 0.92],
  hemiGround: [0.8, 0.6, 0.45],
  robotShell: [0.9, 0.88, 0.84],
  robotAccent: [1.0, 0.33, 0.14],
  robotJoint: [0.05, 0.055, 0.065],
  robotVisor: [0.008, 0.01, 0.014],
  robotEyes: [0.55, 0.95, 1.0],
} as const;

export const lighting = {
  /** Sun direction: elevation above horizon and azimuth (radians). */
  sunElevation: 0.55,
  sunAzimuth: -2.45,
  sunIntensity: 3.6,
  hemiIntensity: 0.5,
  exposure: 1.0,
  contrast: 1.0,
  /** Exp² fog density. ~0.012 fades the plane fully by ~170 m. */
  fogDensity: 0.0105,
} as const;

export const shadows = {
  /** Shadow map resolution per quality tier. */
  mapSize: { low: 1024, medium: 2048, high: 2048 },
  /** Half-size of the shadow frustum centred on the robot. m */
  frustumHalfSize: 3.2,
  /** Darkness 0 (black) .. 1 (no shadow). */
  darkness: 0.18,
  bias: 0.00012,
  normalBias: 0.012,
  /** Penumbra softness for contact-hardening shadows. */
  contactHardeningLightSizeUVRatio: 0.035,
} as const;

export type QualityTier = "low" | "medium" | "high";

export const performance = {
  /** Cap on device pixel ratio before render scale is applied. */
  maxPixelRatio: { desktop: 2, mobile: 2 },
  /** Starting render scale (fraction of capped DPR) per device class. */
  initialRenderScale: { desktop: 1, mobile: 0.8 },
  minRenderScale: 0.5,
  maxRenderScale: 1,
  /** Adaptive resolution: frame-time ratio vs. display refresh that triggers a downgrade/upgrade. */
  downgradeRatio: 1.3,
  upgradeRatio: 1.08,
  /** Seconds of sustained headroom before upscaling. */
  upgradeAfter: 3,
  /** MSAA sample count (WebGPU supports 1 or 4). */
  msaaSamples: { desktop: 4, mobile: 4 },
} as const;

/**
 * FLOOR — polished surface with mirror-like inlaid grid lines.
 * Lines and tiles get different roughness/metalness via a generated texture,
 * so lines catch the sky and screen-space reflections more sharply.
 */
export const floor = {
  /** Size of one texture tile in metres (major grid spacing). Minor lines every metre. */
  tileSize: 4,
  tileRoughness: 0.18,
  /** Lacquered finish: dielectric reflectance multiplier (1 = 4% F0, 4.5 ≈ 18%). Makes the floor mirror the robot. */
  reflectanceFactor: 4.5,
  /** Inlaid lines: bright, glossy enamel strips with a hint of metal. */
  lineRoughness: 0.08,
  lineMetallic: 0.25,
  /** Albedo of the strips (linear RGB). */
  lineColor: [0.97, 0.9, 0.8],
  /** Faint self-illumination so the strips stay luminous inside shadows (linear RGB). */
  lineGlow: [0.11, 0.085, 0.06],
  /** Line widths in texture pixels (512 px per tile → 128 px per metre). */
  minorLineWidth: 3,
  majorLineWidth: 6,
  environmentIntensity: 0.75,
} as const;

/**
 * REFLECTIONS — screen-space reflections (SSR) per quality tier.
 * SSR ray-marches the depth buffer every frame: it's the most expensive effect
 * in the game. Rays that leave the screen fall back to the sky probe.
 * `?ssr=0` / `?ssr=1` overrides the tier for testing.
 */
export const reflections = {
  enabled: { low: false, medium: true, high: true },
  /** 0 = full resolution, 1 = half, 2 = quarter. */
  downsample: { low: 1, medium: 1, high: 0 },
  maxSteps: { low: 40, medium: 60, high: 120 },
  /**
   * Roughness-based blur (0 disables blur and its extra passes). Kept off: its combiner
   * smears across the floor/sky depth edge and draws a visible line on the horizon.
   */
  blurDispersionStrength: { low: 0, medium: 0, high: 0 },
  strength: 0.95,
  /** World-space ray length. m */
  maxDistance: 12,
  /** Ray-march step in screen pixels (larger = faster, coarser). */
  step: 3,
  thickness: 0.15,
  reflectionSpecularFalloffExponent: 1.4,
  /** Only surfaces at least this reflective get SSR: the lacquered floor (~9%), not the robot shell (4%). */
  reflectivityThreshold: 0.06,
} as const;
