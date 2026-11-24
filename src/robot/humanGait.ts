import { humanGait as H } from "../config/gaits.ts";
import { TAU, clamp01, lerp, smoothstep } from "../core/math.ts";
import { RIG, FOOT } from "./rig.ts";
import type { LocoPose } from "./locoPose.ts";

/**
 * HUMAN GAIT: first-principles walking/running for the robot (no Babylon imports).
 *
 * Built from the biomechanics of human gait, scaled to the robot's 0.39 m legs:
 *  - Feet: heel strike (toes up, pivot on the heel) -> foot flat -> heel rise -> push-off
 *    (pivot on the toe) -> swing on a minimum-jerk path with toe clearance -> next heel strike.
 *    Stance feet are fixed in root space and the stride is derived from the legs' reach,
 *    so a planted foot never slides.
 *  - Pelvis: inverted-pendulum bob when walking (high at mid-stance, dip just after heel
 *    strike), spring bob when running (low at mid-stance); lateral shift over the stance
 *    foot; rotation (swing-side hip forward); list (unsupported side drops).
 *  - Trunk: counter-rotates against the pelvis, tilts over the stance foot, leans with speed.
 *  - Arms: pendulum swing opposite to the legs with a small lag, elbows flex more on the
 *    forward swing, hands cross slightly in front.
 *  - Head: kept level and facing forward by the animator (headLevel / headStabilize).
 *
 * Phase in [0, 1): 0 = heel strike of leg 0 (the +x / right leg); leg 1 is half a cycle later.
 */

type Pair = { readonly walk: number; readonly run: number };
const by = (p: Pair, run: number) => lerp(p.walk, p.run, run);
/** Minimum-jerk profile (Flash & Hogan): the smoothest point-to-point path, as human limbs move. */
const minJerk = (s: number) => s * s * s * (10 - 15 * s + 6 * s * s);
const reach = (RIG.thigh + RIG.shin) * 0.98;

/** Ankle offset that keeps a foot contact point fixed while the foot pitches about it. */
export function pivotOffset(pitch: number): { dy: number; dz: number } {
  if (pitch === 0) return { dy: 0, dz: 0 };
  const cy = FOOT.sole;
  const cz = pitch < 0 ? FOOT.heelZ : FOOT.toeZ;
  const c = Math.cos(pitch);
  const s = Math.sin(pitch);
  // Point after pitching about X (Babylon row-vector convention): (y*c - z*s, y*s + z*c).
  return { dy: cy - (cy * c - cz * s), dz: cz - (cy * s + cz * c) };
}

/** Lowest point of the pitched foot relative to the ankle (for ground clearance). */
export function footLowest(pitch: number): number {
  const c = Math.cos(pitch);
  const s = Math.sin(pitch);
  const heel = FOOT.sole * c - FOOT.heelZ * s;
  const toe = FOOT.sole * c - FOOT.toeZ * s;
  return Math.min(heel, toe);
}

/** Piecewise smooth interpolation through keyframes [[t, value], ...] (t ascending). */
function keys(t: number, k: ReadonlyArray<readonly [number, number]>): number {
  if (t <= k[0]![0]) return k[0]![1];
  for (let i = 1; i < k.length; i++) {
    const [t1, v1] = k[i]!;
    if (t <= t1) {
      const [t0, v0] = k[i - 1]!;
      return lerp(v0, v1, smoothstep(t0, t1, t));
    }
  }
  return k[k.length - 1]![1];
}

export function humanDuty(run: number): number {
  return by(H.duty, run);
}

/** Longest stance sweep the legs can reach at heel strike (with heel pivot and hip rotation). */
export function humanMaxSweep(run: number): number {
  const hipY = RIG.pelvisHeight - by(H.crouch, run) - by(H.bob, run) * (1 - run) - 0.02;
  const hs = pivotOffset(by(H.heelStrike, run));
  const v = hipY - (RIG.ankleHeight + hs.dy);
  const lateral = 0.025;
  const horiz = Math.sqrt(Math.max(0, reach * reach - v * v - lateral * lateral));
  const hipForward = RIG.hipWidth * Math.sin(by(H.pelvisYaw, run));
  return 2 * (horiz + hipForward - hs.dz);
}

/**
 * Stride (distance per full cycle) at this speed: as long as the legs can reach at full
 * walk / run, shorter when slow (humans shorten stride and cadence together).
 */
export function humanStride(speed: number, run: number, walkSpeed: number): number {
  const full = (humanMaxSweep(run) * H.reachUse) / humanDuty(run);
  return full * lerp(H.slowStride, 1, smoothstep(0, walkSpeed, speed));
}

