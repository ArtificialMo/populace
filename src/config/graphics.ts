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
