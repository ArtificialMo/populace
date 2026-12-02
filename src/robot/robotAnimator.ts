import { animation as A, car as CAR, movement } from "../config/tuning.ts";
import { Spring, TAU, clamp, clamp01, damp, lerp, noise1, smoothstep, angleDelta, rng } from "../core/math.ts";
import type { TrickKind } from "../game/characterController.ts";
import { type RobotRig, type LegRig } from "./robotModel.ts";
import type { SkateboardRig } from "./skateboardMesh.ts";
import { RIG } from "./rig.ts";
import { solveLeg3D } from "./legIK.ts";
import { emptyPose, blendPose, type LocoPose } from "./locoPose.ts";
import { humanPose, humanStride } from "./humanGait.ts";
import { gait as GAIT, type GaitStyle } from "../config/gaits.ts";

type GaitNumbers = GaitStyle;
/** Ease for the swing phase: k = 1 is a plain smoothstep curve; k > 1 holds at the ends. */
const easeSwing = (u: number, k: number) => (u < 0.5 ? 0.5 * Math.pow(2 * u, k) : 1 - 0.5 * Math.pow(2 - 2 * u, k));
const LEGS_AIR: ReadonlyArray<readonly [number, number]> = [
  [0.07, 0.17],
  [-0.09, 0.08],
];
const ANT_W_BASE = [0.25, 0.2, 0.15] as const;
const ANT_W_TIP = [0.0, 0.2, 0.35] as const;

/**
 * Procedural animation: everything is derived from the controller's physical
 * state, so animation always matches movement (no foot sliding, no canned clip
 * mismatch) and automatically adapts when tuning changes speeds or gravity.
 *
 *  - Gait phase advances by distance travelled; walk↔run blend by speed.
 *  - Feet are placed by 2-bone IK, planted during stance.
 *  - Lean from acceleration, bank into turns, squash/stretch on jump/land.
 *  - Springs provide secondary motion (head bobble, antenna wobble).
 */

export interface AnimInput {
  dt: number;
  time: number;
  speed: number;
  /** Speed blend 0 = walk, 1 = run (from controller). */
  runBlend: number;
  forwardAccel: number;
  yawRate: number;
  grounded: boolean;
  vy: number;
  jumped: boolean;
  landed: number;
  /** Yaw from the robot's facing to the camera (radians) — for idle "look at you". */
  cameraYawRelative: number;
  /** 0..1 progress through the pre-jump brace (0 when not bracing). */
  squat?: number;
  /** True while grinding along a rail. */
  grinding?: boolean;
  /** Current grind speed (m/s). */
  grindSpeed?: number;
  /** -1..1 lateral balance lean while grinding. */
  grindLean?: number;
  /** Active flip/spin trick, if any. */
  trickKind?: TrickKind | null;
  /** 0..1 progress through the active trick. */
  trickProgress?: number;
  /** True on the frame the robot latches onto a rail. */
  grindStarted?: boolean;
  /** True on the frame an on-rail trick lands back on the rail. */
  trickLanded?: boolean;
  /** 0..1 progress through the quick 360° double-jump flourish spin. */
  doubleJumpSpin?: number;
  /** True when the robot should smoothly morph into skateboard mode. */
  boardMode?: boolean;
  /** True when the robot should smoothly morph into car mode. */
  carMode?: boolean;
  /** True when the robot should smoothly morph into boat mode. */
  boatMode?: boolean;
  /** True while physically gliding on water. */
  inWater?: boolean;
}

type Expression = "neutral" | "squint" | "wide" | "squeeze";

export class RobotAnimator {
  private phase = 0;
  private amp = 0;
  private air = new Spring(0, 3.2, 0.9);
  private grindBlend = new Spring(0, 5.5, 0.85);
  private boardMorphVal = 0;
  private carMorphVal = 0;
  private boatMorphVal = 0;
  private robotVisible = true;
  private lean = new Spring(0, 2.4, 0.8);
  private bank = new Spring(0, 2.2, 0.8);
  private hipDrop = new Spring(0, 3.8, 0.42);
  private stretch = new Spring(0, 4.2, 0.32);
  private headPitch = new Spring(0, 3.1, 0.38);
  private headYaw = new Spring(0, 1.8, 0.75);
  private headRoll = new Spring(0, 2.6, 0.45);
  // Antenna: base sway (slow, loose), tip whip (faster, lags the base) and coil squash.
  private antPitch = new Spring(0, 2.2, 0.07);
  private antRoll = new Spring(0, 2.0, 0.07);
  private antTipPitch = new Spring(0, 3.6, 0.09);
  private antTipRoll = new Spring(0, 3.4, 0.09);
  private antCoil = new Spring(1, 5.5, 0.1);
  private lastHeadYaw = 0;
  private eyeScale = new Spring(1, 7, 0.6);
  private eyeShift = new Spring(0, 4, 0.9);
  private idleTime = 0;
  private blinkTimer = 2;
  private blinkT = -1;
  private squeezeTimer = 0;
  private lastForwardAccel = 0;
  private readonly rand = rng(7);
  private readonly prevLegPhase = [0, 0.5];
  private readonly armFollow = [new Spring(0, 2.2, 0.55), new Spring(0, 2.2, 0.55)];
  /** Locomotion poses: parametric styles (A), human model (B), blended result. */
  private readonly poseA = emptyPose();
  private readonly poseB = emptyPose();
  private readonly pose = emptyPose();
  private readonly footTmp = { x: 0, y: 0, z: 0, pitch: 0, yaw: 0 };
  /** Pre-jump brace (springs to the crouch and snaps back on take-off) and landing crouch. */
  private readonly brace = new Spring(0, 9, 1);
  private landT = -1;
  private landDepth = 0;
  /** Idle personality: current act (wave / look around / foot tap), sitting and dozing. */
  private idleAct: "wave" | "look" | "tap" | null = null;
  private idleActT = 0;
  private idleActDur = 0;
  private nextIdleAct: number = A.idleFirstAct;
  private waved = false;
  private lookAroundSide = 1;
  private sitW = 0;
  /** Turn overshoot: body (chest/arms) and head lag springs, the head looser than the chest. */
  private readonly turnBody = new Spring(0, 1.6, 0.32);
  private readonly turnHead = new Spring(0, 1.3, 0.28);
  /** Disney principles: start anticipation / stop follow-through (trunk pitch), wave timing. */
  private readonly pitchKick = new Spring(0, 2.2, 0.3);
  private prevSpeed = 0;
  private braking = false;
  private waveRelease = new Spring(0, 2.8, 0.3);
  private prevWaveW = 0;
  /** Dizzy easter egg: seconds since it started (-1 = not dizzy). */
  private dizzyT = -1;

