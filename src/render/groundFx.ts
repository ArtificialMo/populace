import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import "@babylonjs/core/Meshes/thinInstanceMesh";
import type { Scene } from "@babylonjs/core/scene";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Camera } from "@babylonjs/core/Cameras/camera";
import { createDustMaterial } from "./dustVolume.ts";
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
  let printNext = 0;

  // ---------- Dust: volumetric puffs (ray-marched, sun-lit) + their soft floor shadows ----------
  const sun = sunDirection().normalize();
  const dustMat = createDustMaterial(scene, sun, G.dust.lit, G.dust.shade, G.dust.density);
  const dustMesh = CreatePlane("dust", { size: 1 }, scene);
  dustMesh.material = dustMat;
  // Shadows of the puffs on the floor: soft blobs projected along the sun direction.
  const shadowTex = new DynamicTexture("dustShadowTex", { width: 64, height: 64 }, scene, true);
  {
    const ctx = shadowTex.getContext() as CanvasRenderingContext2D;
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.55, "rgba(255,255,255,0.45)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    shadowTex.hasAlpha = true;
    shadowTex.update(false);
  }
  const shadowMat = new PBRMaterial("dustShadowMat", scene);
  shadowMat.unlit = true;
  shadowMat.albedoColor = new Color3(1, 1, 1);
  shadowMat.albedoTexture = shadowTex;
  shadowMat.opacityTexture = shadowTex;
  shadowMat.disableDepthWrite = true;
  shadowMat.zOffset = -1;
  const shadowMesh = CreatePlane("dustShadows", { size: 1 }, scene);
  shadowMesh.rotation.x = Math.PI / 2;
  shadowMesh.bakeCurrentTransformIntoVertices();
  shadowMesh.material = shadowMat;
  shadowMesh.isPickable = false;
  shadowMesh.alwaysSelectAsActiveMesh = true;
  dustMesh.isPickable = false;
  dustMesh.alwaysSelectAsActiveMesh = true;
  const D = G.dust.max;
  const dustMatrices = new Float32Array(16 * D);
  const dustColors = new Float32Array(4 * D);
  const dust = Array.from({ length: D }, () => ({ p: new Vector3(), v: new Vector3(), age: 1e9, life: 1, size: 0.1, grow: 0.3, seed: [0, 0, 0] as [number, number, number] }));
  dustMesh.thinInstanceSetBuffer("matrix", dustMatrices, 16, false);
  dustMesh.thinInstanceSetBuffer("color", dustColors, 4, false);
  const shadowMatrices = new Float32Array(16 * D);
  const shadowColors = new Float32Array(4 * D);
  shadowMesh.thinInstanceSetBuffer("matrix", shadowMatrices, 16, false);
  shadowMesh.thinInstanceSetBuffer("color", shadowColors, 4, false);
  let dustNext = 0;
  const order = Array.from({ length: D }, (_, i) => i);
  const puff = (x: number, z: number, vx: number, vz: number, vy: number, size: number) => {
    const d = dust[dustNext]!;
    dustNext = (dustNext + 1) % D;
    d.p.set(x, 0.03, z);
    d.v.set(vx, vy, vz);
    d.age = 0;
    d.life = G.dust.life * (0.7 + rand() * 0.6);
    d.size = size;
    // Smoke billows: puffs grow 3-4x so neighbours overlap and merge into one body.
    d.grow = size * (1.4 + rand() * 0.9);
    d.seed = [rand(), rand(), rand()];
  };

  // ---------- Wind ----------
  const wind = { x: 0, z: 0, gust: 0 };
  let time = 0;
  let gustT = 0;
  let gustDur = 0;
  let gustStrength = 0;
  let nextGust = 2 + rand() * 4;
  const windDir = G.wind.direction;

  return {
    stats: () => ({ prints: Array.from(printAge).filter((a) => a < G.footprints.life).length }),
    wind,
    step(leg, weight, run) {
      const foot = feet[leg]!;
      foot.computeWorldMatrix(true);
      const fp = foot.getAbsolutePosition();
      const i = printNext;
      printNext = (printNext + 1) % P;
      printAge[i] = 0;
      printScale[i] = 0.85 + 0.3 * weight;
      Matrix.ComposeToRef(new Vector3(printScale[i]!, 1, printScale[i]!), Quaternion.RotationYawPitchRollToRef(robot.rotation.y, 0, 0, tmpQ), new Vector3(fp.x, 0.002, fp.z), tmpM);
      tmpM.copyToArray(printMatrices, i * 16);
      // Running: a little dust trail kicked backward and up from the pushing-off foot.
      if (run > G.dust.trailRun) {
        const back = robot.rotation.y + Math.PI;
        const n = 2 + Math.round(rand() * 2 * run);
        for (let k = 0; k < n; k++) {
          const a = back + (rand() - 0.5) * 0.9;
          const sp = (0.2 + rand() * 0.35) * run;
          puff(fp.x, fp.z, Math.cos(a) * sp, Math.sin(a) * sp, 0.08 + rand() * 0.15, 0.09 + rand() * 0.05 * run);
        }
      } else if (weight > 0.75) puff(fp.x, fp.z, (rand() - 0.5) * 0.2, (rand() - 0.5) * 0.2, 0.15, 0.08);
    },
    land(impact) {
      const k = Math.min(1, impact / 10);
      // Every landing disperses differently: count, spread, speed, a lopsided bias, per-puff jitter.
      const n = Math.round((6 + 6 * k) * (0.75 + rand() * 0.5));
      const spread = 0.7 + rand() * 0.6;
      const biasA = rand() * Math.PI * 2;
      const bias = rand() * 0.6;
      const phase = rand() * Math.PI * 2;
      for (let i = 0; i < n; i++) {
        const a = phase + (i / n) * Math.PI * 2 + (rand() - 0.5) * 0.9;
        const lop = 1 + bias * Math.cos(a - biasA);
        const sp = (0.3 + 0.8 * k) * spread * lop * (0.55 + rand() * 0.6);
        const r0 = 0.08 + rand() * 0.08;
        puff(robot.position.x + Math.cos(a) * r0, robot.position.z + Math.sin(a) * r0, Math.cos(a) * sp, Math.sin(a) * sp, 0.1 + rand() * 0.25, (0.13 + 0.08 * k) * (0.75 + rand() * 0.5));
      }
    },
    update(dt) {
      if (dt <= 0) return;
      dt = Math.min(dt, 1 / 30);
      time += dt;

      // ---- Wind: steady breeze + occasional gusts, swirling a little ----
      nextGust -= dt;
      if (nextGust <= 0 && gustT <= 0) {
        gustDur = 1.2 + rand() * 2;
        gustT = gustDur;
        gustStrength = G.wind.gust * (0.5 + rand() * 0.8);
        nextGust = G.wind.gustEvery[0] + rand() * (G.wind.gustEvery[1] - G.wind.gustEvery[0]);
      }
      let gust = 0;
      if (gustT > 0) {
        gustT -= dt;
        const u = 1 - gustT / gustDur;
        gust = Math.sin(Math.PI * u) * gustStrength;
      }
      const swirl = Math.sin(time * 0.31) * 0.35 + Math.sin(time * 0.13 + 1) * 0.2;
      const dirA = windDir + swirl;
      const speed = G.wind.breeze + gust;
      wind.x = Math.cos(dirA) * speed;
      wind.z = Math.sin(dirA) * speed;
      wind.gust = gust / Math.max(G.wind.gust, 1e-3);

      // ---- Footprints: fade ----
      for (let i = 0; i < P; i++) {
        printAge[i] = printAge[i]! + dt;
        const a = Math.max(0, 1 - printAge[i]! / G.footprints.life) * G.footprints.opacity;
        // Light dusty scuff: reads on the dark lacquered floor.
        const c = G.footprints.color;
        printColors.set([c[0], c[1], c[2], a], i * 4);
      }
      printMesh.thinInstanceBufferUpdated("color");

      // ---- Dust: drift with wind, rise, grow, fade (the shader faces it to the camera) ----
      for (const d of dust) d.age += dt;
      // Draw back to front (sorted per frame) so overlapping puffs never pop in front of each other.
      const cam = camera.globalPosition;
      order.sort((ia, ib) => Vector3.DistanceSquared(dust[ib]!.p, cam) - Vector3.DistanceSquared(dust[ia]!.p, cam));
      for (let slot = 0; slot < D; slot++) {
        const i = slot;
        const d = dust[order[slot]!]!;
        const u = d.age / d.life;
        if (u >= 1) {
          Matrix.ScalingToRef(0, 0, 0, tmpM);
          tmpM.copyToArray(dustMatrices, i * 16);
          tmpM.copyToArray(shadowMatrices, i * 16);
          dustColors[i * 4 + 3] = 0;
          shadowColors[i * 4 + 3] = 0;
          continue;
        }
        d.v.x += (wind.x * 0.6 - d.v.x) * dt * 1.5;
        d.v.z += (wind.z * 0.6 - d.v.z) * dt * 1.5;
        d.v.y *= 1 - Math.min(1, 2 * dt);
        d.p.addInPlace(d.v.scale(dt));
        const s = d.size + d.grow * Math.sqrt(u);
        // Puff radius s/2: keep the whole sphere above the floor so the floor never cuts it.
        if (d.p.y < s * 0.5 + 0.005) d.p.y = s * 0.5 + 0.005;
        // No opacity fade: the shader condenses and erodes the smoke with age.
        const fade = 1;
        // Matrix = centre + uniform scale (radius); colour = seed + opacity.
        Matrix.ScalingToRef(s * 0.5, s * 0.5, s * 0.5, tmpM);
        tmpM.setTranslationFromFloats(d.p.x, d.p.y, d.p.z);
        tmpM.copyToArray(dustMatrices, i * 16);
        dustColors.set([d.seed[0], d.seed[1], u, G.dust.opacity * fade], i * 4);
        // Shadow: where the sun ray through the puff hits the floor; softer and wider when higher.
        const sx = d.p.x - (sun.x * d.p.y) / sun.y;
        const sz = d.p.z - (sun.z * d.p.y) / sun.y;
        const ss = s * (1.1 + d.p.y * 1.5);
        Matrix.ScalingToRef(ss, 1, ss, tmpM);
        tmpM.setTranslationFromFloats(sx, 0.003, sz);
        tmpM.copyToArray(shadowMatrices, i * 16);
        shadowColors.set([0, 0, 0, (G.dust.shadow * fade * Math.pow(1 - u, 1.5)) / (1 + d.p.y * 3)], i * 4);
      }
      dustMesh.thinInstanceBufferUpdated("matrix");
      dustMesh.thinInstanceBufferUpdated("color");
      shadowMesh.thinInstanceBufferUpdated("matrix");
      shadowMesh.thinInstanceBufferUpdated("color");
    },
  };
}
