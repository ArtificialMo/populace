/**
 * GAMEPLAY TUNING — the single place for balance parameters.
 *
 * Community balance requests ("jump higher", "run faster", "camera too slow")
 * should be satisfied by editing values here, not by changing logic.
 * Units: metres, seconds, radians. Every value is documented with its effect.
 * Keep `tests/unit/tuning.test.ts` passing (it enforces sane ranges).
 */

export const movement = {
  /** Top speed when walking (stick fully pushed or WASD without Shift). m/s */
  walkSpeed: 2.3,
  /** Top speed when running (Shift, or stick pushed to the edge). m/s */
  runSpeed: 5.8,
  /** Fraction of touch/gamepad stick travel that maps to walking; beyond it blends to running. */
  analogWalkZone: 0.72,
  /** Stick deadzone (0..1). */
  analogDeadzone: 0.12,
  /** How quickly the robot reaches the target speed on the ground. m/s² */
  groundAcceleration: 20,
  /** How quickly it stops when input is released. m/s² */
  groundDeceleration: 26,
  /** Extra braking when reversing direction (makes turnarounds snappy, adds weight). m/s² */
  turnaroundDeceleration: 38,
  /** Air control as a fraction of ground acceleration (0 = none, 1 = full). */
  airControl: 0.55,
  /** Max facing turn rate when standing still / walking / running. rad/s */
  turnRateSlow: 21,
  turnRateFast: 13.5,
} as const;

export const jumping = {
  /** Apex height of a full (held) jump. m */
  jumpHeight: 1.15,
  /** Downward acceleration while rising with jump held. m/s² */
  gravity: 26,
  /** Gravity multiplier while falling (snappier, weightier landings). */
  fallGravityMultiplier: 1.65,
  /** Gravity multiplier when jump is released early (short hops). */
  lowJumpGravityMultiplier: 2.4,
  /** Max fall speed. m/s */
  terminalVelocity: 30,
  /** Grace period after walking off a ledge during which jump still works. s */
  coyoteTime: 0.12,
  /** A jump pressed this long before landing still triggers on landing. s */
  jumpBuffer: 0.14,
  /** Horizontal speed kept when jumping (1 = all). */
  jumpMomentumKeep: 1,
  /** Brace before take-off: a jump pressed on the ground crouches this long, then launches. s (0 = instant) */
  jumpSquat: 0.09,
  /** Apex height of the mid-air double jump. m */
  doubleJumpHeight: 1.55,
  /** Duration of the quick 360° flourish spin on a standard double jump. s */
  doubleJumpSpinDuration: 0.34,
} as const;

export const grind = {
  /** Minimum speed while grinding so the robot always keeps exciting momentum. m/s */
  minSpeed: 6.2,
  /** Top grind speed when pushing forward / going downhill / after tricks. m/s */
  maxSpeed: 12.8,
  /** Extra forward speed capture when jumping onto a rail. m/s */
  latchMomentumBoost: 1.0,
  /** Forward speed multiplier preserved when jumping off a rail. */
  launchMomentumBoost: 1.08,
  /** Seconds after launching off a rail during which air drag won't brake forward carry. s */
  launchCarryTime: 0.45,
  /** Acceleration along the rail when holding forward / sprint. m/s² */
  accel: 8.8,
  /** Gravity acceleration along rail slopes (downhill speeds up, uphill slows down). m/s² */
  slopeGravity: 12,
  /** Horizontal capture radius when landing on a rail. m */
  latchRadius: 0.6,
  /** Vertical capture window above / below the rail top. m */
  latchHeightAbove: 0.45,
  latchHeightBelow: 0.4,
  /** Jump height when popping off a rail (slightly higher than ground jump for transfers). m */
  jumpHeight: 1.55,
  /** Cooldown before re-latching onto the same rail after jumping off. s */
  reLatchCooldown: 0.22,
  /** Duration of a flip or spin trick. s */
  trickDuration: 0.54,
  /** Duration of the snappy random quick trick on a rail double-jump. s */
  quickTrickDuration: 0.36,
  /** Speed boost awarded when performing an on-rail trick or landing a combo. m/s */
  trickBoost: 1.6,
  /** Peak height of the quick hop during an on-rail trick. m */
  railHopHeight: 0.48,
  /** Seconds of continuous grinding between automatic Long Grind multiplier bonuses. s */
  longGrindStep: 1.25,
  /** Combo meter drain rate while airborne (1/s) and while grounded (1/s). */
  comboAirDrain: 0.2,
  comboGroundDrain: 0.65,
} as const;

export const car = {
  /** Seconds of continuous sprinting required to transform into car mode. s */
  sprintTriggerTime: 2.0,
  /** Top driving speed in car mode. m/s */
  topSpeed: 10.6,
  /** Forward acceleration in car mode. m/s² */
  acceleration: 15,
  /** Steering turn rate in car mode. rad/s */
  turnRate: 5.8,
  /** Grace time after releasing sprint before transforming back to robot. s */
  exitGraceTime: 0.35,
  /** Duration of the robot <-> skateboard, car, and boat transform animations. s (half a second) */
  morphDuration: 0.5,
} as const;

export const boat = {
  /** Top gliding speed on water. m/s */
  topSpeed: 9.8,
  /** Forward acceleration on water. m/s² */
  acceleration: 12,
  /** Water drag deceleration when coasting. m/s² */
  deceleration: 5.5,
  /** Steering turn rate on water. rad/s */
  turnRate: 4.8,
  /** Predictive raycast lookahead time to trigger transforms before contact. s */
  raycastLookahead: 0.48,
} as const;