  /** Make him wave hello right now (used by intro/showcase clips). */
  wave(): void {
    this.idleAct = "wave";
    this.idleActT = 0;
    this.idleActDur = 1.8;
    this.waved = true;
    this.onAct?.("wave");
  }

  /** Make him dizzy (camera spun around him). Visual only: he never actually moves. */
  dizzy(): void {
    if (this.dizzyT < 0) {
      this.dizzyT = 0;
      this.onAct?.("dizzy");
      this.eyeScale.impulse(3);
      this.antRoll.impulse(6);
    }
  }
  get isDizzy(): boolean {
    return this.dizzyT >= 0;
  }
  /** Landing stumble (trunk pitch / stagger) and arm follow-through: underdamped springs. */
  private readonly stumblePitch = new Spring(0, 1.9, 0.32);
  private readonly stumbleRoll = new Spring(0, 2.1, 0.3);
  private readonly armFling = new Spring(0, 2.4, 0.28);

  /** Called on each heel strike: leg index (0 = right) and step weight 0..1 (footprints, dust, sound). */
  onStep: ((leg: number, weight: number) => void) | null = null;
  /** Called on personality moments (sound chirps). */
  onAct: ((kind: "wave" | "dizzy" | "doze" | "wake") => void) | null = null;
  private dozing = false;
  /** True while sitting (for the effects/sound layers). */
  get isSitting(): boolean {
    return this.sitW > 0.5;
  }

  private readonly rig: RobotRig;
  private readonly skateboard: SkateboardRig | null;
  private readonly car: SkateboardRig | null;
  private readonly boat: SkateboardRig | null;
  constructor(
    rig: RobotRig,
    skateboard: SkateboardRig | null = null,
    car: SkateboardRig | null = null,
    boat: SkateboardRig | null = null,
  ) {
    this.rig = rig;
    this.skateboard = skateboard;
    this.car = car;
    this.boat = boat;
  }

  /** Current 0..1 smooth robot -> skateboard morph value (0.5 s transform). */
  get boardMorph(): number {
    return this.boardMorphVal;
  }

  /** Current 0..1 smooth robot -> car morph value (0.5 s transform). */
  get carMorph(): number {
    return this.carMorphVal;
  }

  /** Current 0..1 smooth robot -> boat morph value (0.5 s transform). */
  get boatMorph(): number {
    return this.boatMorphVal;
  }

