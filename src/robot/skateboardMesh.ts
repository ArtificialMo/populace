/**
 * Procedural Robot-Parts Vehicles (each 1 vertex-colored PBR mesh, 0 draw calls when hidden):
 *  1. `createSkateboard` — skateboard visibly assembled from the robot's own parts:
 *     glossy visor nose with glowing cyan eyes, cream torso shell deck with coral chest core,
 *     folded antenna tail, dark metallic limb trucks, and coral ear/sneaker wheels.
 *  2. `createRobotCar` — low-slung mini racer assembled from the robot's parts:
 *     cream head cab, dark visor windshield, glowing cyan eye headlights, rear battery spoiler,
 *     roof antenna, coral racing stripe, and four chunky tires with coral ear-disc hubs.
 */
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import type { Scene } from "@babylonjs/core/scene";
import { palette } from "../config/graphics.ts";

interface Geom {
  positions: number[];
  normals: number[];
  indices: number[];
  colors: number[];
}

function addBox(
  g: Geom,
  cx: number,
  cy: number,
  cz: number,
  hx: number,
  hy: number,
  hz: number,
  color: readonly [number, number, number],
  pitch = 0,
): void {
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const rot = (x: number, y: number, z: number): [number, number, number] => [x, y * cp - z * sp, y * sp + z * cp];
  const faces: Array<{ n: [number, number, number]; v: Array<[number, number, number]> }> = [
    { n: [0, 1, 0], v: [[-hx, hy, -hz], [hx, hy, -hz], [hx, hy, hz], [-hx, hy, hz]] },
    { n: [0, -1, 0], v: [[-hx, -hy, hz], [hx, -hy, hz], [hx, -hy, -hz], [-hx, -hy, -hz]] },
    { n: [1, 0, 0], v: [[hx, -hy, -hz], [hx, hy, -hz], [hx, hy, hz], [hx, -hy, hz]] },
    { n: [-1, 0, 0], v: [[-hx, -hy, hz], [-hx, hy, hz], [-hx, hy, -hz], [-hx, -hy, -hz]] },
    { n: [0, 0, 1], v: [[-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz]] },
    { n: [0, 0, -1], v: [[hx, -hy, -hz], [-hx, -hy, -hz], [-hx, hy, -hz], [hx, hy, -hz]] },
  ];
  for (const f of faces) {
    const base = g.positions.length / 3;
    const rn = rot(f.n[0], f.n[1], f.n[2]);
    for (const p of f.v) {
      const rp = rot(p[0], p[1], p[2]);
      g.positions.push(cx + rp[0], cy + rp[1], cz + rp[2]);
      g.normals.push(rn[0], rn[1], rn[2]);
      g.colors.push(color[0], color[1], color[2], 1);
    }
    g.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
}

function addWheel(
  g: Geom,
  cx: number,
  cy: number,
  cz: number,
  radius: number,
  width: number,
  segs: number,
  color: readonly [number, number, number],
): void {
  const hw = width * 0.5;
  const base = g.positions.length / 3;
  for (let side = 0; side < 2; side++) {
    const x = cx + (side === 0 ? -hw : hw);
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      g.positions.push(x, cy + ca * radius, cz + sa * radius);
      g.normals.push(0, ca, sa);
      g.colors.push(color[0], color[1], color[2], 1);
    }
  }
  for (let i = 0; i < segs; i++) {
    const next = (i + 1) % segs;
    g.indices.push(base + i, base + segs + i, base + next);
    g.indices.push(base + next, base + segs + i, base + segs + next);
  }
  for (let side = 0; side < 2; side++) {
    const x = cx + (side === 0 ? -hw : hw);
    const nx = side === 0 ? -1 : 1;
    const center = g.positions.length / 3;
    g.positions.push(x, cy, cz);
    g.normals.push(nx, 0, 0);
    g.colors.push(color[0], color[1], color[2], 1);
    const ringStart = g.positions.length / 3;
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      g.positions.push(x, cy + Math.cos(a) * radius, cz + Math.sin(a) * radius);
      g.normals.push(nx, 0, 0);
      g.colors.push(color[0], color[1], color[2], 1);
    }
    for (let i = 0; i < segs; i++) {
      const next = (i + 1) % segs;
      if (side === 0) g.indices.push(center, ringStart + next, ringStart + i);
      else g.indices.push(center, ringStart + i, ringStart + next);
    }
  }
}

export interface SkateboardRig {
  readonly root: TransformNode;
  readonly mesh: Mesh;
  setVisible(visible: boolean): void;
  dispose(): void;
}

