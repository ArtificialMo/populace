/**
 * Procedural merged grind-rail meshes (2 draw calls total for the entire rail park):
 *  1. `railBars` — swept circular chrome tubes with rounded end caps along every Rail.
 *  2. `railSupports` — dark gunmetal stanchions, circular floor flanges, and coral accent
 *     end-collars, combined into one vertex-colored PBR mesh.
 *
 * Uses raw VertexData + PBRMaterial (already bundled) for minimal download size and draw calls.
 */
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import type { Scene } from "@babylonjs/core/scene";
import { palette } from "../config/graphics.ts";
import type { Rail } from "../game/rails.ts";

export interface RailsVisual {
  readonly mesh: Mesh;
  dispose(): void;
}

interface GeomBuilder {
  positions: number[];
  normals: number[];
  indices: number[];
  colors?: number[];
}

function addTube(
  g: GeomBuilder,
  points: readonly { x: number; y: number; z: number; tx: number; ty: number; tz: number }[],
  radius: number,
  radialSegs: number,
  color?: readonly [number, number, number],
): void {
  const baseVert = g.positions.length / 3;
  // Parallel-transport frame along the curve so the tube never twists.
  let upX = 0;
  let upY = 1;
  let upZ = 0;

  for (let i = 0; i < points.length; i++) {
    const p = points[i]!;
    const tx = p.tx;
    const ty = p.ty;
    const tz = p.tz;
    // Right = normalize(up x tangent)
    let rx = upY * tz - upZ * ty;
    let ry = upZ * tx - upX * tz;
    let rz = upX * ty - upY * tx;
    let rLen = Math.hypot(rx, ry, rz);
    if (rLen < 1e-4) {
      rx = 1;
      ry = 0;
      rz = 0;
      rLen = 1;
    }
    rx /= rLen;
    ry /= rLen;
    rz /= rLen;
    // Re-orthogonalize up = tangent x right
    upX = ty * rz - tz * ry;
    upY = tz * rx - tx * rz;
    upZ = tx * ry - ty * rx;

    for (let j = 0; j < radialSegs; j++) {
      const a = (j / radialSegs) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const nx = rx * ca + upX * sa;
      const ny = ry * ca + upY * sa;
      const nz = rz * ca + upZ * sa;
      g.positions.push(p.x + nx * radius, p.y + ny * radius, p.z + nz * radius);
      g.normals.push(nx, ny, nz);
      if (g.colors && color) g.colors.push(color[0], color[1], color[2], 1);
    }
  }

  for (let i = 0; i < points.length - 1; i++) {
    const row0 = baseVert + i * radialSegs;
    const row1 = baseVert + (i + 1) * radialSegs;
    for (let j = 0; j < radialSegs; j++) {
      const jNext = (j + 1) % radialSegs;
      g.indices.push(row0 + j, row1 + j, row0 + jNext);
      g.indices.push(row0 + jNext, row1 + j, row1 + jNext);
    }
  }

  // Flat end-caps at start and end.
  const first = points[0]!;
  const startCenter = g.positions.length / 3;
  g.positions.push(first.x, first.y, first.z);
  g.normals.push(-first.tx, -first.ty, -first.tz);
  if (g.colors && color) g.colors.push(color[0], color[1], color[2], 1);
  for (let j = 0; j < radialSegs; j++) {
    const jNext = (j + 1) % radialSegs;
    g.indices.push(startCenter, baseVert + jNext, baseVert + j);
  }

  const last = points[points.length - 1]!;
  const lastRow = baseVert + (points.length - 1) * radialSegs;
  const endCenter = g.positions.length / 3;
  g.positions.push(last.x, last.y, last.z);
  g.normals.push(last.tx, last.ty, last.tz);
  if (g.colors && color) g.colors.push(color[0], color[1], color[2], 1);
  for (let j = 0; j < radialSegs; j++) {
    const jNext = (j + 1) % radialSegs;
    g.indices.push(endCenter, lastRow + j, lastRow + jNext);
  }
}

