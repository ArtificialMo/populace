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
  /** Floor base coat colour: dark gunmetal (for a metallic base this is its reflectance tint). */
  ground: [0.26, 0.25, 0.245],
  groundLine: [0.42, 0.33, 0.27],
  hemiSky: [0.55, 0.66, 0.92],
  hemiGround: [0.8, 0.6, 0.45],
  robotShell: [0.9, 0.88, 0.84],
  robotAccent: [1.0, 0.33, 0.14],
  robotJoint: [0.05, 0.055, 0.065],
  robotVisor: [0.008, 0.01, 0.014],
  robotEyes: [0.55, 0.95, 1.0],
} as const;

/**
 * CLOUDS — volumetric, ray-marched in the sky shader (src/render/sky.ts).
 * Cost scales with `steps` × sky pixels; adaptive resolution absorbs it on slow GPUs.
 */
export const clouds = {
  enabled: true,
  /** 0 = clear sky, 1 = overcast. */
  coverage: 0.5,
  /** Optical density multiplier (higher = whiter, more opaque cores). */
  density: 2.6,
  /** Cloud slab altitude in metres. */
  base: 1400,
  top: 2600,
  /** Noise frequency (1 / metres): smaller = bigger clouds. */
  noiseScale: 0.00055,
  /** Drift speed in m/s. */
  wind: 14,
  /** Ray-march samples through the slab per quality tier. */
  steps: { low: 8, medium: 16, high: 28 },
} as const;

export const lighting = {
  /** Sun direction: elevation above horizon and azimuth (radians). */
  sunElevation: 0.55,
  sunAzimuth: -2.45,
  sunIntensity: 3.6,
  hemiIntensity: 0.5,
  /**
   * Rim line on the robot: a sharp, thin Fresnel edge (not a glow), lightly modulated by
   * a camera-relative back light and the sun. See src/render/rimLight.ts.
   */
  rim: {
    color: [1.0, 0.93, 0.84],
    intensity: 0.28,
    /** Edge band on (1 − N·V): closer to 1 = thinner line; a small gap = sharper. */
    edgeStart: 0.66,
    edgeEnd: 0.7,
    /** Back-light direction in screen space (x: right, y: up). */
    side: 0.6,
    up: 0.8,
    /** 0 = uniform line, 1 = fully driven by the light direction. */
    lightInfluence: 0.55,
  },
  exposure: 1.0,
  contrast: 1.0,
  /** Exp² fog density. ~0.012 fades the plane fully by ~170 m. */
  fogDensity: 0.0105,
} as const;

export const shadows = {
  /** Shadow map resolution per quality tier. */
  mapSize: { low: 1024, medium: 2048, high: 4096 },
  /** Half-size of the shadow frustum centred on the robot. m */
  frustumHalfSize: 3.2,
  /** Darkness 0 (black) .. 1 (no shadow). */
  darkness: 0.0,
  bias: 0.00012,
  normalBias: 0.012,
} as const;

export type QualityTier = "low" | "medium" | "high";

export const performance = {
  /** Cap on device pixel ratio before render scale is applied. */
  maxPixelRatio: { desktop: 2, mobile: 1.5 },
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
  /** Mobile: off (high-DPI screens are already smooth; MSAA on top of SSR's buffers is costly). */
  msaaSamples: { desktop: 4, mobile: 1 },
} as const;

/**
 * FLOOR — polished surface with mirror-like inlaid grid lines.
 * Lines and tiles get different roughness/metalness via a generated texture,
 * so lines catch the sky and screen-space reflections more sharply.
 */
