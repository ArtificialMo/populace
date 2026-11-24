import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { RIG } from "./rig.ts";
import type { LegRig } from "./robotModel.ts";

/** Where a foot should be, in the robot root's space (ground at y = 0, +z forward). */
export interface FootTarget {
  /** Ankle origin position. m */
  x: number;
  y: number;
  z: number;
  /** Foot pitch relative to the ground: < 0 toes up, > 0 heel up. rad */
  pitch: number;
  /** Foot yaw (toe-out > 0 points the toe away from the body's midline). rad */
  yaw: number;
}

const L1 = RIG.thigh;
const L2 = RIG.shin;
const m = new Matrix();
const PX = new Vector3();
const PY = new Vector3();
const PZ = new Vector3();
const D = new Vector3();
const P = new Vector3();
const T = new Vector3();
const N = new Vector3();
const hx = new Vector3();
const hy = new Vector3();
const hz = new Vector3();
const kY = new Vector3();
const kZ = new Vector3();
const fx = new Vector3();
const fy = new Vector3();
const fz = new Vector3();
const ax = new Vector3();
const ay = new Vector3();
const az = new Vector3();
const tmp = new Vector3();

/** Express a root-space direction in the pelvis frame (rows of the pelvis rotation = its axes). */
function toPelvis(x: number, y: number, z: number, out: Vector3): Vector3 {
  return out.set(x * PX.x + y * PX.y + z * PX.z, x * PY.x + y * PY.y + z * PY.z, x * PZ.x + y * PZ.y + z * PZ.z);
}

/**
 * Full 3D two-bone IK for one leg, solved in the pelvis frame so the hips can swivel,
 * tilt and shift while planted feet stay exactly where they are on the ground.
 *  - hip: oriented so the thigh points at the knee and the knee bends toward the pole
 *    (forward, slightly outward, following the foot's toe-out);
 *  - knee: hinge about its local X;
 *  - ankle: whatever rotation makes the foot match `target.pitch` / `target.yaw` in root space.
 */
export function solveLeg3D(leg: LegRig, pelvis: TransformNode, target: FootTarget): void {
  // Pelvis axes in root space (Babylon: row vectors, rotation rows = local axes).
  Matrix.RotationYawPitchRollToRef(pelvis.rotation.y, pelvis.rotation.x, pelvis.rotation.z, m);
  const e = m.m;
  PX.set(e[0]!, e[1]!, e[2]!);
  PY.set(e[4]!, e[5]!, e[6]!);
  PZ.set(e[8]!, e[9]!, e[10]!);

  // Ankle target in pelvis space, relative to the hip joint.
  const pp = pelvis.position;
  toPelvis(target.x - pp.x, target.y - pp.y, target.z - pp.z, D);
  D.subtractInPlace(leg.hip.position);
  const dist = Math.min(Math.max(D.length(), 0.04), L1 + L2 - 1e-4);
  D.normalize();

  // Knee pole: forward along the foot, a little outward (natural knee tracking over the toes).
  const side = leg.side;
  toPelvis(Math.sin(target.yaw * side) + side * 0.18, 0, Math.cos(target.yaw), P);
  // Component of the pole perpendicular to the hip→ankle line.
  tmp.copyFrom(D).scaleInPlace(Vector3.Dot(P, D));
  P.subtractInPlace(tmp);
  if (P.lengthSquared() < 1e-8) toPelvis(0, 0, 1, P);
  P.normalize();

  const cosB = Math.min(1, Math.max(-1, (L1 * L1 + dist * dist - L2 * L2) / (2 * L1 * dist)));
  const beta = Math.acos(cosB);
  const cosK = Math.min(1, Math.max(-1, (L1 * L1 + L2 * L2 - dist * dist) / (2 * L1 * L2)));
  const flex = Math.PI - Math.acos(cosK);

  // Thigh direction T (rotated from the hip→ankle line toward the pole by beta) and the
  // in-plane normal N; the shin bends to −N, so N is the hip's local +Z.
  const cb = Math.cos(beta);
  const sb = Math.sin(beta);
  T.set(D.x * cb + P.x * sb, D.y * cb + P.y * sb, D.z * cb + P.z * sb);
  N.set(P.x * cb - D.x * sb, P.y * cb - D.y * sb, P.z * cb - D.z * sb);
  hy.copyFrom(T).scaleInPlace(-1);
  hz.copyFrom(N);
  Vector3.CrossToRef(hy, hz, hx);
  leg.hip.rotationQuaternion ??= new Quaternion();
  Quaternion.RotationQuaternionFromAxisToRef(hx, hy, hz, leg.hip.rotationQuaternion);
  leg.knee.rotation.set(flex, 0, 0);

  // Knee frame in pelvis space (hinge about the hip's X).
  const cf = Math.cos(flex);
  const sf = Math.sin(flex);
  kY.set(hy.x * cf + hz.x * sf, hy.y * cf + hz.y * sf, hy.z * cf + hz.z * sf);
  kZ.set(hz.x * cf - hy.x * sf, hz.y * cf - hy.y * sf, hz.z * cf - hy.z * sf);

  // Desired foot axes in root space: pitch about X, then yaw (toe-out) about Y.
  const ca = Math.cos(target.pitch);
  const sa = Math.sin(target.pitch);
  const yaw = target.yaw * side;
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  toPelvis(cy, 0, -sy, fx);
  toPelvis(sa * sy, ca, sa * cy, fy);
  toPelvis(ca * sy, -sa, ca * cy, fz);
  // …then in the knee frame → ankle local rotation.
  const inKnee = (v: Vector3, out: Vector3) => out.set(Vector3.Dot(v, hx), Vector3.Dot(v, kY), Vector3.Dot(v, kZ));
  inKnee(fx, ax);
  inKnee(fy, ay);
  inKnee(fz, az);
  leg.ankle.rotationQuaternion ??= new Quaternion();
  Quaternion.RotationQuaternionFromAxisToRef(ax, ay, az, leg.ankle.rotationQuaternion);
}
