import { animation as A, movement } from "../config/tuning.ts";
import { Spring, TAU, clamp, clamp01, damp, lerp, noise1, smoothstep, angleDelta, rng } from "../core/math.ts";
import { RIG, type RobotRig, type LegRig } from "./robotModel.ts";
import { gaits, defaultGait, type GaitStyle } from "../config/gaits.ts";

type GaitNumbers = Omit<GaitStyle, "id" | "name" | "blurb">;
const numeric = (g: GaitStyle): GaitNumbers => {
  const { id: _i, name: _n, blurb: _b, ...rest } = g;
  return rest;
};
/** Ease for the swing phase: k = 1 is a plain smoothstep curve; k > 1 holds at the ends. */
const easeSwing = (u: number, k: number) => (u < 0.5 ? 0.5 * Math.pow(2 * u, k) : 1 - 0.5 * Math.pow(2 - 2 * u, k));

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
}

type Expression = "neutral" | "squint" | "wide" | "squeeze";

export class RobotAnimator {
  private phase = 0;
  private amp = 0;
  private air = new Spring(0, 3.2, 0.9);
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
  /** Active gait style (blended towards when switched). */
  private gaitIndex = defaultGait;
  private gait: GaitNumbers = numeric(gaits[defaultGait]!);
  private readonly prevLegPhase = [0, 0.5];
  private readonly armFollow = [new Spring(0, 2.2, 0.55), new Spring(0, 2.2, 0.55)];

  get gaitStyle(): number {
    return this.gaitIndex;
  }
  set gaitStyle(i: number) {
    this.gaitIndex = ((i % gaits.length) + gaits.length) % gaits.length;
  }

  private readonly rig: RobotRig;
  constructor(rig: RobotRig) {
    this.rig = rig;
  }