export const floor = {
  /** Size of one texture tile in metres (major grid spacing). Minor lines every metre. */
  tileSize: 4,
  /**
   * Car-paint finish: metallic, semi-gloss base coat (soft reflections) under a
   * mirror clear coat (sharp reflections). See `coat` below.
   */
  tileRoughness: 0.4,
  tileMetallic: 0.6,
  /** Lacquered finish: dielectric reflectance multiplier (1 = 4% F0, 4.5 ≈ 18%). Makes the floor mirror the robot. */
  reflectanceFactor: 1,
  /** Inlaid lines: matte, non-reflective enamel (the tiles are the mirror; lines are inverse). */
  lineRoughness: 0.82,
  lineMetallic: 0,
  /** Albedo of the strips (linear RGB). */
  lineColor: [0.36, 0.33, 0.3],
  /** Faint self-illumination so the strips stay luminous inside shadows (linear RGB). */
  lineGlow: [0.025, 0.02, 0.015],
  /** Line widths in texture pixels (512 px per tile → 128 px per metre). */
  minorLineWidth: 1.5,
  majorLineWidth: 2.5,
  /** Sky (IBL) reflection on the floor. Low so grazing-angle Fresnel doesn't wash the dark floor out. */
  environmentIntensity: 0.75,
  /**
   * Top layer: clear lacquer coat (Babylon PBR clear coat) giving the sharp mirror
   * reflection over the glossy base. Two layers = crisp reflection with a soft glow beneath.
   */
  /** Contact shadow blob under the robot. */
  blobColor: [0.0, 0.0, 0.0],
  blobOpacity: 0.7,
  coat: { intensity: 1, roughness: 0.0, indexOfRefraction: 1.5 },
  /**
   * Bump on the grid lines only: each line is a raised, rounded bead (tiles stay flat).
   * `bump` scales the normal map; `lineHeight` is the bead height used to generate it.
   */
  bump: 0.6,
  lineHeight: 1.2,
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
  /** Phones (medium) trace at half resolution; smooth reflections soften it (no blur pass: it drew a horizon line). */
  downsample: { low: 1, medium: 1, high: 0 },
  maxSteps: { low: 40, medium: 48, high: 320 },
  /**
   * Roughness-based blur (0 disables blur and its extra passes). Kept off: its combiner
   * smears across the floor/sky depth edge and draws a visible line on the horizon.
   */
  blurDispersionStrength: { low: 0, medium: 0, high: 0 },
  strength: 4.5,
  /** Fresnel boost at grazing angles. Off: it washed the dark floor out to sky colour. */
  useFresnel: false,
  /** World-space ray length. m */
  maxDistance: 24,
  /** Ray-march step in screen pixels per tier (larger = faster, coarser). */
  step: { low: 4, medium: 4, high: 2 },
  thickness: 0.1,
  reflectionSpecularFalloffExponent: 1.4,
  /** Only surfaces at least this reflective get SSR: the lacquered floor (~9%), not the robot shell (4%). */
  reflectivityThreshold: 0.06,
} as const;

/**
 * SUN GLINTS (src/render/glint.ts): photographic glare where the sun's hot spot reflects into
 * the camera, drawn on top of everything. Strength follows the highlight's brightness: a small
 * glare for weak/grazing/distant hot spots, a hard knee to full blast when everything lines up.
 */
export const glint = {
  enabled: true,
  /** Small-glare tier: starts at `softStart` brightness and reaches `softLevel` of full size. */
  softStart: 0.03,
  softLevel: 0.4,
  /** Below this energy the glare follows a square-root curve so small glints stay visible. */
  perceptualKnee: 0.35,
  /** Hard knee: from `threshold` to `threshold + knee` the glare jumps to full blast. */
  threshold: 0.35,
  knee: 0.2,
  /** Distance fade: full within `fadeDistance` metres, then ~1/d down to `minDistanceFade`. */
  fadeDistance: 4,
  minDistanceFade: 0.3,
  /** Highlight sharpness (GGX alpha): sharp lobe for the full-blast tier, wide lobe for the small glare. */
  robotRoughness: 0.035,
  softRoughness: 0.16,
  /** Base sprite size as a fraction of screen height (it grows with energy). */
  robotScreenSize: 0.36,
  floorScreenSize: 0.3,
  intensity: 1.0,
  floorIntensity: 0.8,
  color: [1.0, 0.96, 0.9],
  /** Diffraction spikes (a six-blade aperture) and their fixed rotation. */
  rays: 6,
  rotation: 0.3,
  /** Colour separation along the spikes (red reaches further, blue shorter). */
  dispersion: 0.2,
  /** Lens ghosts: placed at `at` along glint -> screen centre (1 = centre, 2 = mirrored). */
  ghostThreshold: 0.25,
  ghosts: [
    { at: 0.55, size: 0.035, strength: 0.07, color: [1.0, 0.72, 0.42] },
    { at: 1.35, size: 0.06, strength: 0.05, color: [0.55, 1.0, 0.7] },
    { at: 1.8, size: 0.02, strength: 0.09, color: [0.7, 0.72, 1.0] },
    { at: 2.3, size: 0.09, strength: 0.035, color: [1.0, 0.6, 0.85] },
  ],
} as const;

