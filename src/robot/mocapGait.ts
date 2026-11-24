import { mocapGait as DATA } from "./mocapGait.data.ts";
import { mocapGait as M } from "../config/gaits.ts";
import { lerp, smoothstep } from "../core/math.ts";
import { RIG } from "./rig.ts";
import { footLowest } from "./humanGait.ts";
import type { LocoPose } from "./locoPose.ts";

/**
 * MOCAP GAIT (walk style 5): a real person's walk and jog, captured at 120 Hz
 * (CMU Graphics Lab Motion Capture Database, subject 35), retargeted to the robot by
 * scripts/dev/mocap-to-gait.ts and looped. Walk and jog cycles both start at right heel
 * strike and blend with speed. Static asymmetries of the subject (a constant lean or
 * twist) are removed; the motion itself is kept as captured, scaled by `mocapGait`.
 */

type Key = keyof (typeof DATA)["walk"]["channels"];
type Clip = { readonly stride: number; readonly channels: Readonly<Record<Key, readonly number[]>> };

const N = DATA.samples;
const mean = (c: readonly number[]) => c.reduce((a, b) => a + b, 0) / c.length;
const means = (clip: Clip) => {
  const o = {} as Record<Key, number>;
  for (const k of Object.keys(clip.channels) as Key[]) o[k] = mean(clip.channels[k]);
  return o;
};
const MEAN = { walk: means(DATA.walk), run: means(DATA.run) };

/** Periodic Catmull-Rom sample of a channel at phase s in [0, 1). */
function at(c: readonly number[], s: number): number {
  const x = (((s % 1) + 1) % 1) * N;
  const i = Math.floor(x);
  const t = x - i;
  const p0 = c[(i - 1 + N) % N]!;
  const p1 = c[i % N]!;
  const p2 = c[(i + 1) % N]!;
  const p3 = c[(i + 2) % N]!;
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
}

/** Value of channel k at phase s, blended walk to run; `centered` removes the clip mean. */
function ch(k: Key, s: number, run: number, centered: boolean): number {
  const w = at(DATA.walk.channels[k], s) - (centered ? MEAN.walk[k] : 0);
  const r = at(DATA.run.channels[k], s) - (centered ? MEAN.run[k] : 0);
  return lerp(w, r, run);
}
const avg = (k: Key, run: number) => lerp(MEAN.walk[k], MEAN.run[k], run);
const by = (p: { walk: number; run: number }, run: number) => lerp(p.walk, p.run, run);

/** Distance per cycle at this speed (stretched captured stride; shorter when slow). */
export function mocapStride(speed: number, run: number, walkSpeed: number): number {
  const full = lerp(DATA.walk.stride * M.strideStretch.walk, DATA.run.stride * M.strideStretch.run, run);
  return full * lerp(M.slowStride, 1, smoothstep(0, walkSpeed, speed));
}

export function mocapPose(phase: number, run: number, amp: number, speed: number, walkSpeed: number, out: LocoPose): LocoPose {
  // Fore-aft foot motion follows the (stretched, speed-scaled) stride, so stance feet stay planted.
  const strideK = by(M.strideStretch, run) * lerp(M.slowStride, 1, smoothstep(0, walkSpeed, speed)) * amp;
  const body = amp * by(M.bodyScale, run);

  const bob = ch("pelvisY", phase, run, true) * amp;
  out.bob = bob;
  out.pelvisY = avg("pelvisY", run) - RIG.pelvisHeight - by(M.crouch, run) * amp + bob;
  out.pelvisX = ch("pelvisX", phase, run, true) * body;
  out.pelvisYaw = ch("pelvisYaw", phase, run, true) * body;
  out.pelvisRoll = ch("pelvisRoll", phase, run, true) * body;
  out.pelvisPitch = 0;
  out.rootRoll = 0;
  out.spineYaw = ch("thoraxYaw", phase, run, true) * body - out.pelvisYaw;
  out.spineRoll = ch("thoraxRoll", phase, run, true) * body - out.pelvisRoll;
  out.spinePitch = (avg("spinePitch", run) + ch("spinePitch", phase, run, true)) * amp;
  out.headLevel = M.headLevel;
  out.headStabilize = M.headStabilize;

  const toeOut = (avg("rFootYaw", run) + avg("lFootYaw", run)) / 2;
  for (let i = 0; i < 2; i++) {
    const f = out.feet[i]!;
    const side = i === 0 ? 1 : -1;
    const p = i === 0 ? "r" : "l";
    const pitch = Math.min(M.maxFootPitch, ch(`${p}FootPitch` as Key, phase, run, false)) * amp;
    f.pitch = pitch;
    f.yaw = (toeOut + ch(`${p}FootYaw` as Key, phase, run, true)) * amp;
    f.z = ch(`${p}AnkleZ` as Key, phase, run, false) * strideK;
    const lifted = RIG.ankleHeight + (ch(`${p}AnkleY` as Key, phase, run, false) - RIG.ankleHeight) * amp;
    // The robot's chunky foot differs from a human foot: never let heel or toe sink into the floor.
    f.y = Math.max(lifted, -footLowest(pitch));
    f.x = side * by(M.stepWidth, run) + ch(`${p}AnkleX` as Key, phase, run, false) * amp;
  }

  for (let i = 0; i < 2; i++) {
    const a = out.arms[i]!;
    const side = i === 0 ? 1 : -1;
    const p = i === 0 ? "r" : "l";
    const k = by(M.armScale, run);
    a.pitch = (avg(`${p}ArmPitch` as Key, run) + ch(`${p}ArmPitch` as Key, phase, run, true) * k) * amp;
    // The robot's round torso needs the arms carried a little wider than a person's.
    a.spread = side * by(M.armSpread, run) + ch(`${p}ArmRoll` as Key, phase, run, true) * k * amp;
    a.cross = 0;
    a.elbow = -lerp(0.3, ch(`${p}Elbow` as Key, phase, run, false), amp);
  }
  return out;
}
