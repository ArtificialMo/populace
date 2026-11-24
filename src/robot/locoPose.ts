import type { FootTarget } from "./legIK.ts";

/** One frame of locomotion pose, produced by a gait model and blended between gait styles. */
export interface ArmPose {
  /** Shoulder pitch (rotation.x): negative = forward. rad */
  pitch: number;
  /** Shoulder abduction (rotation.z), signed per side. rad */
  spread: number;
  /** Shoulder yaw (rotation.y): swing across the body. rad */
  cross: number;
  /** Elbow (rotation.x): negative = flexed. rad */
  elbow: number;
}

export interface LocoPose {
  /** Pelvis height offset from its rest height (crouch + bob). m */
  pelvisY: number;
  /** Pelvis side shift. m */
  pelvisX: number;
  pelvisYaw: number;
  pelvisRoll: number;
  pelvisPitch: number;
  /** Spine rotation LOCAL to the pelvis. rad */
  spineYaw: number;
  spineRoll: number;
  spinePitch: number;
  /** Whole-body side rock (waddle). rad */
  rootRoll: number;
  /** Vertical bob (for head stabilisation and the antenna). m */
  bob: number;
  /** How much of the body bob the head cancels (0..1). */
  headStabilize: number;
  /** How much of the trunk's roll the head cancels to stay level (0..1). */
  headLevel: number;
  feet: [FootTarget, FootTarget];
  arms: [ArmPose, ArmPose];
}

export function emptyPose(): LocoPose {
  const foot = (): FootTarget => ({ x: 0, y: 0, z: 0, pitch: 0, yaw: 0 });
  const arm = (): ArmPose => ({ pitch: 0, spread: 0, cross: 0, elbow: 0 });
  return {
    pelvisY: 0,
    pelvisX: 0,
    pelvisYaw: 0,
    pelvisRoll: 0,
    pelvisPitch: 0,
    spineYaw: 0,
    spineRoll: 0,
    spinePitch: 0,
    rootRoll: 0,
    bob: 0,
    headStabilize: 0,
    headLevel: 0,
    feet: [foot(), foot()],
    arms: [arm(), arm()],
  };
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** out = a + (b − a)·t for every field (out may alias a). */
export function blendPose(a: LocoPose, b: LocoPose, t: number, out: LocoPose): LocoPose {
  for (const k of ["pelvisY", "pelvisX", "pelvisYaw", "pelvisRoll", "pelvisPitch", "spineYaw", "spineRoll", "spinePitch", "rootRoll", "bob", "headStabilize", "headLevel"] as const) {
    out[k] = lerp(a[k], b[k], t);
  }
  for (let i = 0; i < 2; i++) {
    const fa = a.feet[i]!;
    const fb = b.feet[i]!;
    const fo = out.feet[i]!;
    fo.x = lerp(fa.x, fb.x, t);
    fo.y = lerp(fa.y, fb.y, t);
    fo.z = lerp(fa.z, fb.z, t);
    fo.pitch = lerp(fa.pitch, fb.pitch, t);
    fo.yaw = lerp(fa.yaw, fb.yaw, t);
    const aa = a.arms[i]!;
    const ab = b.arms[i]!;
    const ao = out.arms[i]!;
    ao.pitch = lerp(aa.pitch, ab.pitch, t);
    ao.spread = lerp(aa.spread, ab.spread, t);
    ao.cross = lerp(aa.cross, ab.cross, t);
    ao.elbow = lerp(aa.elbow, ab.elbow, t);
  }
  return out;
}