function addVerticalCylinder(
  g: GeomBuilder,
  x: number,
  z: number,
  y0: number,
  y1: number,
  r0: number,
  r1: number,
  segs: number,
  color: readonly [number, number, number],
): void {
  const base = g.positions.length / 3;
  for (let ring = 0; ring < 2; ring++) {
    const y = ring === 0 ? y0 : y1;
    const r = ring === 0 ? r0 : r1;
    for (let j = 0; j < segs; j++) {
      const a = (j / segs) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      g.positions.push(x + ca * r, y, z + sa * r);
      g.normals.push(ca, 0, sa);
      if (g.colors) g.colors.push(color[0], color[1], color[2], 1);
    }
  }
  for (let j = 0; j < segs; j++) {
    const jNext = (j + 1) % segs;
    g.indices.push(base + j, base + segs + j, base + jNext);
    g.indices.push(base + jNext, base + segs + j, base + segs + jNext);
  }
  // Top cap for base flanges.
  if (r0 !== r1 || y1 - y0 < 0.08) {
    const topCenter = g.positions.length / 3;
    g.positions.push(x, y1, z);
    g.normals.push(0, 1, 0);
    if (g.colors) g.colors.push(color[0], color[1], color[2], 1);
    for (let j = 0; j < segs; j++) {
      const jNext = (j + 1) % segs;
      g.indices.push(topCenter, base + segs + j, base + segs + jNext);
    }
  }
}

export function createRailsVisual(scene: Scene, rails: readonly Rail[]): RailsVisual {
  const geom: GeomBuilder = { positions: [], normals: [], indices: [], colors: [] };

  const barColor: readonly [number, number, number] = [0.92, 0.91, 0.89];
  const postColor: readonly [number, number, number] = [0.11, 0.115, 0.125];
  const flangeColor: readonly [number, number, number] = [0.17, 0.175, 0.19];
  const coralColor: readonly [number, number, number] = palette.robotAccent;

  for (const rail of rails) {
    // Gleaming main grind tube (8 radial segments keeps total triangles very light).
    addTube(geom, rail.samples, rail.radius, 8, barColor);

    // Coral accent end-collars so rail entries/exits pop visually from a distance.
    const samples = rail.samples;
    if (samples.length >= 2) {
      const a0 = samples[0]!;
      const a1 = {
        x: a0.x + a0.tx * 0.24,
        y: a0.y + a0.ty * 0.24,
        z: a0.z + a0.tz * 0.24,
        tx: a0.tx,
        ty: a0.ty,
        tz: a0.tz,
      };
      addTube(geom, [a0, a1], rail.radius * 1.24, 8, coralColor);

      const b1 = samples[samples.length - 1]!;
      const b0 = {
        x: b1.x - b1.tx * 0.24,
        y: b1.y - b1.ty * 0.24,
        z: b1.z - b1.tz * 0.24,
        tx: b1.tx,
        ty: b1.ty,
        tz: b1.tz,
      };
      addTube(geom, [b0, b1], rail.radius * 1.24, 8, coralColor);
    }

    // Stanchion posts + circular floor mounting flanges.
    for (const idx of rail.supportIndices) {
      const sp = samples[idx]!;
      addVerticalCylinder(geom, sp.x, sp.z, 0.03, sp.y - rail.radius * 0.4, 0.034, 0.032, 7, postColor);
      addVerticalCylinder(geom, sp.x, sp.z, 0.0, 0.035, 0.12, 0.095, 8, flangeColor);
    }
  }

  const mesh = new Mesh("grindRails", scene);
  const vd = new VertexData();
  vd.positions = geom.positions;
  vd.normals = geom.normals;
  vd.indices = geom.indices;
  vd.colors = geom.colors ?? null;
  vd.applyToMesh(mesh);
  mesh.isPickable = false;
  mesh.receiveShadows = true;

  const mat = new PBRMaterial("grindRailMat", scene);
  mat.albedoColor = new Color3(1, 1, 1);
  mat.metallic = 0.78;
  mat.roughness = 0.2;
  mat.environmentIntensity = 1.15;
  mat.freeze();
  mesh.material = mat;

  return {
    mesh,
    dispose() {
      mesh.dispose();
      mat.dispose();
    },
  };
}
