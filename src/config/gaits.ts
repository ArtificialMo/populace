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
  /** 1 = drive the body with the first-principles human model (src/robot/humanGait.ts). */
  human: number;
  /** 1 = drive the body with captured human motion (src/robot/mocapGait.ts). */
  mocap: number;
  /** 1 = drive the body with the robot gait model (src/robot/robotGait.ts). */
  robot: number;
}

export const gaits: readonly GaitStyle[] = [
  {
    id: "natural",
    name: "Natural",
    blurb: "Human-like: heel-toe roll, weight shift, counter-rotating shoulders, loose arms.",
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
    human: 0,
    mocap: 0,
    robot: 0,
    torsoSway: 0,
    armCross: 0,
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
    human: 0,
    mocap: 0,
    robot: 0,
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
    human: 0,
    mocap: 0,
    robot: 0,
    torsoSway: 0.02,
    armCross: 0.04,
  },
  {
    id: "human",
    name: "Human",
    blurb: "First-principles human gait: heel-to-toe roll, pendulum pelvis, hip swivel and drop, counter-twisting trunk, lagging arm swing.",
    // Motion comes from `humanGait` below; only footfall/head values here are used.
    stride: 1,
    lift: 1,
    bob: 1,
    armSwing: 1,
    elbowBend: 0,
    pelvisYaw: 0,
    pelvisRoll: 0,
    lateralShift: 0,
    waddle: 0,
    heelToe: 0,
    swingEase: 1,
    footfall: 0.12,
    stepSquash: 0.06,
    headStabilize: 0.35,
    armLag: 0,
    crouch: 1,
    torsoTwist: 0,
    lean: 0,
    headNod: 0.01,
    human: 1,
    mocap: 0,
    robot: 0,
    torsoSway: 0,
    armCross: 0,
  },
  {
    id: "mocap",
    name: "Mocap",
    blurb: "A real person's walk and jog (CMU motion capture, subject 35), retargeted to the robot.",
    // Motion comes from `mocapGait` below; only footfall/head values here are used.
    stride: 1,
    lift: 1,
    bob: 1,
    armSwing: 1,
    elbowBend: 0,
    pelvisYaw: 0,
    pelvisRoll: 0,
    lateralShift: 0,
    waddle: 0,
    heelToe: 0,
    swingEase: 1,
    footfall: 0.1,
    stepSquash: 0.05,
    headStabilize: 0.35,
    armLag: 0,
    crouch: 1,
    torsoTwist: 0,
    lean: 0,
    headNod: 0.01,
    human: 0,
    mocap: 1,
    robot: 0,
    torsoSway: 0,
    armCross: 0,
  },
  {
    id: "robot",
    name: "Robot",
    blurb: "A modern humanoid robot: hips shift its weight, chest and head gyro-steady, feet set down flat, crisp arm swing, scanning glances.",
    // Motion comes from `robotGait` below; only footfall/head values here are used.
    stride: 1,
    lift: 1,
    bob: 1,
    armSwing: 1,
    elbowBend: 0,
    pelvisYaw: 0,
    pelvisRoll: 0,
    lateralShift: 0,
    waddle: 0,
    heelToe: 0,
    swingEase: 1,
    footfall: 0.32,
    stepSquash: 0,
    headStabilize: 1,
    armLag: 0,
    crouch: 1,
    torsoTwist: 0,
    lean: 0,
    headNod: 0,
    human: 0,
    mocap: 0,
    robot: 1,
    torsoSway: 0,
    armCross: 0,
  },
  {
    id: "natural-plus",
    name: "Natural+",
    blurb: "Natural, with a quarter of the Human model blended in: a touch more heel-to-toe roll, pendulum pelvis and trunk counter-twist.",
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
    mocap: 0,
    robot: 0,
    torsoSway: 0,
    armCross: 0,
  },
];

export const defaultGait = 0;

/**
 * HUMAN GAIT (style 4): a first-principles model of human walking and running,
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

/**
 * MOCAP GAIT (style 5): captured human walk + jog (src/robot/mocapGait.data.ts, generated by
 * scripts/dev/mocap-to-gait.ts from CMU subject 35). Pairs are { walk, run }.
 *
 * Why stretch the stride: the game walks at 2.3 m/s, about 2.8x the natural walking speed
 * for the robot's 0.39 m legs (Froude scaling). Played at true proportions the steps would
 * have to come ~4 times a second; stretching the step length (with a little more knee bend
 * so the legs can reach) brings the cadence to a believable ~3 per second.
 */
export const mocapGait = {
  strideStretch: { walk: 1.35, run: 1.3 },
  /** Extra knee bend (pelvis lowered) so the stretched steps stay within reach. m */
  crouch: { walk: 0.03, run: 0.04 },
  slowStride: 0.5,
  /** Scale of the captured pelvis/trunk motion (1 = as captured). */
  bodyScale: { walk: 1, run: 1 },
  /** Scale of the captured arm swing (1 = as captured). */
  armScale: { walk: 1, run: 1 },
  /** Arms carried wider than a person's (round robot torso). rad */
  armSpread: { walk: 0.1, run: 0.15 },
  /** Half distance between the feet. m */
  stepWidth: { walk: 0.078, run: 0.06 },
  /** Cap on foot pitch (the robot's rigid foot cannot curl like a human's). rad */
  maxFootPitch: 1.1,
  headLevel: 0.85,
  headStabilize: 0.35,
} as const;

/**
 * ROBOT GAIT (style 6): natural, but a machine. Implementation: src/robot/robotGait.ts.
 * Pairs are { walk, run }. Angles in radians, distances in metres.
 */
export const robotGait = {
  /** Longer double support than a person: stable, deliberate. */
  duty: { walk: 0.58, run: 0.38 },
  /** Bent-knee gait (the body glides at near-constant height). */
  crouch: { walk: 0.065, run: 0.085 },
  reachUse: 0.92,
  slowStride: 0.5,
  bob: { walk: 0.004, run: 0.012 },
  /** Hips carry the weight over each stance foot (how humanoid robots balance). */
  lateral: { walk: 0.032, run: 0.012 },
  /** >1 holds the weight over each foot and moves across crisply. */
  shiftSharpness: 1.8,
  pelvisYaw: { walk: 0.1, run: 0.08 },
  /** How much of the hip swivel reaches the chest (0 = perfectly gyro-stabilised). */
  chestFollow: 0.15,
  lean: { walk: 0.05, run: 0.14 },
  /** Swing foot lift (carried flat). */
  lift: { walk: 0.05, run: 0.11 },
  /** Size of the heel-toe roll at contact / lift-off. rad */
  heelToe: { walk: 0.22, run: 0.35 },
  stepWidth: { walk: 0.085, run: 0.07 },
  toeOut: 0,
  armSwing: { walk: 0.34, run: 0.75 },
  /** >1 squares the arm swing (holds, then reverses crisply). */
  armSharpness: 1.6,
  armLag: 0.02,
  armSpread: { walk: 0.12, run: 0.16 },
  /** Elbows held at a fixed bend. rad */
  elbow: { walk: 0.5, run: 1.4 },
  /** Scanning glances while moving: max yaw, seconds between glances, response (Hz). */
  scan: { amplitude: 0.32, minInterval: 1.2, maxInterval: 3, frequency: 6 },
} as const;