  update(s: AnimInput): void {
    const dt = Math.min(s.dt, 1 / 20);
    const r = this.rig;
    const speed = s.speed;
    const run = s.grounded ? s.runBlend : lerp(s.runBlend, 0, 0.3);

    // ---- Gait style: blend every parameter toward the selected style (~0.4 s) ----
    const gaitTarget = numeric(gaits[this.gaitIndex]!);
    const kBlend = 1 - Math.exp(-dt * 8);
    const G = this.gait as unknown as Record<string, number>;
    for (const key of Object.keys(gaitTarget) as Array<keyof GaitNumbers>) G[key] = lerp(G[key]!, gaitTarget[key], kBlend);
    const g = this.gait;

    // ---- Gait phase ----
    const stride = lerp(A.walkStride, A.runStride, run) * g.stride;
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
    const airW = this.air.update(s.grounded ? 0 : 1, dt);
    if (s.jumped) {
      this.stretch.impulse(1.6);
      this.headPitch.impulse(-1.2);
      this.antPitch.impulse(5);
      this.eyeScale.impulse(3);
    }
    if (s.landed > 0.5) {
      const k = clamp01(s.landed / 14);
      this.hipDrop.impulse(-s.landed * A.landingDropPerSpeed * 12);
      this.stretch.impulse(-1.4 - 2.5 * k);
      this.headPitch.impulse(1.5 + 4 * k);
      this.antPitch.impulse(-6 - 10 * k);
      if (k > 0.45) this.squeezeTimer = 0.28;
    }

    // ---- Lean, bank ----
    const accel = clamp(s.forwardAccel * A.accelLean, -A.maxAccelLean, A.maxAccelLean);
    const lean = this.lean.update(run * A.runLean + accel * (s.grounded ? 1 : 0.3) + airW * 0.06, dt);
    const bankTarget = clamp(-s.yawRate * speed * A.turnBank, -A.maxTurnBank, A.maxTurnBank);
    const bank = this.bank.update(s.grounded ? bankTarget : bankTarget * 0.4, dt);

    // ---- Idle ----
    const still = speed < 0.15 && s.grounded;
    this.idleTime = still ? this.idleTime + dt : 0;
    const idleW = smoothstep(0.1, 0.8, this.idleTime);
    const t = s.time;
    const breathe = Math.sin((t * TAU) / 3.4);

    // ---- Pelvis ----
    const p = this.phase * TAU;
    const walkBob = Math.cos(2 * (p - duty * Math.PI));
    const runBob = -Math.cos(2 * (p - duty * Math.PI));
    const bob = lerp(A.walkBob * walkBob, A.runBob * runBob, run) * this.amp * g.bob;
    const crouch = crouchNow;
    const hipDrop = clamp(this.hipDrop.update(0, dt), -A.maxLandingDrop, 0.08);
    const pelvisY = RIG.pelvisHeight - crouch + bob + hipDrop - idleW * 0.006 * (1 + breathe) + airW * 0.02;
    r.pelvis.position.y = pelvisY;
    // Weight shift over the stance foot (leg 0 = +x side is planted for p in 0..π).
    r.pelvis.position.x = idleW * noise1(t * 0.35, 1) * 0.012 + Math.sin(p) * g.lateralShift * this.amp;
    r.pelvis.rotation.y = Math.sin(p) * g.pelvisYaw * this.amp;
    r.pelvis.rotation.z = Math.sin(p) * g.pelvisRoll * this.amp * (1 - run * 0.5) + idleW * noise1(t * 0.3, 2) * 0.025;
    r.root.rotation.z = bank + Math.sin(p) * g.waddle * this.amp * (1 - run * 0.4);

    // ---- Spine ----
    const st = this.stretch.update(0, dt);
    r.spine.rotation.x = lean - accel * 0.2 + g.lean * this.amp;
    r.spine.rotation.y = -r.pelvis.rotation.y * g.torsoTwist;
    // Counter the hip drop, then lean the upper body over the stance foot (human side sway).
    r.spine.rotation.z = -r.pelvis.rotation.z * 0.8 + bank * 0.25 - Math.sin(p) * g.torsoSway * this.amp * (1 - run * 0.4);
    const sy = 1 + clamp(st * 0.06, -0.14, 0.14) + idleW * breathe * 0.012;
    const sxz = 1 - clamp(st * 0.035, -0.08, 0.08);
    r.spine.scaling.set(sxz, sy, sxz);

    // ---- Legs (2-bone IK, root-local sagittal plane) ----
    const legsAir: Array<[number, number]> = [
      [0.07, 0.17],
      [-0.09, 0.08],
    ];
    for (let i = 0; i < 2; i++) {
      const leg = r.legs[i] as LegRig;
      const lp = (this.phase + (i === 0 ? 0 : 0.5)) % 1;
      let fz: number;
      let fy: number;
      // Footfall: phase wrapped to 0 = heel strike for this leg.
      if (s.grounded && this.amp > 0.3 && lp < this.prevLegPhase[i]!) {
        const w = this.amp * (1 - run * 0.4);
        this.hipDrop.impulse(-0.22 * g.footfall * w);
        this.stretch.impulse(-0.9 * g.stepSquash * w);
        this.antPitch.impulse(-1.6 * g.footfall * w);
        this.antCoil.impulse(-2.2 * g.footfall * w);
        this.headPitch.impulse(g.headNod * 12 * w);
      }
      this.prevLegPhase[i] = lp;
      let stanceRoll = 0;
      if (lp < duty) {
        const u = lp / duty;
        fz = sweep * (0.5 - u);
        fy = 0;
        // Heel strike (toes up) at contact, toe-off (heel up) before lift.
        const heel = u < 0.2 ? 1 - u / 0.2 : 0;
        const toe = u > 0.72 ? (u - 0.72) / 0.28 : 0;
        stanceRoll = (0.32 * heel * heel - 0.5 * toe * toe) * g.heelToe * this.amp;
        fy += toe * toe * 0.025 * g.heelToe * this.amp;
      } else {
        const u = easeSwing((lp - duty) / (1 - duty), g.swingEase);
        const e = 0.5 - 0.5 * Math.cos(Math.PI * u);
        fz = sweep * (-0.5 + e);
        fy = lift * Math.sin(Math.PI * Math.pow(u, 0.8));
      }
      // In the air, blend to a tucked jump pose (one leg forward, one back).
      const air = legsAir[i] as [number, number];
      fz = lerp(fz, air[0], airW);
      fy = lerp(fy, air[1] + (s.vy < 0 ? -0.05 : 0), airW);
      const footPitch = lp >= duty ? -0.35 * Math.sin(Math.PI * ((lp - duty) / (1 - duty))) * this.amp : -stanceRoll;
      this.solveLeg(leg, fz + 0.012, fy, pelvisY, lerp(footPitch, -0.2, airW));
    }

    // ---- Arms ----
    const swing = lerp(A.walkArmSwing, A.runArmSwing, run) * this.amp * g.armSwing;
    for (const arm of r.arms) {
      const sideSign = arm.side;
      const ph = arm.side === 1 ? p + Math.PI : p; // opposite to same-side leg
      const fwdRaw = -Math.cos(ph) * swing;
      // Follow-through: arms trail the body slightly (spring), or stay rigid for servo.
      const follow = this.armFollow[sideSign === 1 ? 0 : 1]!;
      follow.frequency = Math.max(g.armLag, 0.5);
      const fwdSpring = follow.update(fwdRaw, dt);
      const fwd = lerp(fwdRaw, fwdSpring, clamp01(g.armLag / 2));
      const idleSway = idleW * (noise1(t * 0.5, sideSign + 5) * 0.05 + breathe * 0.02);
      const groundPitch = -fwd + lean * 0.3 + idleSway;
      const groundSpread = sideSign * (0.11 + run * 0.06 + idleW * 0.03);
      const groundElbow = -(g.elbowBend * this.amp + lerp(0.28, 1.25, run) * Math.max(this.amp, 0.25) + Math.max(0, fwd) * 0.4 + 0.15 * (1 - this.amp));
      // In the air: arms up and out, flailing a little on the way down.
      const flail = s.vy < 0 ? Math.sin(t * 22 + sideSign) * 0.12 : 0;
      const airPitch = -0.7 + flail;
      const airSpread = sideSign * (1.05 + flail);
      arm.shoulder.rotation.x = lerp(groundPitch, airPitch, airW);
      arm.shoulder.rotation.z = lerp(groundSpread, airSpread, airW);
      // Arms swing a little across the body as the shoulders twist.
      arm.shoulder.rotation.y = lerp(-fwd * g.armCross * sideSign, 0, airW);
      arm.elbow.rotation.x = lerp(groundElbow, -0.55, airW);
      arm.hand.rotation.x = -0.15;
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
    const hy = this.headYaw.update(lookYaw - (r.pelvis.rotation.y + r.spine.rotation.y) * 0.95, dt);
    const hp = this.headPitch.update(-lean * 0.55 + idleW * (noise1(t * 0.27, 4) * 0.06 - 0.02) - airW * 0.08, dt);
    const hr = this.headRoll.update(-bank * 0.6 + idleW * noise1(t * 0.19, 3) * 0.06, dt);
    r.neck.rotation.set(hp * 0.5, hy * 0.4, hr * 0.4);
    r.head.rotation.set(hp * 0.5, hy * 0.6, hr * 0.6);
    // Head stabilisation: cancel part of the body bob so the head glides (1 = steady).
    r.head.position.y = RIG.headCenter - bob * this.gait.headStabilize * 0.85;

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
    const ap = clamp(this.antPitch.update(lean * 1.3 - s.vy * 0.03 + bob * 7, dt), -1.1, 1.1);
    const ar = clamp(this.antRoll.update(-bank * 1.8 + (r.pelvis.rotation.z + r.spine.rotation.z) * 2.5, dt), -1, 1);
    const tp = clamp(this.antTipPitch.update(ap, dt), -1.4, 1.4);
    const tr = clamp(this.antTipRoll.update(ar, dt), -1.3, 1.3);
    // Coil: squash on landing, stretch on take-off; also leans a little with the base.
    const coil = clamp(this.antCoil.update(1 + clamp(s.vy * 0.01, -0.1, 0.12), dt), 0.45, 1.6);
    r.antennaCoil.scaling.y = coil;
    r.antennaCoil.rotation.set(ap * 0.35, 0, ar * 0.35);
    // Spread the bend over the segments: base carries the sway, upper segments the whip.
    const segs = r.antennaSegments;
    const wBase = [0.25, 0.2, 0.15];
    const wTip = [0.0, 0.2, 0.35];
    for (let i = 0; i < segs.length; i++) {
      segs[i]!.rotation.set(ap * wBase[i]! + (tp - ap) * wTip[i]! * 2.2, 0, ar * wBase[i]! + (tr - ar) * wTip[i]! * 2.2);
    }

    // ---- Eyes: blinks and expressions ----
    let expr: Expression = "neutral";
    if (this.squeezeTimer > 0) {
      this.squeezeTimer -= dt;
      expr = "squeeze";
    } else if (!s.grounded && airW > 0.4) expr = "wide";
    else if (run > 0.7 && speed > movement.runSpeed * 0.8) expr = "squint";
    const target = expr === "squeeze" ? 0.18 : expr === "wide" ? 1.16 : expr === "squint" ? 0.72 : 1;
    this.blinkTimer -= dt;
    if (this.blinkTimer <= 0 && this.blinkT < 0 && expr !== "squeeze") {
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
    for (const e of r.eyes) {
      e.scaling.y = Math.max(0.06, es * clamp01(blink));
      e.scaling.x = expr === "wide" ? 1.08 : expr === "squint" ? 1.06 : 1;
    }
    r.eyeRoot.position.x = shift;
  }

  /** Analytic two-bone IK in the leg's sagittal plane; keeps the foot level. */
  private solveLeg(leg: LegRig, fz: number, fy: number, pelvisY: number, footPitch: number): void {
    const L1 = RIG.thigh;
    const L2 = RIG.shin;
    const hipY = pelvisY - 0.02;
    const dz = fz;
    const dy = fy + RIG.ankleHeight - hipY; // negative: foot below hip
    const D = clamp(Math.hypot(dz, dy), 0.05, L1 + L2 - 1e-4);
    const cosKnee = clamp((L1 * L1 + L2 * L2 - D * D) / (2 * L1 * L2), -1, 1);
    const kneeFlex = Math.PI - Math.acos(cosKnee);
    const alpha = Math.atan2(dz, -dy);
    const cosB = clamp((L1 * L1 + D * D - L2 * L2) / (2 * L1 * D), -1, 1);
    const beta = Math.acos(cosB);
    const thigh = alpha + beta; // forward swing (knee in front)
    leg.hip.rotation.x = -thigh;
    leg.knee.rotation.x = kneeFlex;
    leg.ankle.rotation.x = footPitch - (leg.hip.rotation.x + leg.knee.rotation.x);
    leg.hip.rotation.z = leg.side * 0.03;
  }
}
