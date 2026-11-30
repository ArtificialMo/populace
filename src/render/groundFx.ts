import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import "@babylonjs/core/Meshes/thinInstanceMesh";
import type { Scene } from "@babylonjs/core/scene";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Camera } from "@babylonjs/core/Cameras/camera";
import { createDustMaterial, createDustShadowMaterial } from "./dustMaterial.ts";
import { sunDirection } from "./environment.ts";
import { groundFx as GFX, wind as WIND, type QualityTier } from "../config/graphics.ts";
import { rng } from "../core/math.ts";

/**
 * GROUND EFFECTS, each one draw call (thin instances, matrices updated in place):
 *  - Footprints: soft sole-shaped marks left on each heel strike, fading out.
 *  - Dust: puffs on landing (ring), on skids and on heavy steps; rise, grow and fade.
 * Dust drifts with the shared wind (also used by the ambient sound).
 */

export interface GroundFx {
  /** Debug: live footprints. */
  readonly stats: () => { prints: number };
  /** The dust puff mesh (thin instances; only live puffs are drawn). */
  readonly dustMesh: import("@babylonjs/core/Meshes/mesh").Mesh;
  step(leg: number, weight: number, run: number): void;
  land(impact: number): void;
  update(dt: number): void;
  /** Current wind (m/s, horizontal) for sound and other effects. */
  readonly wind: { x: number; z: number; gust: number };
}