function finishMorphMesh(name: string, scene: Scene, parent: TransformNode, yOffset: number, g: Geom): SkateboardRig {
  const root = new TransformNode(`${name}Root`, scene);
  root.parent = parent;
  root.position.set(0, yOffset, 0);

  const mesh = new Mesh(name, scene);
  const vd = new VertexData();
  vd.positions = g.positions;
  vd.normals = g.normals;
  vd.indices = g.indices;
  vd.colors = g.colors;
  vd.applyToMesh(mesh);
  mesh.parent = root;
  mesh.isPickable = false;
  mesh.receiveShadows = true;

  const mat = new PBRMaterial(`${name}Mat`, scene);
  mat.albedoColor = new Color3(1, 1, 1);
  mat.metallic = 0.2;
  mat.roughness = 0.28;
  mat.clearCoat.isEnabled = true;
  mat.clearCoat.intensity = 0.75;
  mat.clearCoat.roughness = 0.16;
  mat.freeze();
  mesh.material = mat;

  let enabled = false;
  mesh.setEnabled(false);
  mesh.isVisible = false;

  return {
    root,
    mesh,
    setVisible(v: boolean) {
      if (v === enabled) return;
      enabled = v;
      mesh.setEnabled(v);
      mesh.isVisible = v;
    },
    dispose() {
      mesh.dispose();
      mat.dispose();
      root.dispose();
    },
  };
}

/** Robot-parts skateboard: visor head nose, torso shell deck with coral chest core, folded limb trucks, coral ear/shoe wheels. */
export function createSkateboard(scene: Scene, parent: TransformNode): SkateboardRig {
  const g: Geom = { positions: [], normals: [], indices: [], colors: [] };
  const shell = palette.robotShell;
  const accent = palette.robotAccent;
  const joint = palette.robotJoint;
  const visor: readonly [number, number, number] = [0.025, 0.03, 0.04];
  const eyeGlow: readonly [number, number, number] = palette.robotEyes;

  // Torso shell center deck + dark battery-pack grip rails along the sides.
  addBox(g, 0, 0.014, 0, 0.15, 0.015, 0.34, shell);
  addBox(g, 0, 0.03, -0.02, 0.115, 0.005, 0.24, visor);
  // Signature coral chest core ring on the middle of the deck + underside stripe.
  addBox(g, 0, 0.036, -0.02, 0.048, 0.004, 0.048, accent);
  addBox(g, 0, 0.038, -0.02, 0.026, 0.004, 0.026, shell);
  addBox(g, 0, -0.002, 0, 0.048, 0.004, 0.3, accent);

  // Robot head/visor forms the upturned front nose with glowing cyan eyes!
  addBox(g, 0, 0.048, 0.43, 0.142, 0.015, 0.115, shell, -0.26);
  addBox(g, 0, 0.064, 0.425, 0.118, 0.006, 0.088, visor, -0.26);
  addBox(g, -0.044, 0.072, 0.43, 0.024, 0.004, 0.042, eyeGlow, -0.26);
  addBox(g, 0.044, 0.072, 0.43, 0.024, 0.004, 0.042, eyeGlow, -0.26);

  // Rear battery backpack forms the upturned tail + folded coral antenna tip!
  addBox(g, 0, 0.048, -0.43, 0.138, 0.015, 0.11, shell, 0.26);
  addBox(g, 0, 0.064, -0.425, 0.095, 0.007, 0.075, joint, 0.26);
  // Folded antenna stalk + coral orb tucked along the tail edge.
  addBox(g, 0, 0.068, -0.34, 0.009, 0.009, 0.08, joint, 0.12);
  addBox(g, 0, 0.082, -0.49, 0.024, 0.024, 0.024, accent, 0.26);

  // Folded robot arms & legs act as side rails & metallic trucks under the deck!
  for (const sx of [-0.145, 0.145]) {
    addBox(g, sx, 0.004, 0, 0.016, 0.014, 0.26, joint);
  }
  for (const tz of [-0.24, 0.24]) {
    addBox(g, 0, -0.018, tz, 0.052, 0.02, 0.038, joint);
    addBox(g, 0, -0.042, tz, 0.14, 0.013, 0.016, joint);
    // Robot's coral ear discs & coral sneakers become the 4 chunky wheels!
    addWheel(g, -0.15, -0.045, tz, 0.042, 0.038, 10, accent);
    addWheel(g, 0.15, -0.045, tz, 0.042, 0.038, 10, accent);
    addWheel(g, -0.171, -0.045, tz, 0.02, 0.008, 8, shell);
    addWheel(g, 0.171, -0.045, tz, 0.02, 0.008, 8, shell);
  }

  return finishMorphMesh("robotSkateboard", scene, parent, 0.088, g);
}