/** Compute the human locomotion pose. `amp` (0..1) fades everything in/out when starting/stopping. */
export function humanPose(phase: number, run: number, amp: number, stride: number, out: LocoPose): LocoPose {
  const duty = humanDuty(run);
  const sweep = duty * stride * amp;
  const mid = duty / 2;
  const w = (p: Pair) => by(p, run) * amp;
  const cyc = (shift: number) => Math.cos(TAU * (phase - shift));

  // ---- Pelvis ----
  const bobWalk = H.bob.walk * Math.cos(2 * TAU * (phase - mid));
  const bobRun = -H.bob.run * Math.cos(2 * TAU * (phase - mid));
  out.bob = lerp(bobWalk, bobRun, run) * amp;
  out.pelvisY = -w(H.crouch) + out.bob;
  out.pelvisX = w(H.lateral) * cyc(mid); // over leg 0 (+x) at its mid-stance
  out.pelvisYaw = -w(H.pelvisYaw) * cyc(0); // leg 0's hip swivels forward for its heel strike
  out.pelvisRoll = w(H.pelvisRoll) * Math.sin(TAU * (phase + 0.05)); // +: leg 1 side drops while leg 0 supports
  out.pelvisPitch = 0;
  out.rootRoll = 0;

  // ---- Trunk (world targets, converted to local-to-pelvis) ----
  const thoraxYaw = w(H.thoraxYaw) * cyc(0.02);
  const trunkRoll = -w(H.trunkTilt) * cyc(mid); // top leans toward the stance foot
  out.spineYaw = thoraxYaw - out.pelvisYaw;
  out.spineRoll = trunkRoll - out.pelvisRoll;
  out.spinePitch = w(H.trunkForward) + 0.015 * amp * Math.cos(2 * TAU * (phase - 0.05));

  out.headLevel = H.headLevel;
  out.headStabilize = H.headStabilize;

  // ---- Feet ----
  const heelStrike = by(H.heelStrike, run);
  const toeOff = by(H.toeOff, run);
  const lift = by(H.swingLift, run) * amp;
  const halfWidth = by(H.stepWidth, run);
  for (let i = 0; i < 2; i++) {
    const f = out.feet[i]!;
    const side = i === 0 ? 1 : -1;
    const lp = (phase + (i === 0 ? 0 : 0.5)) % 1;
    let z: number;
    let y: number;
    let pitch: number;
    if (lp < duty) {
      // Stance: planted (linear in phase = linear in distance), rolling heel -> flat -> toe.
      const u = lp / duty;
      pitch = u < 0.5 ? keys(u, [[0, heelStrike], [0.14, 0]]) : toeOff * Math.pow((u - 0.5) / 0.5, 1.6);
      pitch *= amp;
      const o = pivotOffset(pitch);
      z = sweep * (0.5 - u) + o.dz;
      y = RIG.ankleHeight + o.dy;
    } else {
      // Swing: minimum-jerk from the push-off pose to the heel-strike pose.
      const s = (lp - duty) / (1 - duty);
      const o0 = pivotOffset(toeOff * amp);
      const o1 = pivotOffset(heelStrike * amp);
      const k = minJerk(s);
      z = lerp(-sweep / 2 + o0.dz, sweep / 2 + o1.dz, k);
      pitch =
        keys(s, [
          [0, toeOff],
          [0.3, 0.1],
          [0.65, -0.08],
          [1, heelStrike],
        ]) * amp;
      y = RIG.ankleHeight + lerp(o0.dy, o1.dy, k) + lift * Math.sin(Math.PI * Math.pow(s, 0.65));
      // Never let the toe or heel dip into the floor mid-swing.
      const clear = -footLowest(pitch) + H.toeClearance * Math.sin(Math.PI * s) * amp;
      y = Math.max(y, clear);
    }
    f.x = side * halfWidth;
    f.y = y;
    f.z = z;
    f.pitch = pitch;
    f.yaw = H.toeOut * amp;
  }

  // ---- Arms: opposite to the same-side leg, lagging slightly ----
  const swing = by(H.armSwing, run) * amp;
  const back = by(H.armBack, run) * amp;
  for (let i = 0; i < 2; i++) {
    const a = out.arms[i]!;
    const side = i === 0 ? 1 : -1;
    const forwardAt = (side === 1 ? 0.5 : 0) + H.armLag; // right arm forward with the left leg
    const fwd = swing * cyc(forwardAt) - back;
    const fwdLate = Math.cos(TAU * (phase - forwardAt - 0.03)); // forearm lags the upper arm
    a.pitch = -fwd;
    a.spread = side * by(H.armSpread, run);
    a.cross = -fwd * H.armCross * side;
    a.elbow = -(by(H.elbow, run) * Math.max(amp, 0.3) + by(H.elbowForward, run) * amp * clamp01(fwdLate));
  }
  return out;
}
