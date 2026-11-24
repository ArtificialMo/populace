import { animation as A, movement } from "../config/tuning.ts";
import { Spring, TAU, clamp, clamp01, damp, lerp, noise1, smoothstep, angleDelta, rng } from "../core/math.ts";
import { RIG, type RobotRig, type LegRig } from "./robotModel.ts";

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

  private readonly rig: RobotRig;
  constructor(rig: RobotRig) {
    this.rig = rig;
  }

  update(s: AnimInput): void {
    const dt = Math.min(s.dt, 1 / 20);
    const r = this.rig;
    const speed = s.speed;
    const run = s.grounded ? s.runBlend : lerp(s.runBlend, 0, 0.3);

    // ---- Gait phase ----
    const stride = lerp(A.walkStride, A.runStride, run);
    const targetAmp = s.grounded ? smoothstep(0.02, 0.7, speed) : 0;
    this.amp = damp(this.amp, targetAmp, targetAmp > this.amp ? 12 : 7, dt);
    if (s.grounded) this.phase = (this.phase + (speed / stride) * dt) % 1;
    const duty = lerp(A.walkDuty, A.runDuty, run);
    // Stance sweep = distance the planted foot travels under the body (no sliding by construction).
    // Clamp to what the legs can physically reach at the current crouch so tuning can never
    // produce over-extended legs; beyond the clamp the feet slide slightly instead.
    const crouchNow = lerp(0.03, 0.065, run) * this.amp;
    const hNow = RIG.pelvisHeight - crouchNow - 0.02 - RIG.ankleHeight;
    const reach = (RIG.thigh + RIG.shin) * 0.985;
    const maxSweep = 2 * Math.sqrt(Math.max(0, reach * reach - hNow * hNow));
    const sweep = Math.min(duty * stride, maxSweep) * this.amp;
    const lift = lerp(A.walkStepHeight, A.runStepHeight, run) * this.amp;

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
    const bob = lerp(A.walkBob * walkBob, A.runBob * runBob, run) * this.amp;
    const crouch = crouchNow;
    const hipDrop = clamp(this.hipDrop.update(0, dt), -A.maxLandingDrop, 0.08);
    const pelvisY = RIG.pelvisHeight - crouch + bob + hipDrop - idleW * 0.006 * (1 + breathe) + airW * 0.02;
    r.pelvis.position.y = pelvisY;
    r.pelvis.position.x = idleW * noise1(t * 0.35, 1) * 0.012;
    r.pelvis.rotation.y = Math.sin(p) * 0.16 * this.amp;
    r.pelvis.rotation.z = Math.cos(p) * 0.05 * this.amp * (1 - run * 0.5) + idleW * noise1(t * 0.3, 2) * 0.025;
    r.root.rotation.z = bank;

    // ---- Spine ----
    const st = this.stretch.update(0, dt);
    r.spine.rotation.x = lean - accel * 0.2;
    r.spine.rotation.y = -r.pelvis.rotation.y * 1.4;
    r.spine.rotation.z = -r.pelvis.rotation.z * 0.8 + bank * 0.25;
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
      if (lp < duty) {
        const u = lp / duty;
        fz = sweep * (0.5 - u);
        fy = 0;
      } else {
        const u = (lp - duty) / (1 - duty);
        const e = 0.5 - 0.5 * Math.cos(Math.PI * u);
        fz = sweep * (-0.5 + e);
        fy = lift * Math.sin(Math.PI * Math.pow(u, 0.8));
      }
      // In the air, blend to a tucked jump pose (one leg forward, one back).
      const air = legsAir[i] as [number, number];
      fz = lerp(fz, air[0], airW);
      fy = lerp(fy, air[1] + (s.vy < 0 ? -0.05 : 0), airW);
      const footPitch = lp >= duty ? -0.35 * Math.sin(Math.PI * ((lp - duty) / (1 - duty))) * this.amp : 0;
      this.solveLeg(leg, fz + 0.012, fy, pelvisY, lerp(footPitch, -0.2, airW));
    }

    // ---- Arms ----
    const swing = lerp(A.walkArmSwing, A.runArmSwing, run) * this.amp;
    for (const arm of r.arms) {
      const sideSign = arm.side;
      const ph = arm.side === 1 ? p + Math.PI : p; // opposite to same-side leg
      const fwd = -Math.cos(ph) * swing;
      const idleSway = idleW * (noise1(t * 0.5, sideSign + 5) * 0.05 + breathe * 0.02);
      const groundPitch = -fwd + lean * 0.3 + idleSway;
      const groundSpread = sideSign * (0.11 + run * 0.06 + idleW * 0.03);
      const groundElbow = -(lerp(0.28, 1.25, run) * Math.max(this.amp, 0.25) + Math.max(0, fwd) * 0.4 + 0.15 * (1 - this.amp));
      // In the air: arms up and out, flailing a little on the way down.
      const flail = s.vy < 0 ? Math.sin(t * 22 + sideSign) * 0.12 : 0;
      const airPitch = -0.7 + flail;
      const airSpread = sideSign * (1.05 + flail);
      arm.shoulder.rotation.x = lerp(groundPitch, airPitch, airW);
      arm.shoulder.rotation.z = lerp(groundSpread, airSpread, airW);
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
    const hy = this.headYaw.update(lookYaw - r.spine.rotation.y * 0.8, dt);
    const hp = this.headPitch.update(-lean * 0.55 + idleW * (noise1(t * 0.27, 4) * 0.06 - 0.02) - airW * 0.08, dt);
    const hr = this.headRoll.update(-bank * 0.6 + idleW * noise1(t * 0.19, 3) * 0.06, dt);
    r.neck.rotation.set(hp * 0.5, hy * 0.4, hr * 0.4);
    r.head.rotation.set(hp * 0.5, hy * 0.6, hr * 0.6);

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
