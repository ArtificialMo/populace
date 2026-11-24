import { robotGait as R } from "../config/gaits.ts";
import { TAU, lerp, smoothstep } from "../core/math.ts";
import { RIG } from "./rig.ts";
import type { LocoPose } from "./locoPose.ts";
import { pivotOffset, footLowest } from "./humanGait.ts";

/**
 * ROBOT GAIT (walk style 6): natural, but unmistakably a machine. Modelled on how modern
 * humanoid robots walk:
 *  - Balance by moving the hips, not the trunk: a deliberate lateral shift of the pelvis over
 *    each stance foot, level hips (no list), a small pelvic swivel to lengthen the step.
 *  - Bent-knee gait at near-constant height: the body glides with almost no bob.
 *  - Gyro-stabilised chest: no counter-twist, no tilt, a slight forward lean.
 *  - Feet lift, carry flat and parallel to the ground, and set down flat: a clean trapezoid
 *    path with a short heel-toe roll at the ends so it still reads as walking, not marching.
 *  - Arms: controlled counter-swing with fixed elbows and crisp, slightly squared reversals.
 *  - Head: gimbal-steady (the animator adds quick scanning glances for this style).
 * Pure (no Babylon imports). Phase 0 = heel strike of leg 0 (right, +x).
 */

type Pair = { readonly walk: number; readonly run: number };
const by = (p: Pair, run: number) => lerp(p.walk, p.run, run);
const minJerk = (s: number) => s * s * s * (10 - 15 * s + 6 * s * s);
const reach = (RIG.thigh + RIG.shin) * 0.98;
/** Squared sine: holds near the extremes and reverses crisply (servo-like), unit amplitude. */
const servoWave = (x: number, k: number) => Math.tanh(k * Math.sin(x)) / Math.tanh(k);

export function robotDuty(run: number): number {
  return by(R.duty, run);
}

/** Stance sweep the bent legs can reach (flat feet, hip swivel adds a little). */
export function robotMaxSweep(run: number): number {
  const v = RIG.pelvisHeight - by(R.crouch, run) - 0.02 - RIG.ankleHeight;
  const lateral = 0.02;
  const horiz = Math.sqrt(Math.max(0, reach * reach - v * v - lateral * lateral));
  return 2 * (horiz + RIG.hipWidth * Math.sin(by(R.pelvisYaw, run)));
}

export function robotStride(speed: number, run: number, walkSpeed: number): number {
  const full = (robotMaxSweep(run) * R.reachUse) / robotDuty(run);
  return full * lerp(R.slowStride, 1, smoothstep(0, walkSpeed, speed));
}

export function robotPose(phase: number, run: number, amp: number, stride: number, out: LocoPose): LocoPose {
  const duty = robotDuty(run);
  const sweep = duty * stride * amp;
  const mid = duty / 2;
  const w = (p: Pair) => by(p, run) * amp;

  // ---- Pelvis: glide, shift over the stance foot, level hips, slight swivel ----
  out.bob = w(R.bob) * Math.cos(2 * TAU * (phase - mid));
  out.pelvisY = -w(R.crouch) + out.bob;
  // Weight shift is a smooth plateau (held over each foot), not a plain sine.
  out.pelvisX = w(R.lateral) * servoWave(TAU * (phase - mid) + Math.PI / 2, R.shiftSharpness);
  out.pelvisYaw = -w(R.pelvisYaw) * Math.cos(TAU * phase);
  out.pelvisRoll = 0;
  out.pelvisPitch = 0;
  out.rootRoll = 0;

  // ---- Chest: gyro-stabilised (cancel the hip swivel), slight forward lean ----
  out.spineYaw = -out.pelvisYaw * (1 - R.chestFollow);
  out.spineRoll = 0;
  out.spinePitch = w(R.lean);
  out.headLevel = 1;
  out.headStabilize = 1;

  // ---- Feet: flat, parallel, trapezoid path ----
  const lift = by(R.lift, run) * amp;
  const roll = by(R.heelToe, run) * amp;
  for (let i = 0; i < 2; i++) {
    const f = out.feet[i]!;
    const side = i === 0 ? 1 : -1;
    const lp = (phase + (i === 0 ? 0 : 0.5)) % 1;
    let z: number;
    let y: number;
    let pitch: number;
    const heelDown = -0.6 * roll; // contact pitch (toes up)
    const toeUp = roll; // lift-off pitch (heel up)
    if (lp < duty) {
      const u = lp / duty;
      // Short, tidy heel-down at contact and heel-up before lift-off; flat in between.
      pitch = heelDown * (1 - smoothstep(0, 0.1, u)) + toeUp * smoothstep(0.85, 1, u);
      const o = pivotOffset(pitch);
      z = sweep * (0.5 - u) + o.dz;
      y = RIG.ankleHeight + o.dy;
    } else {
      const s = (lp - duty) / (1 - duty);
      const o0 = pivotOffset(toeUp);
      const o1 = pivotOffset(heelDown);
      // Lift (first 30 %), carry level while travelling, set down (last 25 %).
      const up = smoothstep(0, 0.3, s) * (1 - smoothstep(0.75, 1, s));
      const k = minJerk(smoothstep(0.08, 0.95, s));
      z = lerp(-sweep / 2 + o0.dz, sweep / 2 + o1.dz, k);
      // Toe leaves last and the foot levels quickly; it tips toes-up just before contact.
      pitch = toeUp * (1 - smoothstep(0, 0.22, s)) + heelDown * smoothstep(0.8, 1, s);
      y = Math.max(RIG.ankleHeight + lerp(o0.dy, o1.dy, k) + lift * up, -footLowest(pitch));
    }
    f.x = side * by(R.stepWidth, run);
    f.y = y;
    f.z = z;
    f.pitch = pitch;
    f.yaw = R.toeOut * amp;
  }

  // ---- Arms: controlled counter-swing, fixed elbows, crisp reversals ----
  const swing = w(R.armSwing);
  for (let i = 0; i < 2; i++) {
    const a = out.arms[i]!;
    const side = i === 0 ? 1 : -1;
    const forwardAt = (side === 1 ? 0.5 : 0) + R.armLag;
    const fwd = swing * servoWave(TAU * (phase - forwardAt) + Math.PI / 2, R.armSharpness);
    a.pitch = -fwd;
    a.spread = side * by(R.armSpread, run);
    a.cross = 0;
    a.elbow = -lerp(0.3, by(R.elbow, run), amp);
  }
  return out;
}
