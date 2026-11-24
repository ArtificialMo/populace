import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import type { Scene } from "@babylonjs/core/scene";

/**
 * Procedural geometry for the robot: superellipsoids with analytic normals
 * give smooth "designer toy" forms (rounded cubes, pills, eggs) from a few
 * parameters, with no asset download and seamless shading.
 */

const spow = (v: number, e: number) => Math.sign(v) * Math.pow(Math.abs(v), e);

export interface SuperOptions {
  /** Half extents along x, y, z. */
  rx: number;
  ry: number;
  rz: number;
  /** Vertical squareness (1 = round, ->0 = boxy). */
  e1?: number;
  /** Horizontal squareness. */
  e2?: number;
  /** Taper: scales x/z by (1 + taper * y/ry). Negative = narrower at top. */
  taper?: number;
  /** Shift of the widest point: flattens the bottom (eggs). */
  bulge?: number;
  rings?: number;
  segments?: number;
  /** Only build the front half (z >= 0) – used for visors. */
  frontOnly?: boolean;
}

export function createSuperellipsoid(name: string, o: SuperOptions, scene: Scene): Mesh {
  const e1 = o.e1 ?? 1;
  const e2 = o.e2 ?? 1;
  const rings = o.rings ?? 28;
  const segs = o.segments ?? 40;
  const taper = o.taper ?? 0;
  const bulge = o.bulge ?? 0;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const thetaStart = o.frontOnly ? 0 : -Math.PI;
  const thetaSpan = o.frontOnly ? Math.PI : Math.PI * 2;

  for (let i = 0; i <= rings; i++) {
    const phi = -Math.PI / 2 + (i / rings) * Math.PI;
    const cp = Math.cos(phi);
    const sp = Math.sin(phi);
    for (let j = 0; j <= segs; j++) {
      const theta = thetaStart + (j / segs) * thetaSpan;
      const ct = Math.cos(theta);
      const st = Math.sin(theta);
      const ny0 = spow(sp, e1);
      let x = o.rx * spow(cp, e1) * spow(ct, e2);
      let y = o.ry * ny0;
      let z = o.rz * spow(cp, e1) * spow(st, e2);
      const k = 1 + taper * ny0 + bulge * (1 - ny0 * ny0) * -ny0;
      x *= k;
      z *= k;
      // Analytic normal of the (untapered) superellipsoid; taper is mild so this stays accurate.
      let nx = spow(cp, 2 - e1) * spow(ct, 2 - e2) / o.rx;
      let ny = spow(sp, 2 - e1) / o.ry;
      let nz = spow(cp, 2 - e1) * spow(st, 2 - e2) / o.rz;
      nx /= k;
      nz /= k;
      const nl = Math.hypot(nx, ny, nz) || 1;
      nx /= nl;
      ny /= nl;
      nz /= nl;
      if (i === 0) { nx = 0; ny = -1; nz = 0; }
      if (i === rings) { nx = 0; ny = 1; nz = 0; }
      // Babylon is left-handed with +Z forward; map theta so the "front" (theta=+90°) faces +Z.
      positions.push(x, y, z);
      normals.push(nx, ny, nz);
      uvs.push(j / segs, i / rings);
    }
  }
  const row = segs + 1;
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < segs; j++) {
      const a = i * row + j;
      const b = a + row;
      indices.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  const vd = new VertexData();
  vd.positions = positions;
  vd.normals = normals;
  vd.uvs = uvs;
  vd.indices = indices;
  const mesh = new Mesh(name, scene);
  vd.applyToMesh(mesh, false);
  return mesh;
}