export function createGroundFx(scene: Scene, camera: Camera, robot: TransformNode, feet: [TransformNode, TransformNode], quality: QualityTier): GroundFx {
  void quality;
  const G = { ...GFX, wind: WIND };
  const rand = rng(1234);
  const tmpM = new Matrix();
  const tmpQ = new Quaternion();
  const tmpV = new Vector3();
  const tmpPos = new Vector3();

  // ---------- Footprints ----------
  const printTex = new DynamicTexture("footprintTex", { width: 64, height: 96 }, scene, true);
  {
    const ctx = printTex.getContext() as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, 64, 96);
    const g = ctx.createRadialGradient(32, 40, 4, 32, 48, 40);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.7, "rgba(255,255,255,0.6)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(32, 48, 22, 40, 0, 0, Math.PI * 2);
    ctx.fill();
    printTex.hasAlpha = true;
    printTex.update(false);
  }
  // Unlit PBR (its shaders are already loaded; StandardMaterial would add ~20 KB of shaders).
  const printMat = new PBRMaterial("footprintMat", scene);
  printMat.unlit = true;
  printMat.albedoColor = new Color3(1, 1, 1);
  printMat.albedoTexture = printTex;
  printMat.opacityTexture = printTex;
  printMat.disableDepthWrite = true;
  printMat.zOffset = -2;
  const printMesh = CreatePlane("footprints", { width: 0.1, height: 0.17 }, scene);
  printMesh.rotation.x = Math.PI / 2;
  printMesh.bakeCurrentTransformIntoVertices();
  printMesh.material = printMat;
  printMesh.hasVertexAlpha = true;
  printMesh.isPickable = false;
  printMesh.applyFog = true;
  printMesh.alwaysSelectAsActiveMesh = true;
  const P = G.footprints.max;
  const printMatrices = new Float32Array(16 * P);
  const printColors = new Float32Array(4 * P);
  const printAge = new Float32Array(P).fill(1e9);
  const printScale = new Float32Array(P);
  printMesh.thinInstanceSetBuffer("matrix", printMatrices, 16, false);
  printMesh.thinInstanceSetBuffer("color", printColors, 4, false);
  printMesh.isVisible = false;
  let printNext = 0;
  let printsLive = false;

  // ---------- Dust ----------
  // Analytic Gaussian puffs with per-instance colour/alpha (see dustMaterial.ts).
  const dustMat = createDustMaterial(scene, sunDirection(), G.dust.light);
  const dustMesh = CreatePlane("dust", { size: 1 }, scene);
  dustMesh.material = dustMat;
  dustMesh.isPickable = false;
  dustMesh.alwaysSelectAsActiveMesh = true;
  const D = G.dust.max;
  const dustMatrices = new Float32Array(16 * D);
  // Soft blob shadows under the puffs.
  const shadowMesh = CreatePlane("dustShadows", { size: 1 }, scene);
  shadowMesh.material = createDustShadowMaterial(scene);
  shadowMesh.isPickable = false;
  shadowMesh.alwaysSelectAsActiveMesh = true;
  const shadowMatrices = new Float32Array(16 * D);
  const shadowColors = new Float32Array(4 * D);
  shadowMesh.thinInstanceSetBuffer("matrix", shadowMatrices, 16, false);
  shadowMesh.thinInstanceSetBuffer("color", shadowColors, 4, false);
  const dustColors = new Float32Array(4 * D);
  const dust = Array.from({ length: D }, () => ({ p: new Vector3(), v: new Vector3(), age: 1e9, life: 1, size: 0.1, grow: 0.3 }));
  dustMesh.thinInstanceSetBuffer("matrix", dustMatrices, 16, false);
  dustMesh.thinInstanceSetBuffer("color", dustColors, 4, false);
  let dustNext = 0;
  const puff = (x: number, z: number, vx: number, vz: number, vy: number, size: number) => {
    const d = dust[dustNext]!;
    dustNext = (dustNext + 1) % D;
    d.p.set(x, 0.03, z);
    d.v.set(vx, vy, vz);
    d.age = 0;
    d.life = G.dust.life * (0.7 + rand() * 0.6);
    // Every puff starts larger (softer, reads as dust rather than specks).
    d.size = size * G.dust.startScale;
    // Spread factor: the puff's area grows ~(1 + grow) times over its life.
    d.grow = 3 + rand() * 2.5;
  };

  // ---------- Wind (reserved for future ambient/particle coupling) ----------
  const wind = { x: 0, z: 0, gust: 0 };

  return {
    dustMesh,
    stats: () => ({ prints: Array.from(printAge).filter((a) => a < G.footprints.life).length }),
    wind,
    step(leg, weight, run) {
      const foot = feet[leg]!;
      foot.computeWorldMatrix(true);
      const fp = foot.getAbsolutePosition();
      const i = printNext;
      printNext = (printNext + 1) % P;
      printAge[i] = 0;
      const sc = 0.85 + 0.3 * weight;
      printScale[i] = sc;
      tmpV.set(sc, 1, sc);
      tmpPos.set(fp.x, 0.002, fp.z);
      Matrix.ComposeToRef(tmpV, Quaternion.RotationYawPitchRollToRef(robot.rotation.y, 0, 0, tmpQ), tmpPos, tmpM);
      tmpM.copyToArray(printMatrices, i * 16);
      printMesh.thinInstanceBufferUpdated("matrix");
      printsLive = true;
      // Running: a small trail of puffs kicked backward from the foot.
      if (run > G.dust.trailRun) {
        const back = robot.rotation.y + Math.PI;
        const n = 2 + Math.round(rand() * 2 * run);
        for (let k = 0; k < n; k++) {
          const a = back + (rand() - 0.5) * 0.9;
          const sp = (0.35 + rand() * 0.6) * run;
          puff(fp.x, fp.z, Math.sin(a) * sp, Math.cos(a) * sp, 0.12 + rand() * 0.25, 0.05 + rand() * 0.04 * run);
        }
      } else if (weight > 0.75) puff(fp.x, fp.z, (rand() - 0.5) * 0.2, (rand() - 0.5) * 0.2, 0.15, 0.08);
    },
    land(impact) {
      const k = Math.min(1, impact / 10);
      const n = Math.round(6 + 10 * k);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + rand() * 0.3;
        const sp = 0.6 + 1.4 * k * (0.6 + rand() * 0.4);
        puff(robot.position.x + Math.cos(a) * 0.12, robot.position.z + Math.sin(a) * 0.12, Math.cos(a) * sp, Math.sin(a) * sp, 0.25 + rand() * 0.3, 0.1 + 0.08 * k);
      }
    },
    update(dt) {
      if (dt <= 0) return;
      dt = Math.min(dt, 1 / 30);

      // ---- Footprints: fade (skip GPU upload & draw call when all prints have faded) ----
      if (printsLive) {
        let anyPrint = false;
        const pc = G.footprints.color;
        for (let i = 0; i < P; i++) {
          const age = printAge[i]! + dt;
          printAge[i] = age;
          const a = age < G.footprints.life ? (1 - age / G.footprints.life) * G.footprints.opacity : 0;
          if (a > 0) anyPrint = true;
          const o = i * 4;
          printColors[o] = pc[0];
          printColors[o + 1] = pc[1];
          printColors[o + 2] = pc[2];
          printColors[o + 3] = a;
        }
        printMesh.isVisible = anyPrint;
        printMesh.thinInstanceBufferUpdated("color");
        printsLive = anyPrint;
      }

      // ---- Dust: coast out, rise, grow, fade; billboard toward camera ----
      // Only live puffs are drawn: packed at the front, and the instance count follows.
      let live = 0;
      const dc = G.dust.color;
      for (let k = 0; k < D; k++) {
        const d = dust[k]!;
        d.age += dt;
        const u = d.age / d.life;
        if (u >= 1) continue;
        const i = live++;
        const drag = 1 - Math.min(1, 3 * dt);
        d.v.x *= drag;
        d.v.z *= drag;
        d.v.y = d.v.y * (1 - Math.min(1, 2 * dt)) + 0.05 * dt;
        d.p.x += d.v.x * dt;
        d.p.y += d.v.y * dt;
        d.p.z += d.v.z * dt;
        const s = d.size * Math.sqrt(1 + d.grow * u);
        if (d.p.y < s * 0.5 + 0.005) d.p.y = s * 0.5 + 0.005;
        Matrix.ScalingToRef(s, s, s, tmpM);
        tmpM.setTranslationFromFloats(d.p.x, d.p.y, d.p.z);
        tmpM.copyToArray(dustMatrices, i * 16);
        const thin = (d.size / s) * (d.size / s);
        const tail = 1 - Math.min(1, Math.max(0, (u - 0.6) / 0.4));
        const end = tail * tail * (3 - 2 * tail);
        const alpha = G.dust.opacity * thin * Math.min(1, u * 10) * end;
        const o = i * 4;
        dustColors[o] = dc[0];
        dustColors[o + 1] = dc[1];
        dustColors[o + 2] = dc[2];
        dustColors[o + 3] = alpha;
        Matrix.ScalingToRef(s * 1.15, s * 1.15, s * 1.15, tmpM);
        tmpM.setTranslationFromFloats(d.p.x, 0.003, d.p.z);
        tmpM.copyToArray(shadowMatrices, i * 16);
        shadowColors[o + 3] = (alpha * G.dust.shadow) / (1 + d.p.y * 4);
      }
      dustMesh.thinInstanceCount = live;
      shadowMesh.thinInstanceCount = live;
      shadowMesh.isVisible = live > 0;
      if (live > 0) {
        shadowMesh.thinInstanceBufferUpdated("matrix");
        shadowMesh.thinInstanceBufferUpdated("color");
      }
      // With 0 instances Babylon would draw the base quad itself.
      dustMesh.isVisible = live > 0;
      if (live > 0) {
        dustMesh.thinInstanceBufferUpdated("matrix");
        dustMesh.thinInstanceBufferUpdated("color");
      }
    },
  };
}
