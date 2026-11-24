/**
 * GAIT: how the robot walks and runs.
 * A parametric procedural walk with a quarter of the first-principles human model
 * (`humanGait` below, src/robot/humanGait.ts) blended in. Multipliers scale the base values
 * in `tuning.ts -> animation`; the rest are absolute amounts. Everything stays
 * distance-driven, so feet do not slide.
 */
export interface GaitStyle {
  /** × base stride (longer = slower cadence at the same speed). */
  stride: number;
  /** × base foot lift. */
  lift: number;
  /** × base vertical body bob. */
  bob: number;
  /** × base arm swing. */
  armSwing: number;
  /** Extra elbow bend. rad */
  elbowBend: number;
  /** Pelvis yaw / roll amplitude. rad */
  pelvisYaw: number;
  pelvisRoll: number;
  /** Side-to-side weight shift over the stance foot. m */
  lateralShift: number;
  /** Whole-body side rock per step. rad */
  waddle: number;
  /** Heel strike + toe-off roll amount (0..1). */
  heelToe: number;
  /** Swing easing exponent: 1 = smooth, >1 = deliberate "servo" moves with holds. */
  swingEase: number;
  /** Footfall weight: hip dip + antenna kick on every step. */
  footfall: number;
  /** Squash on each footfall. */
  stepSquash: number;
  /** Head counter-bob (0 = rides the body, 1 = gimbal-steady). */
  headStabilize: number;
  /** Arm follow-through spring frequency (Hz, 0 = rigid). Lower = more lag. */
  armLag: number;
  /** × base crouch (knee bend while moving). */
  crouch: number;
  /** Shoulder counter-rotation against the pelvis (× pelvis yaw). */
  torsoTwist: number;
  /** Extra forward lean while moving. rad */
  lean: number;
  /** Upper body leans over the stance foot (side to side). rad */
  torsoSway: number;
  /** Arms swing slightly across the body as the shoulders twist. rad */
  armCross: number;
  /** Little forward head nod on each step. rad */
  headNod: number;
  /** 1 = drive the body with the first-principles human model (src/robot/humanGait.ts). */
  human: number;
}

export const gait: GaitStyle = {
  stride: 1.06,
  lift: 0.85,
  bob: 0.8,
  armSwing: 0.85,
  elbowBend: 0.08,
  pelvisYaw: 0.15,
  pelvisRoll: 0.06,
  lateralShift: 0.014,
  waddle: 0.0,
  heelToe: 1,
  swingEase: 1,
  footfall: 0.25,
  stepSquash: 0.12,
  headStabilize: 0.75,
  armLag: 2.2,
  crouch: 1,
  torsoTwist: 1.7,
  lean: 0.03,
  headNod: 0.02,
  human: 0.25,
  torsoSway: 0,
  armCross: 0,
};

/**
 * HUMAN GAIT: a first-principles model of human walking and running,
 * retuned for the robot's proportions. Pairs are { walk, run } and blend with speed.
 * Angles in radians, distances in metres. Implementation: src/robot/humanGait.ts.
 */
export const humanGait = {
  /** Fraction of the cycle each foot is on the ground (walk ≈ 60 %, run ≈ 36 %: flight phase). */
  duty: { walk: 0.6, run: 0.36 },
  /** Knee bend while moving (pelvis lowered). */
  crouch: { walk: 0.035, run: 0.075 },
  /** Fraction of the legs' geometric reach used for the stance sweep. */
  reachUse: 0.92,
  /** Stride at a crawl, as a fraction of full stride (cadence and stride both grow with speed). */
  slowStride: 0.5,
  /** Inverted-pendulum bob (walk: high at mid-stance) / spring bob (run: low at mid-stance). */
  bob: { walk: 0.011, run: 0.024 },
  /** Side-to-side shift of the pelvis over the stance foot. */
  lateral: { walk: 0.026, run: 0.008 },
  /** Pelvic rotation: the swinging leg's hip swivels forward. */
  pelvisYaw: { walk: 0.22, run: 0.14 },
  /** Pelvic list: the unsupported side drops. */
  pelvisRoll: { walk: 0.085, run: 0.05 },
  /** Shoulder girdle counter-rotation (world space, opposite to the pelvis). */
  thoraxYaw: { walk: 0.21, run: 0.26 },
  /** Trunk tilt over the stance foot (world space). */
  trunkTilt: { walk: 0.085, run: 0.03 },
  /** Forward trunk lean. */
  trunkForward: { walk: 0.03, run: 0.12 },
  /** Shoulder swing amplitude and average backward hang. */
  armSwing: { walk: 0.5, run: 0.95 },
  armBack: { walk: 0.06, run: 0.0 },
  /** Elbow flexion, plus extra on the forward swing. */
  elbow: { walk: 0.32, run: 1.45 },
  elbowForward: { walk: 0.4, run: 0.3 },
  /** Arms lag the legs a little (pendulum), as a fraction of the cycle. */
  armLag: 0.04,
  /** Hands swing slightly across the body on the forward swing. */
  armCross: 0.22,
  /** Arms carried slightly away from the round torso. */
  armSpread: { walk: 0.1, run: 0.16 },
  /** Half distance between the feet (narrower than the hips). */
  stepWidth: { walk: 0.08, run: 0.06 },
  toeOut: 0.12,
  /** Foot angle at heel strike (toes up) and at push-off (heel up). */
  heelStrike: { walk: -0.3, run: -0.12 },
  toeOff: { walk: 0.62, run: 0.7 },
  /** Extra ankle lift in swing, and minimum toe clearance. */
  swingLift: { walk: 0.045, run: 0.12 },
  toeClearance: 0.012,
  /** Head stays level and gaze forward. */
  headLevel: 0.85,
  headStabilize: 0.35,
} as const;
