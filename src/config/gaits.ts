/**
 * GAIT STYLES: three locomotion personalities layered on the procedural rig.
 * Multipliers scale the base values in `tuning.ts → animation`; the rest are
 * absolute amounts. Switch in game with G (or the Walk buttons); the choice blends
 * smoothly. Everything stays distance-driven, so feet never slide.
 */
export interface GaitStyle {
  id: string;
  name: string;
  blurb: string;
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
}

export const gaits: readonly GaitStyle[] = [
  {
    id: "natural",
    name: "Natural",
    blurb: "Human-like: swivelling hips, counter-twisting torso swaying over each step, big loose arm swing, heel-toe roll.",
    stride: 1.06,
    lift: 0.85,
    bob: 0.8,
    armSwing: 1.2,
    elbowBend: 0.08,
    pelvisYaw: 0.34,
    pelvisRoll: 0.12,
    lateralShift: 0.03,
    waddle: 0.0,
    heelToe: 1,
    swingEase: 1,
    footfall: 0.25,
    stepSquash: 0.12,
    headStabilize: 0.6,
    armLag: 2.2,
    crouch: 1,
    torsoTwist: 1.85,
    lean: 0.03,
    headNod: 0.02,
    torsoSway: 0.07,
    armCross: 0.18,
  },
  {
    id: "bouncy",
    name: "Bouncy",
    blurb: "Cartoon spring: big bounce and squash, waddle, pumping arms, floppy head.",
    stride: 0.84,
    lift: 1.4,
    bob: 2.1,
    armSwing: 1.25,
    elbowBend: 0.38,
    pelvisYaw: 0.18,
    pelvisRoll: 0.09,
    lateralShift: 0.02,
    waddle: 0.07,
    heelToe: 0.45,
    swingEase: 0.8,
    footfall: 0.55,
    stepSquash: 0.75,
    headStabilize: 0,
    armLag: 3.4,
    crouch: 1.25,
    torsoTwist: 1.4,
    lean: 0.0,
    headNod: 0.09,
    torsoSway: 0.05,
    armCross: 0.12,
  },
  {
    id: "servo",
    name: "Servo",
    blurb: "Heavy little machine: deliberate eased steps, low stance, weighty clunk per footfall.",
    stride: 1.0,
    lift: 0.7,
    bob: 0.35,
    armSwing: 0.55,
    elbowBend: 0.5,
    pelvisYaw: 0.05,
    pelvisRoll: 0.025,
    lateralShift: 0.006,
    waddle: 0.0,
    heelToe: 0.15,
    swingEase: 2.4,
    footfall: 1.0,
    stepSquash: 0.25,
    headStabilize: 1,
    armLag: 0,
    crouch: 1.6,
    torsoTwist: 0.4,
    lean: 0.06,
    headNod: 0.0,
    torsoSway: 0.02,
    armCross: 0.04,
  },
];

export const defaultGait = 0;
