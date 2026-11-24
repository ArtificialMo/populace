import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { CreateCapsule } from "@babylonjs/core/Meshes/Builders/capsuleBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateTube } from "@babylonjs/core/Meshes/Builders/tubeBuilder";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { Color3 } from "@babylonjs/core/Maths/math";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { Scene } from "@babylonjs/core/scene";
import { palette } from "../config/graphics.ts";
import { createSuperellipsoid } from "./shapes.ts";
import { batchRobotMeshes } from "./robotMeshBatch.ts";
import { RIG } from "./rig.ts";

/**
 * The robot boy — an original character built procedurally from rounded
 * primitives. Rigid parts on a joint hierarchy (robots don't need skinning),
 * animated procedurally by RobotAnimator. All dimensions in metres.
 *
 * Proportions: ~1.35 m tall, head ≈ 37% of body height (chibi), short limbs,
 * coral "sneakers" and ear discs as the signature accent colour.
 */
export { RIG };

export interface LegRig {
  hip: TransformNode;
  knee: TransformNode;
  ankle: TransformNode;
  side: 1 | -1;
}

export interface ArmRig {
  shoulder: TransformNode;
  elbow: TransformNode;
  hand: TransformNode;
  side: 1 | -1;
}

export interface RobotRig {
  root: TransformNode;
  pelvis: TransformNode;
  spine: TransformNode;
  neck: TransformNode;
  head: TransformNode;
  antenna: TransformNode;
  /** Bendy antenna: chained segments, base → tip. Each bends a little more than the last. */
  antennaSegments: TransformNode[];
  /** Coil spring at the antenna base (scaled on Y to squash and stretch). */
  antennaCoil: TransformNode;
  eyes: Mesh[];
  eyeRoot: TransformNode;
  legs: [LegRig, LegRig];
  arms: [ArmRig, ArmRig];
  meshes: Mesh[];
  materials: { shell: PBRMaterial; accent: PBRMaterial; joint: PBRMaterial; visor: PBRMaterial; eye: PBRMaterial };
}

const col = (a: readonly number[]) => new Color3(a[0], a[1], a[2]);

function makeMaterials(scene: Scene) {
  const shell = new PBRMaterial("robotShell", scene);
  shell.albedoColor = col(palette.robotShell);
  shell.metallic = 0;
  shell.roughness = 0.38;
  shell.clearCoat.isEnabled = true;
  // Clear coat rough enough to give the sun a visible, soft-edged highlight (not a pinprick).
  shell.clearCoat.intensity = 0.8;
  shell.clearCoat.roughness = 0.24;
  shell.environmentIntensity = 0.9;

  const accent = new PBRMaterial("robotAccent", scene);
  accent.albedoColor = col(palette.robotAccent);
  accent.metallic = 0;
  accent.roughness = 0.42;
  accent.clearCoat.isEnabled = true;
  accent.clearCoat.intensity = 0.4;
  accent.clearCoat.roughness = 0.2;

  const joint = new PBRMaterial("robotJoint", scene);
  joint.albedoColor = col(palette.robotJoint);
  joint.metallic = 0.6;
  joint.roughness = 0.38;

  const visor = new PBRMaterial("robotVisor", scene);
  visor.albedoColor = col(palette.robotVisor);
  visor.metallic = 0;
  visor.roughness = 0.06;
  visor.environmentIntensity = 1.4;
  visor.clearCoat.isEnabled = true;
  visor.clearCoat.intensity = 1;
  visor.clearCoat.roughness = 0.02;

  const eye = new PBRMaterial("robotEye", scene);
  eye.unlit = true;
  eye.albedoColor = col(palette.robotEyes).scale(1.25);
  eye.disableLighting = true;

  for (const m of [shell, accent, joint, visor]) m.maxSimultaneousLights = 2;
  return { shell, accent, joint, visor, eye };
}