  update(s: AnimInput): void {
    const dt = Math.min(s.dt, 1 / 20);
    const r = this.rig;
    const speed = s.speed;
    const run = s.grounded ? s.runBlend : lerp(s.runBlend, 0, 0.3);

    const g = GAIT;

    // ---- Gait phase ----
    // Blend weights: parametric walk + a share of the first-principles human model.
    const wHuman = clamp01(g.human);
    const wParam = 1 - wHuman;
    const paramStride = lerp(A.walkStride, A.runStride, run) * g.stride;
    const stride = Math.max(
      1e-3,
      (wParam > 0.001 ? wParam * paramStride : 0) +
        (wHuman > 0.001 ? wHuman * humanStride(speed, run, movement.walkSpeed) : 0),
    );
    const targetAmp = s.grounded ? smoothstep(0.02, 0.7, speed) : 0;
    this.amp = damp(this.amp, targetAmp, targetAmp > this.amp ? 12 : 7, dt);
    if (s.grounded) this.phase = (this.phase + (speed / stride) * dt) % 1;
    const duty = lerp(A.walkDuty, A.runDuty, run);
    // Stance sweep = distance the planted foot travels under the body (no sliding by construction).
    // Clamp to what the legs can physically reach at the current crouch so tuning can never
    // produce over-extended legs; beyond the clamp the feet slide slightly instead.
    const crouchNow = lerp(0.03, 0.065, run) * this.amp * g.crouch;
    const hNow = RIG.pelvisHeight - crouchNow - 0.02 - RIG.ankleHeight;
    const reach = (RIG.thigh + RIG.shin) * 0.985;
    const maxSweep = 2 * Math.sqrt(Math.max(0, reach * reach - hNow * hNow));
    const sweep = Math.min(duty * stride, maxSweep) * this.amp;
    const lift = lerp(A.walkStepHeight, A.runStepHeight, run) * this.amp * g.lift;

    // ---- Air & events ----
    const grinding = !!s.grinding;
    const grindW = clamp01(this.grindBlend.update(grinding ? 1 : 0, dt));
    const airW = this.air.update(s.grounded || grinding ? 0 : 1, dt);
    if (s.jumped) {
      this.stretch.impulse(1.6);
      this.headPitch.impulse(-1.2);
      this.antPitch.impulse(5);
      this.eyeScale.impulse(3);
    }
    if (s.grindStarted || s.trickLanded) {
      this.hipDrop.impulse(-0.65);
      this.stretch.impulse(-1.4);
      this.antPitch.impulse(-5);
      this.eyeScale.impulse(2.5);
    }
    if (s.landed > 0.5) {
      const k = clamp01(s.landed / 14);
      // Landing crouch: compress quickly (depth from impact speed), hold, recover.
      this.landT = 0;
      this.landDepth = clamp(s.landed * A.landCrouchPerSpeed, A.landCrouchMin, A.landCrouchMax);
      // Stumble: pitch forward (overshoots and catches), stagger to a random side; arms fling.
      const impact = this.landDepth / A.landCrouchMax;
      this.stumblePitch.impulse(A.landStumblePitch * impact);
      this.stumbleRoll.impulse((this.rand() < 0.5 ? -1 : 1) * A.landStumbleRoll * impact * (0.6 + 0.4 * this.rand()));
      this.armFling.impulse(A.landArmFling * impact);
      this.stretch.impulse(-1.4 - 2.5 * k);
      this.headPitch.impulse(1.5 + 4 * k);
      this.antPitch.impulse(-6 - 10 * k);
      if (k > 0.45) this.squeezeTimer = 0.28;
    }

    // ---- Lean, bank ----
    const accel = clamp(s.forwardAccel * A.accelLean, -A.maxAccelLean, A.maxAccelLean);
    if (s.grounded) {
      // Anticipation: setting off from standing, the trunk first rocks back, then leans in.
      if (this.prevSpeed < 0.25 && speed >= 0.25 && s.forwardAccel > 4) this.pitchKick.impulse(-A.startAnticipation);
      // Follow-through: braking hard from a run, the trunk keeps going and springs back.
      const braking = this.prevSpeed > movement.walkSpeed * 0.9 && s.forwardAccel < -12;
      if (braking && !this.braking) this.pitchKick.impulse(A.stopFollowThrough);
      this.braking = braking;
    }
    this.prevSpeed = speed;
    const kick = this.pitchKick.update(0, dt);
    const lean = kick + this.lean.update(run * A.runLean + accel * (s.grounded ? 1 : 0.3) + airW * 0.06, dt);
    const bankTarget = clamp(-s.yawRate * speed * A.turnBank, -A.maxTurnBank, A.maxTurnBank);
    // ---- Turn overshoot: parts trail a fast turn, then swing past and settle ----
    this.turnBody.frequency = A.turnLagFrequency;
    this.turnBody.damping = A.turnLagDamping;
    this.turnHead.frequency = A.turnLagFrequency * 0.8;
    this.turnHead.damping = A.turnLagDamping * 0.85;
    const lagTarget = clamp(-s.yawRate * A.turnLag, -A.turnLagMax, A.turnLagMax);
    const turnLag = this.turnBody.update(lagTarget, dt);
    const turnLagHead = this.turnHead.update(lagTarget * 1.3, dt);
    const bank = this.bank.update(s.grounded ? bankTarget : bankTarget * 0.4, dt);

    // ---- Idle ----
    const still = speed < 0.15 && s.grounded;
    this.idleTime = still ? this.idleTime + dt : 0;
    const idleW = smoothstep(0.1, 0.8, this.idleTime);

    // ---- Dizzy (easter egg): wobbly head, swaying body, a little stagger back and recovery ----
    let dizzyW = 0;
    if (this.dizzyT >= 0) {
      this.dizzyT += dt;
      const D = A.dizzyDuration;
      dizzyW = smoothstep(0, 0.25, this.dizzyT) * (1 - smoothstep(D - 0.6, D, this.dizzyT));
      if (this.dizzyT > D) this.dizzyT = -1;
    }
    const dT = Math.max(0, this.dizzyT);
    const dizzySway = dizzyW * (1 - this.amp * 0.6);
    /** Per-leg stagger offset (back, then forward again near the end) and step lift. */
    const dizzyStep = (leg: number) => {
      if (dizzyW <= 0) return { back: 0, lift: 0 };
      const D = A.dizzyDuration;
      const a0 = 0.15 + 0.28 * leg;
      const b0 = D - 1.0 + 0.28 * leg;
      const out = smoothstep(a0, a0 + 0.3, dT);
      const back = smoothstep(b0, b0 + 0.3, dT);
      const bump = (x: number, s: number) => Math.max(0, Math.sin(Math.PI * Math.min(1, Math.max(0, (x - s) / 0.3))));
      const still = 1 - this.amp;
      return { back: A.dizzyStepBack * (out - back) * still, lift: 0.035 * (bump(dT, a0) + bump(dT, b0)) * still };
    };

    // ---- Idle personality: wave, look around, tap a foot; sit down and doze when left alone ----
    if (!still) {
      // Woken up (or never idle): a startled wide-eyed hop if he was sitting.
      if (this.sitW > 0.3) {
        this.onAct?.("wake");
        this.eyeScale.impulse(4);
        this.stretch.impulse(1.4);
        this.antPitch.impulse(-4);
      }
      this.idleAct = null;
      this.waved = false;
      this.nextIdleAct = A.idleFirstAct;
    }
    const sitting = still && this.idleTime > A.idleSitAfter;
    // Sit down slowly, stand up quickly.
    this.sitW = damp(this.sitW, sitting ? 1 : 0, sitting ? 2.2 : 9, dt);
    const sitW = smoothstep(0, 1, this.sitW);
    const dozeW = smoothstep(A.idleSitAfter + A.idleDozeAfter, A.idleSitAfter + A.idleDozeAfter + 2.5, this.idleTime) * (still ? 1 : 0);
    if (dozeW > 0.5 && !this.dozing) this.onAct?.("doze");
    this.dozing = dozeW > 0.5;
    if (still && !sitting && !this.idleAct && this.idleTime > this.nextIdleAct) {
      const r = this.rand();
      this.idleAct = !this.waved ? "wave" : r < 0.4 ? "look" : r < 0.75 ? "tap" : "wave";
      this.waved = true;
      this.idleActT = 0;
      this.idleActDur = this.idleAct === "wave" ? 1.8 : this.idleAct === "look" ? 2.6 : 1.6;
      this.lookAroundSide = this.rand() < 0.5 ? -1 : 1;
      if (this.idleAct === "wave") this.onAct?.("wave");
    }
    let waveW = 0;
    let lookW = 0;
    let tapW = 0;
    if (this.idleAct) {
      this.idleActT += dt;
      const w = smoothstep(0, 0.35, this.idleActT) * (1 - smoothstep(this.idleActDur - 0.4, this.idleActDur, this.idleActT));
      if (this.idleAct === "wave") waveW = w;
      else if (this.idleAct === "look") lookW = w;
      else tapW = w;
      if (this.idleActT >= this.idleActDur || sitting) {
        this.idleAct = null;
        const [a, b] = A.idleActEvery;
        this.nextIdleAct = this.idleTime + a + this.rand() * (b - a);
      }
    }
    const t = s.time;
    const breathe = Math.sin((t * TAU) / 3.4);

    // ---- Locomotion pose: parametric styles and/or the human model, blended ----
    const p = this.phase * TAU;
    // Footfall events (heel strike = a leg's phase wrapping to 0).
    for (let i = 0; i < 2; i++) {
      const lp = (this.phase + (i === 0 ? 0 : 0.5)) % 1;
      if (s.grounded && this.amp > 0.3 && lp < this.prevLegPhase[i]!) {
        const w = this.amp * (1 - run * 0.4);
        this.hipDrop.impulse(-0.22 * g.footfall * w);
        this.stretch.impulse(-0.9 * g.stepSquash * w);
        this.antPitch.impulse(-1.6 * g.footfall * w);
        this.antCoil.impulse(-2.2 * g.footfall * w);
        this.headPitch.impulse(g.headNod * 12 * w);
        this.onStep?.(i, w);
      }
      this.prevLegPhase[i] = lp;
    }
    // Evaluate only the models with weight, then blend them (normalised running blend).
    let pose: LocoPose | null = null;
    let acc = 0;
    const mix = (src: LocoPose, w: number) => {
      if (w <= 0.001) return;
      acc += w;
      pose = pose === null ? src : blendPose(pose, src, w / acc, this.pose);
    };
    if (wParam > 0.001) {
      this.paramPose(g, p, run, duty, sweep, lift, crouchNow, dt);
      mix(this.poseA, wParam);
    }
    if (wHuman > 0.001) mix(humanPose(this.phase, run, this.amp, stride, this.poseB), wHuman);
    if (pose === null) pose = this.paramPose(g, p, run, duty, sweep, lift, crouchNow, dt);

    // ---- Jump brace and landing crouch ----
    const braceAmt = clamp01(this.brace.update(s.squat !== undefined && s.squat > 0 ? 1 : 0, dt));
    let landAmt = 0;
    if (this.landT >= 0) {
      this.landT += dt;
      // Fast compression, hold in the squat, then a slower recovery (still fully steerable).
      landAmt = smoothstep(0, 0.06, this.landT) * (1 - smoothstep(0.18, A.landCrouchTime, this.landT));
      if (this.landT > A.landCrouchTime) this.landT = -1;
    }
    const crouchDrop = -Math.min(A.maxLandingDrop, braceAmt * A.jumpSquatDepth + landAmt * this.landDepth);
    const stumbleP = this.stumblePitch.update(0, dt);
    const stumbleR = this.stumbleRoll.update(0, dt);
    const fling = this.armFling.update(0, dt);
    const crouchLean = braceAmt * A.jumpSquatLean + landAmt * (this.landDepth / A.landCrouchMax) * 0.3 + stumbleP;

    // ---- Pelvis ----
    const hipDrop = clamp(this.hipDrop.update(0, dt), -A.maxLandingDrop, 0.08) + crouchDrop;
    const grindLean = s.grindLean ?? 0;
    const grindVib = grindW * Math.sin(t * 58) * 0.008;
    const pelvisYStand = RIG.pelvisHeight + pose.pelvisY + hipDrop - idleW * 0.006 * (1 + breathe) + airW * 0.02 - grindW * 0.065 + grindVib;
    const pelvisY = lerp(pelvisYStand, A.sitPelvisHeight + dozeW * breathe * 0.003, sitW);
    const bob = pose.bob;
    r.pelvis.position.y = pelvisY;
    r.pelvis.position.z = -(dizzyStep(0).back + dizzyStep(1).back) * 0.5;
    r.pelvis.position.x = idleW * noise1(t * 0.35, 1) * 0.012 + pose.pelvisX + grindW * grindLean * 0.04;
    // Boardslide/surf stance twist while grinding.
    const grindTwist = grindW * 0.68;
    r.pelvis.rotation.set(
      pose.pelvisPitch + grindW * 0.08,
      pose.pelvisYaw + grindTwist,
      pose.pelvisRoll + idleW * noise1(t * 0.3, 2) * 0.025 - grindW * grindLean * 0.28,
    );
    r.root.rotation.z = bank + pose.rootRoll - grindW * grindLean * 0.16;

    // ---- Flip & Spin Tricks (full 360° body rotation around center of mass) ----
    const trick = s.trickKind ?? null;
    const trickP = clamp01(s.trickProgress ?? 0);
    // Smooth ease-in-out for crisp, readable flips and spins.
    const trickAngle = trick ? (trickP * trickP * (3 - 2 * trickP)) * TAU : 0;
    const trickActive = trick ? Math.sin(Math.PI * trickP) : 0;
    const djSpin = clamp01(s.doubleJumpSpin ?? 0);
    const djAngle = djSpin > 0 && !trick ? (djSpin * djSpin * (3 - 2 * djSpin)) * TAU : 0;
    if (trick === "frontflip") {
      r.pelvis.rotation.x += trickAngle;
    } else if (trick === "backflip") {
      r.pelvis.rotation.x -= trickAngle;
    } else if (trick === "spin360") {
      r.pelvis.rotation.y += trickAngle;
    } else if (trick === "kickflip") {
      r.pelvis.rotation.z += trickAngle;
      r.pelvis.rotation.x += trickAngle * 0.25;
    } else if (djAngle > 0) {
      // Quick little 360° flourish on standard double jumps!
      r.pelvis.rotation.y += djAngle;
      r.pelvis.rotation.x += Math.sin(Math.PI * djSpin) * 0.22;
    }

    // ---- Half-second (0.5 s) mechanical Robot <-> Skateboard, Car & Boat morphs with visual pop flourish ----
    const morphStep = dt / Math.max(0.05, CAR.morphDuration);
    const boardTarget = s.boardMode ? 1 : 0;
    const boatTarget = s.boatMode && !s.boardMode ? 1 : 0;
    const carTarget = s.carMode && !s.boardMode && !s.boatMode ? 1 : 0;
    this.boardMorphVal = clamp01(
      this.boardMorphVal + clamp(boardTarget - this.boardMorphVal, -morphStep, morphStep),
    );
    this.carMorphVal = clamp01(
      this.carMorphVal + clamp(carTarget - this.carMorphVal, -morphStep, morphStep),
    );
    this.boatMorphVal = clamp01(
      this.boatMorphVal + clamp(boatTarget - this.boatMorphVal, -morphStep, morphStep),
    );
    const bm = smoothstep(0, 1, this.boardMorphVal);
    const cm = smoothstep(0, 1, this.carMorphVal);
    const wm = smoothstep(0, 1, this.boatMorphVal);
    const vehicleMorph = Math.max(bm, cm, wm);
    // Elastic mid-morph scale flourish so every transform visibly pops!
    const morphFlourish = Math.sin(Math.PI * vehicleMorph) * 0.18;
    const robotFold = smoothstep(0.05, 0.8, vehicleMorph);
    const robotScale = Math.max(0.001, (1 - robotFold) * (1 + morphFlourish * 0.6));
    r.pelvis.scaling.set(robotScale, robotScale * (1 - robotFold * 0.35), robotScale);
    r.pelvis.position.y = lerp(r.pelvis.position.y, cm > bm || wm > bm ? 0.22 : 0.12, robotFold);
    r.pelvis.rotation.y += robotFold * Math.PI;
    const showRobot = vehicleMorph < 0.88;
    if (showRobot !== this.robotVisible) {
      this.robotVisible = showRobot;
      for (const m of r.meshes) m.isVisible = showRobot;
    }
    if (this.skateboard) {
      const showBoard = bm > 0.04;
      this.skateboard.setVisible(showBoard);
      if (showBoard) {
        const unfold = smoothstep(0.1, 0.9, bm);
        const bs = Math.max(0.01, unfold * (1 + Math.sin(Math.PI * bm) * 0.16));
        const bRoot = this.skateboard.root;
        bRoot.scaling.set(bs, bs, bs);
        bRoot.position.y = 0.088 + grindVib + (1 - unfold) * 0.18;
        let bx = (1 - unfold) * 0.45;
        let by = grindW * 0.58 + (1 - unfold) * Math.PI;
        let bz = -grindW * grindLean * 0.32;
        if (trick === "frontflip") bx += trickAngle;
        else if (trick === "backflip") bx -= trickAngle;
        else if (trick === "spin360") by += trickAngle;
        else if (trick === "kickflip") {
          bz += trickAngle;
          bx += Math.sin(Math.PI * trickP) * 0.25;
        } else if (djAngle > 0) {
          by += djAngle;
        }
        bRoot.rotation.set(bx, by, bz);
      }
    }
    if (this.car) {
      const showCar = cm > 0.04;
      this.car.setVisible(showCar);
      if (showCar) {
        const unfold = smoothstep(0.1, 0.9, cm);
        const cs = Math.max(0.01, unfold * (1 + Math.sin(Math.PI * cm) * 0.14));
        const cRoot = this.car.root;
        cRoot.scaling.set(cs, cs * (0.75 + 0.25 * unfold), cs);
        const roadVib = s.grounded ? Math.sin(t * 48) * 0.005 * clamp01(speed / CAR.topSpeed) : 0;
        cRoot.position.y = roadVib + (1 - unfold) * 0.16;
        const suspPitch = clamp(-s.forwardAccel * 0.008, -0.1, 0.1);
        const suspRoll = clamp(s.yawRate * 0.045, -0.18, 0.18);
        cRoot.rotation.set(suspPitch, djAngle + (1 - unfold) * Math.PI * 0.5, suspRoll);
      }
    }
    if (this.boat) {
      const showBoat = wm > 0.04;
      this.boat.setVisible(showBoat);
      if (showBoat) {
        const unfold = smoothstep(0.1, 0.9, wm);
        const bs = Math.max(0.01, unfold * (1 + Math.sin(Math.PI * wm) * 0.14));
        const bRoot = this.boat.root;
        bRoot.scaling.set(bs, bs, bs);
        const waveBob = s.inWater ? Math.sin(t * 3.8) * 0.025 + Math.cos(t * 2.5) * 0.015 : 0;
        bRoot.position.y = 0.02 + waveBob + (1 - unfold) * 0.18;
        // Speedboat nose-up planing pitch at speed + carving roll into turns!
        const planePitch = -clamp(speed * 0.018, 0, 0.16) + (s.inWater ? Math.sin(t * 3.2) * 0.03 : 0);
        const carveRoll = clamp(s.yawRate * 0.06, -0.24, 0.24) + (s.inWater ? Math.cos(t * 2.4) * 0.025 : 0);
        bRoot.rotation.set(planePitch, djAngle + (1 - unfold) * Math.PI * 0.5, carveRoll);
      }
    }

    // ---- Spine ----
    const st = this.stretch.update(0, dt);
    r.spine.rotation.set(lean - accel * 0.2 + pose.spinePitch + crouchLean + dizzySway * 0.1 * Math.cos(dT * 3.1) + sitW * -0.06 + dozeW * (0.26 + breathe * 0.02), pose.spineYaw + turnLag * 0.8, pose.spineRoll + bank * 0.25 + stumbleR + dizzySway * 0.14 * Math.sin(dT * 3.1));
    r.pelvis.rotation.z += stumbleR * 0.4;
    // Squash & stretch: in the air the body stretches with vertical speed (rising and falling)
    // and rounds out at the apex; volume is preserved (xz = 1/sqrt(y)).
    const airStretch = airW * clamp(Math.abs(s.vy) * A.airStretchPerSpeed, 0, A.airStretchMax) - airW * (1 - clamp(Math.abs(s.vy) / 3, 0, 1)) * 0.04;
    const sy = 1 + clamp(st * 0.06, -0.14, 0.14) + idleW * breathe * 0.012 + airStretch;
    const sxz = 1 - clamp(st * 0.035, -0.08, 0.08);
    r.spine.scaling.set(sxz / Math.sqrt(Math.max(0.5, 1 + airStretch)), sy, sxz / Math.sqrt(Math.max(0.5, 1 + airStretch)));

    // ---- Legs: 3D IK in pelvis space; in the air, blend to a tucked jump pose ----
    for (let i = 0; i < 2; i++) {
      const f = pose.feet[i]!;
      const air = LEGS_AIR[i]!;
      const tgt = this.footTmp;
      tgt.x = f.x;
      tgt.z = lerp(f.z, air[0], airW);
      tgt.y = lerp(f.y, RIG.ankleHeight + air[1] + (s.vy < 0 ? -0.05 : 0), airW);
      tgt.pitch = lerp(f.pitch, -0.2, airW);
      tgt.yaw = lerp(f.yaw, 0, airW);
      // Dizzy stagger: a small step back (one foot, then the other), then back again.
      const ds = dizzyStep(i);
      tgt.z -= ds.back;
      tgt.y += ds.lift;
      // Foot tap (right foot): toes lift and tap the floor.
      if (i === 0 && tapW > 0) tgt.pitch -= tapW * 0.32 * Math.max(0, Math.sin(t * 10));
      // Grind stance: feet staggered fore-and-aft on the rail centerline (boardslide).
      if (grindW > 0.001) {
        const front = i === 0 ? 1 : -1;
        tgt.x = lerp(tgt.x, front * 0.03, grindW);
        tgt.z = lerp(tgt.z, front * 0.14, grindW);
        tgt.y = lerp(tgt.y, RIG.ankleHeight + 0.005, grindW);
        tgt.pitch = lerp(tgt.pitch, front * -0.06, grindW);
        tgt.yaw = lerp(tgt.yaw, -0.55, grindW);
      }
      // Trick pose: tuck knees tight during flips, or kick one leg out on a kickflip!
      if (trickActive > 0.001) {
        if (trick === "kickflip" && i === 0) {
          tgt.x = lerp(tgt.x, 0.2, trickActive);
          tgt.y = lerp(tgt.y, RIG.ankleHeight + 0.16, trickActive);
          tgt.z = lerp(tgt.z, 0.18, trickActive);
        } else {
          tgt.y = lerp(tgt.y, RIG.ankleHeight + 0.21, trickActive);
          tgt.z = lerp(tgt.z, (i === 0 ? 0.09 : -0.06), trickActive);
          tgt.pitch = lerp(tgt.pitch, -0.35, trickActive);
        }
      }
      // Sitting on the floor: legs out in front, toes up, splayed a little.
      if (sitW > 0) {
        const side = i === 0 ? 1 : -1;
        tgt.x = lerp(tgt.x, side * 0.115, sitW);
        tgt.z = lerp(tgt.z, 0.27 + (i === 0 ? 0.015 : -0.01), sitW);
        tgt.y = lerp(tgt.y, RIG.ankleHeight + 0.01, sitW);
        tgt.pitch = lerp(tgt.pitch, -0.55, sitW);
        tgt.yaw = lerp(tgt.yaw, 0.25, sitW);
      }
      solveLeg3D(r.legs[i] as LegRig, r.pelvis, tgt);
    }

    // ---- Arms ----
    for (let i = 0; i < 2; i++) {
      const arm = r.arms[i]!;
      const a = pose.arms[i]!;
      const sideSign = arm.side;
      const idleSway = idleW * (noise1(t * 0.5, sideSign + 5) * 0.05 + breathe * 0.02);
      // In the air: arms up and out, flailing a little on the way down.
      const flail = s.vy < 0 ? Math.sin(t * 22 + sideSign) * 0.12 : 0;
      // Exaggeration at the apex: arms float up while the body hangs, then drop as it falls.
      const apexFloat = airW * (1 - clamp(Math.abs(s.vy) / 2.5, 0, 1)) * 0.35;
      // Brace: arms swing back ready to throw up; landing: arms dip forward a little.
      // Landing follow-through: arms fling forward and out, overshoot back, settle; the
      // stagger throws the arms out on the side the body tips toward (balance).
      const crouchArms = braceAmt * A.jumpSquatArms - landAmt * 0.25 - fling * 0.9;
      const balance = Math.max(0, -stumbleR * sideSign) * 1.6;
      arm.shoulder.rotation.x = lerp(a.pitch + lean * 0.3 + idleSway + crouchArms, -0.7 + flail, airW);
      arm.shoulder.rotation.z = sideSign * apexFloat + lerp(a.spread + sideSign * (idleW * 0.03 + Math.abs(fling) * 0.35 + balance), sideSign * (1.05 + flail), airW);
      // Arms swing out on the trailing side of a fast turn, then follow through.
      arm.shoulder.rotation.y = lerp(a.cross, 0, airW) + turnLag * 0.9;
      arm.shoulder.rotation.z += Math.max(0, turnLag * sideSign) * 0.6;
      arm.elbow.rotation.x = lerp(a.elbow - 0.15 * (1 - this.amp) * wParam - Math.abs(fling) * 0.5, -0.55, airW);
      arm.hand.rotation.x = -0.15;
      // Grind balance: arms spread wide out like a surfer/skater, shifting with lateral lean.
      if (grindW > 0.001) {
        const balanceWave = Math.sin(t * 9.5 + sideSign * 1.1) * 0.12 - grindLean * sideSign * 0.35;
        arm.shoulder.rotation.x = lerp(arm.shoulder.rotation.x, -0.18 + sideSign * 0.15, grindW);
        arm.shoulder.rotation.z = lerp(arm.shoulder.rotation.z, sideSign * (1.28 + balanceWave), grindW);
        arm.elbow.rotation.x = lerp(arm.elbow.rotation.x, -0.35, grindW);
      }
      // Trick arms: flare out on spins, tuck in on flips.
      if (trickActive > 0.001) {
        const spinSpread = trick === "spin360" || trick === "kickflip" ? 1.55 : 0.45;
        arm.shoulder.rotation.z = lerp(arm.shoulder.rotation.z, sideSign * spinSpread, trickActive);
        arm.shoulder.rotation.x = lerp(arm.shoulder.rotation.x, trick === "frontflip" || trick === "backflip" ? -0.95 : -0.2, trickActive);
        arm.elbow.rotation.x = lerp(arm.elbow.rotation.x, -1.05, trickActive);
      }
      // Dizzy: arms drift out for balance, wobbling.
      if (dizzyW > 0) {
        arm.shoulder.rotation.z += sideSign * dizzySway * (0.55 + 0.25 * Math.sin(dT * 4 + sideSign));
        arm.shoulder.rotation.x += dizzySway * 0.2 * Math.sin(dT * 3.3 + sideSign * 1.3);
      }
      // Sitting: hands rest beside the body on the floor.
      if (sitW > 0) {
        arm.shoulder.rotation.x = lerp(arm.shoulder.rotation.x, 0.15 + dozeW * 0.1, sitW);
        arm.shoulder.rotation.z = lerp(arm.shoulder.rotation.z, sideSign * 0.42, sitW);
        arm.elbow.rotation.x = lerp(arm.elbow.rotation.x, -0.25, sitW);
      }
      // Wave (right arm). Anticipation: the arm first dips in toward the body; follow-through:
      // as it comes down it overshoots past rest and springs back.
      if (i === 0) {
        const ant = waveW > 0 && this.idleActT < 0.3 ? Math.sin((this.idleActT / 0.3) * Math.PI) : 0;
        if (this.prevWaveW > 0.5 && waveW <= 0.5 && this.idleAct === "wave") this.waveRelease.impulse(-5);
        if (this.prevWaveW > 0 && waveW === 0) this.waveRelease.impulse(-3);
        this.prevWaveW = waveW;
        const rel = this.waveRelease.update(0, dt);
        arm.shoulder.rotation.z += sideSign * (-0.22 * ant + rel * 0.25);
      }
      if (i === 0 && waveW > 0) {
        arm.shoulder.rotation.x = lerp(arm.shoulder.rotation.x, -0.25, waveW);
        arm.shoulder.rotation.z = lerp(arm.shoulder.rotation.z, sideSign * (2.45 + 0.3 * Math.sin(t * 11)), waveW);
        arm.shoulder.rotation.y = lerp(arm.shoulder.rotation.y, 0, waveW);
        arm.elbow.rotation.x = lerp(arm.elbow.rotation.x, -0.5 + 0.2 * Math.sin(t * 11 + 0.6), waveW);
      }
    }

    // ---- Head: stabilise, look into turns, look at the camera when idle ----
    let lookYaw = clamp(s.yawRate * 0.09, -0.5, 0.5);
    if (this.idleTime > A.idleLookAtCameraDelay) {
      const toCam = clamp(angleDelta(0, s.cameraYawRelative), -0.85, 0.85);
      lookYaw = toCam;
    } else if (still) {
      lookYaw = noise1(t * 0.22, 9) * 0.4 * idleW;
    }
    // Keep the gaze forward: cancel the net shoulder yaw (pelvis swivel + torso counter-twist).
    // Gait cancellation is applied directly (springs at ~2 Hz would lag a ~3 Hz gait and
    // make the head wobble); the springs only smooth deliberate looks.
    // Look around (idle act), then settle; dozing: head drops forward.
    if (lookW > 0) lookYaw = lerp(lookYaw, this.lookAroundSide * 0.75 * Math.sin(Math.min(1, this.idleActT / 2.2) * Math.PI * 1.5), lookW);
    lookYaw = lerp(lookYaw, 0, dozeW);
    const hy = this.headYaw.update(lookYaw, dt) - (r.pelvis.rotation.y + r.spine.rotation.y) * 0.95;
    const hp = this.headPitch.update(dozeW * (0.5 + breathe * 0.05) - sitW * 0.1 - crouchLean * 0.6 - lean * 0.55 + idleW * (noise1(t * 0.27, 4) * 0.06 - 0.02) - airW * 0.08, dt);
    // Keep the head level: cancel part of the trunk's roll (pelvis list + trunk tilt).
    const hr = this.headRoll.update(-bank * 0.6 + idleW * noise1(t * 0.19, 3) * 0.06, dt) - (r.pelvis.rotation.z + r.spine.rotation.z) * pose.headLevel;
    const dzPitch = dizzySway * 0.16 * Math.cos(dT * 5.2);
    const dzRoll = dizzySway * 0.22 * Math.sin(dT * 5.2);
    const dzYaw = dizzySway * 0.18 * Math.sin(dT * 2.6);
    r.neck.rotation.set(hp * 0.5 + dzPitch * 0.5, hy * 0.4 + dzYaw * 0.5 + (turnLagHead - turnLag) * 0.5, hr * 0.4 + dzRoll * 0.5);
    r.head.rotation.set(hp * 0.5 + dzPitch * 0.5, hy * 0.6 + dzYaw * 0.5 + (turnLagHead - turnLag) * 0.5, hr * 0.6 + dzRoll * 0.5);
    // Head stabilisation: cancel part of the body bob so the head glides (1 = steady).
    r.head.position.y = RIG.headCenter - bob * pose.headStabilize * 0.85;

    // ---- Antenna: bendy stalk on a coil spring, driven by motion ----
    // Base springs follow body motion; tip springs chase the base so the stalk whips.
    const jerk = (s.forwardAccel - this.lastForwardAccel) * 0.002;
    this.lastForwardAccel = s.forwardAccel;
    this.antPitch.impulse(-jerk * 9);
    const headYawVel = dt > 0 ? (r.head.rotation.y - this.lastHeadYaw) / dt : 0;
    this.lastHeadYaw = r.head.rotation.y;
    this.antRoll.impulse(-headYawVel * 0.04);
    if (s.jumped) {
      this.antPitch.impulse(2.2);
      this.antCoil.impulse(-3.5);
    }
    if (s.landed > 0.5) {
      const k = clamp01(s.landed / 10);
      this.antPitch.impulse(-3.5 * k);
      this.antTipPitch.impulse(-5 * k);
      this.antCoil.impulse(-6 * k);
    }
    const ap = clamp(this.antPitch.update(lean * 1.3 - s.vy * 0.03 + bob * 7 + dozeW * 0.85, dt), -1.1, 1.1);
    if (dizzyW > 0) this.antRoll.impulse(Math.sin(dT * 7) * 0.6 * dizzyW);
    const ar = clamp(this.antRoll.update(-turnLag * 1.6 - bank * 1.8 + (r.pelvis.rotation.z + r.spine.rotation.z) * 2.5, dt), -1, 1);
    const tp = clamp(this.antTipPitch.update(ap, dt), -1.4, 1.4);
    const tr = clamp(this.antTipRoll.update(ar, dt), -1.3, 1.3);
    // Coil: squash on landing, stretch on take-off; also leans a little with the base.
    const coil = clamp(this.antCoil.update(1 + clamp(s.vy * 0.01, -0.1, 0.12), dt), 0.45, 1.6);
    r.antennaCoil.scaling.y = coil;
    r.antennaCoil.rotation.set(ap * 0.35, 0, ar * 0.35);
    // Spread the bend over the segments: base carries the sway, upper segments the whip.
    const segs = r.antennaSegments;
    for (let i = 0; i < segs.length; i++) {
      segs[i]!.rotation.set(ap * ANT_W_BASE[i]! + (tp - ap) * ANT_W_TIP[i]! * 2.2, 0, ar * ANT_W_BASE[i]! + (tr - ar) * ANT_W_TIP[i]! * 2.2);
    }

    // ---- Eyes: blinks and expressions ----
    let expr: Expression = "neutral";
    if (this.squeezeTimer > 0) {
      this.squeezeTimer -= dt;
      expr = "squeeze";
    } else if (trickActive > 0.2) expr = "wide";
    else if (grindW > 0.4) expr = "squint";
    else if (!s.grounded && airW > 0.4) expr = "wide";
    else if (run > 0.7 && speed > movement.runSpeed * 0.8) expr = "squint";
    let target = expr === "squeeze" ? 0.18 : expr === "wide" ? 1.16 : expr === "squint" ? 0.72 : 1;
    // Drowsy when sitting, sleepy slits when dozing; happy squint while waving.
    target = Math.min(target, lerp(1, 0.6, sitW), lerp(1, 0.1, dozeW), lerp(1, 0.55, waveW));
    this.blinkTimer -= dt;
    if (this.blinkTimer <= 0 && this.blinkT < 0 && expr !== "squeeze" && dozeW < 0.5) {
      this.blinkT = 0;
      this.blinkTimer = A.blinkInterval * (0.4 + this.rand() * 1.2);
    }
    let blink = 1;
    if (this.blinkT >= 0) {
      this.blinkT += dt;
      const bt = this.blinkT / 0.16;
      blink = bt < 0.5 ? 1 - bt * 2 * 0.92 : 0.08 + (bt - 0.5) * 2 * 0.92;
      if (bt >= 1) this.blinkT = -1;
    }
    const es = this.eyeScale.update(target, dt);
    const shift = this.eyeShift.update(clamp(lookYaw * 0.05, -0.03, 0.03), dt);
    let eyeIdx = 0;
    for (const e of r.eyes) {
      // Dizzy: eyes swim and go mismatched.
      const swim = dizzyW * 0.28 * Math.sin(dT * 6 + eyeIdx * Math.PI);
      eyeIdx++;
      e.scaling.y = Math.max(0.06, es * clamp01(blink) * (1 + swim));
      e.scaling.x = expr === "wide" ? 1.08 : expr === "squint" ? 1.06 : 1;
    }
    r.eyeRoot.position.x = shift + dizzyW * 0.018 * Math.sin(dT * 5.2);
    r.eyeRoot.position.y = 0.005 + dizzyW * 0.012 * Math.cos(dT * 5.2);
  }