export const camera = {
  /** Distance from the robot. m */
  distance: 4.8,
  minDistance: 2.6,
  maxDistance: 10,
  /** Height of the look-at pivot above the robot's feet. m */
  pivotHeight: 0.95,
  /** Default and limits of vertical angle (radians above horizon). */
  defaultPitch: 0.17,
  minPitch: -0.12,
  maxPitch: 1.25,
  /** Mouse sensitivity, radians per pixel. */
  mouseSensitivity: 0.0032,
  /** Right-stick / gamepad look speed at full deflection. rad/s */
  stickYawSpeed: 3.6,
  stickPitchSpeed: 2.2,
  /** Response curve exponent for stick look (higher = finer control near centre). */
  stickCurve: 1.6,
  invertY: false,
  /** Position smoothing (higher = tighter follow). 1/s */
  followSharpness: 10,
  /** Vertical follow is softer so jumps feel big. 1/s */
  followSharpnessVertical: 4.5,
  /** Look-ahead in the direction of travel, metres per m/s of speed. */
  lookAhead: 0.12,
  /** Gentle auto-rotation behind the robot when moving without camera input. rad/s (0 disables). */
  autoFollowRate: 0.7,
  /** Seconds after the last manual camera input before auto-follow resumes. */
  autoFollowDelay: 1.6,
  /** Field of view (vertical, radians) walking and at full run. */
  fov: 0.82,
  fovRun: 0.9,
  /** Zoom per mouse-wheel notch / pinch. */
  zoomStep: 0.6,
} as const;

export const animation = {
  /** Distance covered by one full walk / run cycle (two steps). m */
  walkStride: 0.64,
  runStride: 1.2,
  /** Fraction of the cycle each foot is planted. */
  walkDuty: 0.55,
  runDuty: 0.32,
  /** Foot lift at walk / run. m */
  walkStepHeight: 0.075,
  runStepHeight: 0.15,
  /** Vertical body bob amplitude. m */
  walkBob: 0.025,
  runBob: 0.06,
  /** Arm swing amplitude (radians). */
  walkArmSwing: 0.55,
  runArmSwing: 1.05,
  /** Forward lean at full run and per m/s² of acceleration. rad */
  runLean: 0.2,
  accelLean: 0.018,
  maxAccelLean: 0.3,
  /** Bank into turns: radians per (rad/s × m/s). */
  turnBank: 0.035,
  maxTurnBank: 0.3,
  /** Landing squash: hip drop per m/s of impact speed, clamped. m */
  landingDropPerSpeed: 0.022,
  maxLandingDrop: 0.2,
  /** Jump brace: how far the hips dip, how much the trunk leans and the arms swing back. m / rad */
  jumpSquatDepth: 0.13,
  jumpSquatLean: 0.26,
  jumpSquatArms: 0.85,
  /** Landing crouch: depth per m/s of impact speed, clamped; total duration. m / s */
  landCrouchPerSpeed: 0.016,
  landCrouchMin: 0.035,
  landCrouchMax: 0.15,
  landCrouchTime: 0.6,
  /** Landing stumble: forward pitch and sideways stagger kicks (springs overshoot and settle). rad/s per unit impact */
  landStumblePitch: 3.2,
  landStumbleRoll: 1.8,
  /** Arm follow-through on landing: arms fling forward/out, overshoot, settle. */
  landArmFling: 7,
  /** Idle personality: first little act (a wave), then a random act every few seconds. s */
  idleFirstAct: 4.5,
  idleActEvery: [5, 8],
  /** Sits down after this long idle, dozes off a few seconds later. s */
  idleSitAfter: 25,
  idleDozeAfter: 4,
  /** Pelvis height when sitting on the floor. m */
  sitPelvisHeight: 0.115,
  /**
   * Easter egg: swing the camera around a lot (any direction, back and forth counts) within
   * the window and he gets dizzy. Total camera rotation, in radians (~2 turns' worth).
   */
  dizzyRotation: 12,
  dizzyWindow: 2,
  dizzyDuration: 3.2,
  dizzyCooldown: 6,
  /** Purely visual stagger back (the character's real position never changes). m */
  dizzyStepBack: 0.11,
  /**
   * Turn overshoot: on fast turns the chest, head, arms and antenna lag behind (radians per
   * rad/s of turn rate, clamped), then swing past and settle when the turn stops.
   */
  turnLag: 0.11,
  turnLagMax: 0.7,
  /** Spring for the lag: frequency (Hz) and damping (lower = more overshoot). */
  turnLagFrequency: 1.6,
  turnLagDamping: 0.32,
  /**
   * DISNEY PRINCIPLES (tuning).
   * Squash & stretch in the air: body stretch per m/s of vertical speed (volume preserved).
   */
  airStretchPerSpeed: 0.04,
  airStretchMax: 0.22,
  /** Anticipation: counter-lean back (rad/s kick) when setting off from standing. */
  startAnticipation: 1.6,
  /** Follow-through: forward pitch kick (rad/s) when braking hard from a run. */
  stopFollowThrough: 4.5,
  /** Seconds standing still before the robot looks at the camera. */
  idleLookAtCameraDelay: 2.8,
  /** Average seconds between blinks. */
  blinkInterval: 3.4,
} as const;

export const simulation = {
  /** Fixed physics/controller tick rate. Hz */
  tickRate: 120,
  /** Max ticks per frame (avoids a spiral of death after tab switches). */
  maxTicksPerFrame: 8,
} as const;

export type MovementTuning = typeof movement;
export type JumpTuning = typeof jumping;