export function createRobot(scene: Scene): RobotRig {
  const materials = makeMaterials(scene);
  const meshes: Mesh[] = [];
  const node = (name: string, parent: TransformNode, x = 0, y = 0, z = 0) => {
    const n = new TransformNode(name, scene);
    n.parent = parent;
    n.position.set(x, y, z);
    return n;
  };
  const add = <T extends Mesh>(m: T, parent: TransformNode, mat: PBRMaterial, x = 0, y = 0, z = 0): T => {
    m.parent = parent;
    m.position.set(x, y, z);
    m.material = mat;
    m.isPickable = false;
    m.receiveShadows = true;
    meshes.push(m);
    return m;
  };

  const root = new TransformNode("robot", scene);
  const pelvis = node("pelvis", root, 0, RIG.pelvisHeight, 0);
  add(createSuperellipsoid("pelvisMesh", { rx: 0.13, ry: 0.065, rz: 0.1, e1: 0.6, e2: 0.7, rings: 14, segments: 24 }, scene), pelvis, materials.joint, 0, 0.0, 0);

  // ---- Legs ----
  const makeLeg = (side: 1 | -1): LegRig => {
    const hip = node(`hip${side}`, pelvis, side * RIG.hipWidth, -0.02, 0);
    // Hip ball: tucks the thigh into the pelvis so the leg reads as attached.
    add(CreateSphere(`hipBall${side}`, { diameter: 0.1, segments: 12 }, scene), hip, materials.joint);
    add(CreateCapsule(`thigh${side}`, { radius: 0.042, height: RIG.thigh + 0.06, tessellation: 14, subdivisions: 1 }, scene), hip, materials.joint, 0, -RIG.thigh / 2, 0);
    const knee = node(`knee${side}`, hip, 0, -RIG.thigh, 0);
    // Knee: a chunky joint ball wider than both segments, plus a shell cap at the front.
    add(CreateSphere(`kneeBall${side}`, { diameter: 0.108, segments: 14 }, scene), knee, materials.joint);
    add(CreateSphere(`kneeCap${side}`, { diameter: 0.088, segments: 12 }, scene), knee, materials.shell, 0, 0, 0.022);
    add(CreateCapsule(`shin${side}`, { radius: 0.045, height: RIG.shin + 0.05, tessellation: 14, subdivisions: 1 }, scene), knee, materials.shell, 0, -RIG.shin / 2, 0);
    const ankle = node(`ankle${side}`, knee, 0, -RIG.shin, 0);
    add(
      createSuperellipsoid(`foot${side}`, { rx: 0.058, ry: 0.036, rz: 0.088, e1: 0.5, e2: 0.75, rings: 14, segments: 24 }, scene),
      ankle,
      materials.accent,
      0,
      -RIG.ankleHeight + 0.036,
      0.028,
    );
    return { hip, knee, ankle, side };
  };
  const legs: [LegRig, LegRig] = [makeLeg(1), makeLeg(-1)];

  // ---- Torso ----
  const spine = node("spine", pelvis, 0, 0.035, 0);
  add(createSuperellipsoid("torso", { rx: 0.175, ry: 0.19, rz: 0.15, e1: 0.75, e2: 0.85, taper: -0.12, bulge: 0.06 }, scene), spine, materials.shell, 0, 0.17, 0);
  // Chest light: the robot's little "heart".
  const core = add(CreateCylinder("chestCore", { diameter: 0.07, height: 0.02, tessellation: 24 }, scene), spine, materials.accent, 0, 0.2, 0.142);
  core.rotation.x = Math.PI / 2 - 0.12;
  const coreGlow = add(CreateCylinder("chestGlow", { diameter: 0.036, height: 0.022, tessellation: 20 }, scene), spine, materials.eye, 0, 0.2, 0.146);
  coreGlow.rotation.x = Math.PI / 2 - 0.12;

  // Backpack battery: gives the rear view (the one players see most) shape and colour.
  add(createSuperellipsoid("backpack", { rx: 0.11, ry: 0.115, rz: 0.05, e1: 0.4, e2: 0.45, rings: 16, segments: 28 }, scene), spine, materials.joint, 0, 0.19, -0.145);
  add(createSuperellipsoid("backpackStripe", { rx: 0.08, ry: 0.022, rz: 0.03, e1: 0.5, e2: 0.5, rings: 10, segments: 20 }, scene), spine, materials.accent, 0, 0.23, -0.19);
  for (const i of [0, 1, 2]) {
    add(CreateSphere(`cell${i}`, { diameter: 0.026, segments: 8 }, scene), spine, materials.eye, -0.04 + i * 0.04, 0.155, -0.191);
  }

  // ---- Arms ----
  const makeArm = (side: 1 | -1): ArmRig => {
    const shoulder = node(`shoulder${side}`, spine, side * RIG.shoulderWidth, RIG.shoulderHeight, 0);
    // Shoulder: a large joint ball sunk into the torso side, capped with a shell pauldron,
    // so the arm visibly plugs into the body instead of hovering beside it.
    add(CreateSphere(`shoulderBall${side}`, { diameter: 0.125, segments: 14 }, scene), shoulder, materials.joint, -side * 0.018, 0, 0);
    add(createSuperellipsoid(`pauldron${side}`, { rx: 0.07, ry: 0.05, rz: 0.07, e1: 0.7, e2: 0.8, rings: 12, segments: 20 }, scene), shoulder, materials.shell, -side * 0.006, 0.022, 0);
    add(CreateCapsule(`upperArm${side}`, { radius: 0.033, height: RIG.upperArm + 0.04, tessellation: 12, subdivisions: 1 }, scene), shoulder, materials.joint, 0, -RIG.upperArm / 2, 0);
    const elbow = node(`elbow${side}`, shoulder, 0, -RIG.upperArm, 0);
    add(CreateSphere(`elbowBall${side}`, { diameter: 0.082, segments: 12 }, scene), elbow, materials.joint);
    add(CreateCapsule(`forearm${side}`, { radius: 0.037, height: RIG.forearm + 0.04, tessellation: 12, subdivisions: 1 }, scene), elbow, materials.shell, 0, -RIG.forearm / 2, 0);
    const hand = node(`hand${side}`, elbow, 0, -RIG.forearm, 0);
    add(createSuperellipsoid(`mitt${side}`, { rx: 0.05, ry: 0.058, rz: 0.048, e1: 0.8, e2: 0.8, rings: 14, segments: 20 }, scene), hand, materials.shell, 0, -0.03, 0);
    return { shoulder, elbow, hand, side };
  };
  const arms: [ArmRig, ArmRig] = [makeArm(1), makeArm(-1)];

  // ---- Head ----
  const neck = node("neck", spine, 0, RIG.neckHeight, 0);
  add(CreateCylinder("neckMesh", { diameter: 0.075, height: 0.09, tessellation: 16 }, scene), neck, materials.joint, 0, 0.02, 0);
  const head = node("head", neck, 0, RIG.headCenter, 0);
  add(createSuperellipsoid("headShell", { rx: 0.31, ry: 0.245, rz: 0.27, e1: 0.42, e2: 0.5, rings: 32, segments: 48 }, scene), head, materials.shell);
  add(createSuperellipsoid("visor", { rx: 0.245, ry: 0.165, rz: 0.2, e1: 0.36, e2: 0.42, rings: 24, segments: 40 }, scene), head, materials.visor, 0, -0.005, 0.085);
  // Stylised glass glint on the visor (reads as "glossy screen" even under soft lighting).
  const glintMat = new PBRMaterial("visorGlint", scene);
  glintMat.unlit = true;
  glintMat.albedoColor = new Color3(1, 1, 1);
  glintMat.alpha = 0.22;
  glintMat.disableDepthWrite = true;
  const glint = add(
    createSuperellipsoid("glint", { rx: 0.05, ry: 0.016, rz: 0.006, e1: 0.8, e2: 0.6, rings: 8, segments: 16 }, scene),
    head,
    glintMat,
    -0.15,
    0.105,
    0.282,
  );
  glint.rotation.z = 0.32;
  glint.rotation.y = -0.38;
  glint.receiveShadows = false;
  const eyeRoot = node("eyes", head, 0, 0.005, 0.287);
  const eyes: Mesh[] = [];
  for (const side of [1, -1] as const) {
    const e = add(
      createSuperellipsoid(`eye${side}`, { rx: 0.041, ry: 0.064, rz: 0.012, e1: 0.9, e2: 0.9, rings: 12, segments: 20 }, scene),
      eyeRoot,
      materials.eye,
      side * 0.09,
      0,
      0,
    );
    e.receiveShadows = false;
    eyes.push(e);
  }
  for (const side of [1, -1] as const) {
    const ear = add(CreateCylinder(`ear${side}`, { diameter: 0.15, height: 0.05, tessellation: 28 }, scene), head, materials.accent, side * 0.305, 0, -0.01);
    ear.rotation.z = Math.PI / 2;
    const earCap = add(CreateCylinder(`earCap${side}`, { diameter: 0.08, height: 0.06, tessellation: 20 }, scene), head, materials.shell, side * 0.315, 0, -0.01);
    earCap.rotation.z = Math.PI / 2;
  }
  // Rear vents on the head.
  for (const i of [-1, 0, 1]) {
    add(createSuperellipsoid(`vent${i}`, { rx: 0.075, ry: 0.012, rz: 0.03, e1: 0.5, e2: 0.5, rings: 8, segments: 16 }, scene), head, materials.joint, 0, 0.04 + i * 0.045, -0.262);
  }
  const antenna = node("antenna", head, 0, 0.24, 0);
  // Socket + coil spring: the antenna sits on a little helical spring so it can boing.
  add(CreateCylinder("antennaSocket", { diameter: 0.05, height: 0.02, tessellation: 16 }, scene), antenna, materials.joint, 0, 0.005, 0);
  const antennaCoil = node("antennaCoil", antenna, 0, 0.012, 0);
  const COIL_H = 0.05;
  const coilPath: Vector3[] = [];
  for (let i = 0; i <= 96; i++) {
    const a = (i / 96) * Math.PI * 2 * 4.5;
    coilPath.push(new Vector3(Math.cos(a) * 0.014, (i / 96) * COIL_H, Math.sin(a) * 0.014));
  }
  add(CreateTube("antennaSpring", { path: coilPath, radius: 0.0042, tessellation: 6, cap: 2 }, scene), antennaCoil, materials.accent);
  // Three chained stalk segments: rotations accumulate down the chain, so the stalk curves.
  const SEG = 0.05;
  const antennaSegments: TransformNode[] = [];
  let parent: TransformNode = antennaCoil;
  let y = COIL_H;
  for (let i = 0; i < 3; i++) {
    const seg = node(`antennaSeg${i}`, parent, 0, y, 0);
    const dTop = 0.017 - i * 0.003;
    add(CreateCylinder(`antennaStalk${i}`, { diameterTop: dTop - 0.003, diameterBottom: dTop, height: SEG + 0.004, tessellation: 10 }, scene), seg, materials.joint, 0, SEG / 2, 0);
    antennaSegments.push(seg);
    parent = seg;
    y = SEG;
  }
  add(CreateSphere("antennaTip", { diameter: 0.055, segments: 12 }, scene), parent, materials.accent, 0, SEG + 0.02, 0);

  // Keep the independently animated eyes and alpha-blended visor glint as separate meshes.
  const batches = batchRobotMeshes(root, meshes.filter((mesh) => mesh !== glint && !eyes.includes(mesh)));
  return { root, pelvis, spine, neck, head, antenna, antennaSegments, antennaCoil, eyes, eyeRoot, legs, arms, meshes: [...batches, ...eyes, glint], materials };
}