  /** Pose for the parametric styles (Natural, Bouncy, Servo) into poseA. */
  private paramPose(g: GaitNumbers, p: number, run: number, duty: number, sweep: number, lift: number, crouch: number, dt: number): LocoPose {
    const o = this.poseA;
    const amp = this.amp;
    const walkBob = Math.cos(2 * (p - duty * Math.PI));
    const runBob = -Math.cos(2 * (p - duty * Math.PI));
    o.bob = lerp(A.walkBob * walkBob, A.runBob * runBob, run) * amp * g.bob;
    o.pelvisY = -crouch + o.bob;
    // Weight shift over the stance foot (leg 0 = +x side is planted for p in 0..pi).
    o.pelvisX = Math.sin(p) * g.lateralShift * amp;
    o.pelvisYaw = Math.sin(p) * g.pelvisYaw * amp;
    o.pelvisRoll = Math.sin(p) * g.pelvisRoll * amp * (1 - run * 0.5);
    o.pelvisPitch = 0;
    o.rootRoll = Math.sin(p) * g.waddle * amp * (1 - run * 0.4);
    o.spinePitch = g.lean * amp;
    o.spineYaw = -o.pelvisYaw * g.torsoTwist;
    // Counter the hip drop, then lean the upper body over the stance foot.
    o.spineRoll = -o.pelvisRoll * 0.8 - Math.sin(p) * g.torsoSway * amp * (1 - run * 0.4);
    o.headStabilize = g.headStabilize;
    o.headLevel = 0;

    for (let i = 0; i < 2; i++) {
      const f = o.feet[i]!;
      const lp = (this.phase + (i === 0 ? 0 : 0.5)) % 1;
      let fz: number;
      let fy: number;
      let stanceRoll = 0;
      if (lp < duty) {
        const u = lp / duty;
        fz = sweep * (0.5 - u);
        fy = 0;
        // Heel strike (toes up) at contact, toe-off (heel up) before lift.
        const heel = u < 0.2 ? 1 - u / 0.2 : 0;
        const toe = u > 0.72 ? (u - 0.72) / 0.28 : 0;
        stanceRoll = (0.32 * heel * heel - 0.5 * toe * toe) * g.heelToe * amp;
        fy += toe * toe * 0.025 * g.heelToe * amp;
      } else {
        const u = easeSwing((lp - duty) / (1 - duty), g.swingEase);
        const e = 0.5 - 0.5 * Math.cos(Math.PI * u);
        fz = sweep * (-0.5 + e);
        fy = lift * Math.sin(Math.PI * Math.pow(u, 0.8));
      }
      f.x = (i === 0 ? 1 : -1) * (RIG.hipWidth + 0.01);
      f.y = RIG.ankleHeight + fy;
      f.z = fz + 0.012;
      f.pitch = lp >= duty ? -0.35 * Math.sin(Math.PI * ((lp - duty) / (1 - duty))) * amp : -stanceRoll;
      f.yaw = 0;
    }

    const swing = lerp(A.walkArmSwing, A.runArmSwing, run) * amp * g.armSwing;
    for (let i = 0; i < 2; i++) {
      const a = o.arms[i]!;
      const sideSign = i === 0 ? 1 : -1;
      const ph = sideSign === 1 ? p + Math.PI : p; // opposite to same-side leg
      const fwdRaw = -Math.cos(ph) * swing;
      // Follow-through: arms trail the body slightly (spring), or stay rigid for servo.
      const follow = this.armFollow[i]!;
      follow.frequency = Math.max(g.armLag, 0.5);
      const fwdSpring = follow.update(fwdRaw, dt);
      const fwd = lerp(fwdRaw, fwdSpring, clamp01(g.armLag / 2));
      a.pitch = -fwd;
      a.spread = sideSign * (0.11 + run * 0.06);
      a.cross = -fwd * g.armCross * sideSign;
      a.elbow = -(g.elbowBend * amp + lerp(0.28, 1.25, run) * Math.max(amp, 0.25) + Math.max(0, fwd) * 0.4);
    }
    return o;
  }
}