/** Robot-parts mini racer car: cream head cab, visor windshield, cyan headlights, battery spoiler, coral-hubbed wheels. */
export function createRobotCar(scene: Scene, parent: TransformNode): SkateboardRig {
  const g: Geom = { positions: [], normals: [], indices: [], colors: [] };
  const shell = palette.robotShell;
  const accent = palette.robotAccent;
  const joint = palette.robotJoint;
  const visor: readonly [number, number, number] = [0.022, 0.026, 0.036];
  const eyeGlow: readonly [number, number, number] = palette.robotEyes;

  // Low-slung robot-shell body chassis + front/rear bumpers.
  addBox(g, 0, 0.22, 0.02, 0.34, 0.11, 0.56, shell);
  addBox(g, 0, 0.14, 0.02, 0.31, 0.045, 0.58, joint);
  // Coral center racing stripe across the hood and rear deck.
  addBox(g, 0, 0.333, 0.34, 0.075, 0.006, 0.21, accent);
  addBox(g, 0, 0.333, -0.36, 0.075, 0.006, 0.18, accent);

  // Robot head forms the rounded cabin + glossy dark visor windshield!
  addBox(g, 0, 0.42, -0.04, 0.27, 0.125, 0.26, shell);
  addBox(g, 0, 0.43, 0.21, 0.23, 0.095, 0.04, visor, -0.36);
  // Side windows + rear vent louver.
  addBox(g, 0, 0.43, -0.05, 0.276, 0.075, 0.16, visor);
  addBox(g, 0, 0.43, -0.305, 0.14, 0.04, 0.015, joint);

  // Glowing cyan robot-eye headlights on the nose + coral taillights on the rear!
  addBox(g, -0.18, 0.24, 0.582, 0.068, 0.038, 0.014, eyeGlow);
  addBox(g, 0.18, 0.24, 0.582, 0.068, 0.038, 0.014, eyeGlow);
  addBox(g, -0.2, 0.24, -0.545, 0.072, 0.032, 0.014, accent);
  addBox(g, 0.2, 0.24, -0.545, 0.072, 0.032, 0.014, accent);

  // Rear battery-pack spoiler + roof coral antenna!
  addBox(g, -0.22, 0.39, -0.46, 0.024, 0.075, 0.032, joint);
  addBox(g, 0.22, 0.39, -0.46, 0.024, 0.075, 0.032, joint);
  addBox(g, 0, 0.47, -0.48, 0.32, 0.022, 0.075, accent, 0.16);
  addBox(g, 0, 0.61, -0.08, 0.012, 0.085, 0.012, joint, -0.2);
  addBox(g, 0, 0.7, -0.1, 0.03, 0.03, 0.03, accent);

  // Four chunky dark tires with coral ear-disc hubcaps!
  for (const tz of [-0.34, 0.36]) {
    for (const sx of [-0.36, 0.36]) {
      addWheel(g, sx, 0.145, tz, 0.145, 0.11, 12, joint);
      addWheel(g, sx + (sx > 0 ? 0.056 : -0.056), 0.145, tz, 0.082, 0.014, 10, accent);
      addWheel(g, sx + (sx > 0 ? 0.064 : -0.064), 0.145, tz, 0.036, 0.01, 8, shell);
    }
  }

  return finishMorphMesh("robotCar", scene, parent, 0, g);
}

/** Robot-parts speedboat: cream shell hull & prow, dark visor windscreen, cyan eye bow lights, coral trim & antenna mast, metallic jet outboard. */
export function createRobotBoat(scene: Scene, parent: TransformNode): SkateboardRig {
  const g: Geom = { positions: [], normals: [], indices: [], colors: [] };
  const shell = palette.robotShell;
  const accent = palette.robotAccent;
  const joint = palette.robotJoint;
  const visor = palette.robotVisor;
  const eyeGlow = palette.robotEyes;

  // Main speedboat hull (cream robot shell) + tapered upturned bow prow + dark keel.
  addBox(g, 0, 0.16, -0.04, 0.36, 0.11, 0.56, shell);
  addBox(g, 0, 0.05, -0.02, 0.28, 0.045, 0.52, joint);
  addBox(g, 0, 0.21, 0.62, 0.24, 0.095, 0.2, shell, -0.24);
  addBox(g, 0, 0.25, 0.82, 0.12, 0.075, 0.11, shell, -0.34);

  // Coral gunwale racing trim along both sides + center bow stripe.
  addBox(g, -0.365, 0.24, -0.02, 0.025, 0.032, 0.55, accent);
  addBox(g, 0.365, 0.24, -0.02, 0.025, 0.032, 0.55, accent);
  addBox(g, 0, 0.295, 0.42, 0.07, 0.008, 0.28, accent, -0.14);

  // Robot head visor forms the swept cockpit windscreen + glowing cyan eye bow lights!
  addBox(g, 0, 0.34, 0.1, 0.26, 0.09, 0.2, visor, -0.35);
  addBox(g, 0, 0.3, -0.12, 0.25, 0.05, 0.22, joint);
  addBox(g, -0.15, 0.25, 0.72, 0.055, 0.032, 0.025, eyeGlow, -0.24);
  addBox(g, 0.15, 0.25, 0.72, 0.055, 0.032, 0.025, eyeGlow, -0.24);

  // Metallic battery-pack outboard jet thruster at the stern + coral antenna mast!
  addBox(g, 0, 0.18, -0.66, 0.13, 0.14, 0.09, joint);
  addBox(g, 0, 0.12, -0.76, 0.09, 0.065, 0.06, accent);
  addBox(g, 0, 0.52, -0.48, 0.014, 0.18, 0.014, joint, -0.14);
  addBox(g, 0, 0.71, -0.51, 0.036, 0.036, 0.036, accent);

  return finishMorphMesh("robotBoat", scene, parent, 0.02, g);
}