/**
 * ROBOT SHADING (src/render/robotShading.ts): colour grade + fake ambient occlusion on the robot.
 * Grade: warm earthy bounce on down-facing surfaces, cool sky tint on up-facing ones.
 * AO: undersides and parts near the floor darken a little.
 */
export const robotShading = {
  /** Multipliers blended by facing (display space). */
  warm: [1.1, 0.93, 0.78],
  cool: [0.9, 0.97, 1.1],
  /** Sideways surfaces stay neutral; higher falloff = tint only on surfaces facing straight up/down. */
  gradeFalloff: 0.8,
  gradeStrength: 1,
  /** Darkening of undersides and of parts within `groundRange` metres of the floor. */
  underAO: 0.22,
  groundAO: 0.22,
  groundRange: 0.4,
  minAO: 0.6,
} as const;

/**
 * CAMERA MOTION BLUR (src/render/motionBlur.ts): screen-based, camera motion only.
 * Runs where SSR already renders the prepass (medium/high); strength eases to 0 while the camera rests.
 */
export const motionBlur = {
  /** Off on phones (medium): costly there, and at phone frame rates it smears badly. */
  enabled: { low: false, medium: false, high: true },
  /** Shutter: 1 = blur across a full frame of motion; lower = shorter streaks. */
  strength: 1.0,
  samples: { low: 6, medium: 8, high: 12 },
  /** Below these the camera counts as still and the effect is switched off. rad/s, m/s */
  minTurnRate: 0.25,
  minSpeed: 0.6,
  /** Above these the camera "cut" (teleport/snap) and the frame is not blurred. rad/s, m/s */
  cutTurnRate: 25,
  cutSpeed: 40,
  /** Fade-out time once the camera rests. ms */
  settleMs: 150,
} as const;

/**
 * GROUND EFFECTS (src/render/groundFx.ts): footprints and dust.
 * Each is a single draw call (thin instances).
 */
export const groundFx = {
  enabled: { low: false, medium: true, high: true },
  footprints: { max: 48, life: 7, opacity: 0.3, color: [0.92, 0.86, 0.78] },
  dust: {
    max: 96,
    life: 1.6,
    /** Peak opacity at birth; it thins as the puff diffuses (faint and soft). */
    opacity: 0.45,
    /** Blob shadow strength under each puff (relative to its opacity). */
    shadow: 0.55,
    /** All puffs start this much larger than their spawn size. */
    startScale: 1.6,
    /** Running speed (0..1 run blend) above which steps leave a dust trail. */
    trailRun: 0.4,
    color: [0.9, 0.86, 0.8],
    /** Lighting on the puffs (lit as soft spheres): sun, sky fill and warm floor bounce. */
    light: { sun: [0.95, 0.85, 0.72], sky: [0.4, 0.45, 0.55], bounce: [0.22, 0.18, 0.14] },
  },
} as const;

/** WIND (shared by dust and sound): breeze + random gusts (m/s), direction (rad). */
export const wind = {
  breeze: 1.1,
  gust: 4.2,
  gustEvery: [4, 11],
  direction: 0.6,
} as const;
