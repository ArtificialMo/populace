/**
 * Procedural Robot-Skateboard (1 single vertex-colored PBR mesh, 0 draw calls when hidden).
 *
 * Matches Populace's robot art direction: warm cream-white shell rails & underside,
 * glossy dark visor grip top with twin glowing cyan robot-eye stripes, metallic
 * trucks, and chunky coral-orange urethane wheels.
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
  // Side cylinder along X axis.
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
  // End caps.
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

export function createSkateboard(scene: Scene, parent: TransformNode): SkateboardRig {
  const root = new TransformNode("robotSkateboardRoot", scene);
  root.parent = parent;
  root.position.set(0, 0.085, 0);

  const g: Geom = { positions: [], normals: [], indices: [], colors: [] };
  const shell = palette.robotShell;
  const accent = palette.robotAccent;
  const joint = palette.robotJoint;
  const grip: readonly [number, number, number] = [0.04, 0.045, 0.055];
  const eyeGlow: readonly [number, number, number] = palette.robotEyes;

  // Main deck underside (robot shell cream-white) + top grip layer.
  addBox(g, 0, 0.012, 0, 0.145, 0.011, 0.34, shell);
  addBox(g, 0, 0.025, 0, 0.132, 0.004, 0.32, grip);

  // Coral center racing stripe on the underside + twin cyan robot-eye accents on the nose grip!
  addBox(g, 0, 0.0, 0, 0.045, 0.004, 0.31, accent);
  addBox(g, -0.042, 0.03, 0.22, 0.022, 0.003, 0.045, eyeGlow);
  addBox(g, 0.042, 0.03, 0.22, 0.022, 0.003, 0.045, eyeGlow);

  // Upturned nose & tail kicktails.
  addBox(g, 0, 0.045, 0.43, 0.132, 0.01, 0.11, shell, -0.28);
  addBox(g, 0, 0.056, 0.428, 0.118, 0.004, 0.095, grip, -0.28);
  addBox(g, 0, 0.045, -0.43, 0.132, 0.01, 0.11, shell, 0.28);
  addBox(g, 0, 0.056, -0.428, 0.118, 0.004, 0.095, grip, 0.28);

  // Metallic trucks + axles (front & rear).
  for (const tz of [-0.24, 0.24]) {
    addBox(g, 0, -0.018, tz, 0.045, 0.018, 0.035, joint);
    addBox(g, 0, -0.042, tz, 0.135, 0.012, 0.014, joint);
    // Coral urethane wheels on both sides of the axle.
    addWheel(g, -0.145, -0.045, tz, 0.038, 0.034, 10, accent);
    addWheel(g, 0.145, -0.045, tz, 0.038, 0.034, 10, accent);
  }

  const mesh = new Mesh("robotSkateboard", scene);
  const vd = new VertexData();
  vd.positions = g.positions;
  vd.normals = g.normals;
  vd.indices = g.indices;
  vd.colors = g.colors;
  vd.applyToMesh(mesh);
  mesh.parent = root;
  mesh.isPickable = false;
  mesh.receiveShadows = true;

  const mat = new PBRMaterial("robotSkateboardMat", scene);
  mat.albedoColor = new Color3(1, 1, 1);
  mat.metallic = 0.22;
  mat.roughness = 0.3;
  mat.clearCoat.isEnabled = true;
  mat.clearCoat.intensity = 0.65;
  mat.clearCoat.roughness = 0.18;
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
