import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import "@babylonjs/core/Meshes/thinInstanceMesh";
import type { Scene } from "@babylonjs/core/scene";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Camera } from "@babylonjs/core/Cameras/camera";
import { groundFx as GFX, wind as WIND, type QualityTier } from "../config/graphics.ts";
import { rng } from "../core/math.ts";

/**
 * GROUND EFFECTS, each one draw call (thin instances, matrices updated in place):
 *  - Footprints: soft sole-shaped marks left on each heel strike, fading out.
 *  - Dust: puffs on landing (ring), on skids and on heavy steps; rise, grow and fade.
 * Dust drifts with the shared wind (also used by the ambient sound).
 */

export interface GroundFx {
  /** The dust mesh (added as a shadow caster by the game). */
  readonly dustMesh: import("@babylonjs/core/Meshes/mesh").Mesh;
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

  // ---------- Dust: solid cartoon puffs as real geometry ----------
  // Each puff = a big sphere + a smaller overlapping one (thin instances of one low-poly sphere).
  // Real meshes write depth, normals and reflectivity like everything else, so they are fully
  // opaque (screen-space reflections never paint the floor over them), stable, and they cast
  // real sun shadows.
  const dustMesh = CreateSphere("dust", { diameter: 1, segments: 8 }, scene);
  const dustMat = new PBRMaterial("dustMat", scene);
  dustMat.albedoColor = new Color3(G.dust.color[0], G.dust.color[1], G.dust.color[2]);
  dustMat.metallic = 0;
  dustMat.roughness = 1;
  dustMat.environmentIntensity = 0.9;
  dustMat.maxSimultaneousLights = 2;
  dustMesh.material = dustMat;
  dustMesh.isPickable = false;
  dustMesh.isVisible = false;
  dustMesh.alwaysSelectAsActiveMesh = true;
  dustMesh.receiveShadows = true;
  const D = G.dust.max;
  const dustMatrices = new Float32Array(16 * D * 2);
  const dust = Array.from({ length: D }, () => ({ p: new Vector3(), v: new Vector3(), age: 1e9, life: 1, size: 0.1, grow: 0.3, off: new Vector3(), small: 0.6 }));
  dustMesh.thinInstanceSetBuffer("matrix", dustMatrices, 16, false);
  dustMesh.thinInstanceCount = 0;
  let dustNext = 0;
  const puff = (x: number, z: number, vx: number, vz: number, vy: number, size: number) => {
    const d = dust[dustNext]!;
    dustNext = (dustNext + 1) % D;
    d.p.set(x, 0.03, z);
    d.v.set(vx, vy, vz);
    d.age = 0;
    d.life = G.dust.life * (0.7 + rand() * 0.6);
    d.size = size;
    d.grow = size * (0.5 + rand() * 0.4);
    // Second, smaller blob: offset to one side and a little up.
    const a = rand() * Math.PI * 2;
    d.off.set(Math.cos(a) * 0.42, 0.1 + rand() * 0.15, Math.sin(a) * 0.42);
    d.small = 0.5 + rand() * 0.2;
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
      printScale[i] = 0.85 + 0.3 * weight;
      Matrix.ComposeToRef(new Vector3(printScale[i]!, 1, printScale[i]!), Quaternion.RotationYawPitchRollToRef(robot.rotation.y, 0, 0, tmpQ), new Vector3(fp.x, 0.002, fp.z), tmpM);
      tmpM.copyToArray(printMatrices, i * 16);
      // Running: a little dust trail kicked backward and up from the pushing-off foot.
      if (run > G.dust.trailRun) {
        const back = robot.rotation.y + Math.PI;
        // One solid puff per running step, kicked backward from the foot.
        const a = back + (rand() - 0.5) * 0.6;
        const sp = (0.15 + rand() * 0.25) * run;
        puff(fp.x, fp.z, Math.cos(a) * sp, Math.sin(a) * sp, 0.1 + rand() * 0.15, 0.09 + rand() * 0.04 * run);
      }
    },
    land(impact) {
      const k = Math.min(1, impact / 10);
      // A few big solid puffs around the feet; every landing is a little different.
      const n = 2 + Math.round(rand() * (1 + k));
      const phase = rand() * Math.PI * 2;
      for (let i = 0; i < n; i++) {
        const a = phase + (i / n) * Math.PI * 2 + (rand() - 0.5) * 1.2;
        const sp = (0.25 + 0.5 * k) * (0.6 + rand() * 0.6);
        const r0 = 0.1 + rand() * 0.06;
        puff(robot.position.x + Math.cos(a) * r0, robot.position.z + Math.sin(a) * r0, Math.cos(a) * sp, Math.sin(a) * sp, 0.05 + rand() * 0.15, (0.13 + 0.07 * k) * (0.8 + rand() * 0.4));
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

      // ---- Dust: drift, swell, then shrink to nothing as one solid piece ----
      // Only live puffs are drawn: they're packed at the front and the instance count follows.
      let live = 0;
      // Squash & stretch: a fast puff stretches along its travel direction, rounding out as it slows.
      const put = (slot: number, x: number, y: number, z: number, sx: number, sy: number, yaw: number, stretch: number) => {
        tmpV.set(sx * stretch, sy / Math.sqrt(stretch), sx / Math.sqrt(stretch));
        Quaternion.RotationYawPitchRollToRef(yaw, 0, 0, tmpQ);
        Matrix.ComposeToRef(tmpV, tmpQ, Vector3.ZeroReadOnly, tmpM);
        tmpM.setTranslationFromFloats(x, y, z);
        tmpM.copyToArray(dustMatrices, slot * 16);
      };
      for (let i = 0; i < D; i++) {
        const d = dust[i]!;
        d.age += dt;
        const u = d.age / d.life;
        if (u >= 1) continue;
        d.v.x += (wind.x * 0.4 - d.v.x) * dt * 2;
        d.v.z += (wind.z * 0.4 - d.v.z) * dt * 2;
        d.v.y *= 1 - Math.min(1, 2.5 * dt);
        d.p.addInPlace(d.v.scale(dt));
        // Pop in (springy overshoot), swell, then shrink smoothly away.
        const pop = u < 0.12 ? Math.sin((u / 0.12) * Math.PI * 0.5) * 1.08 : 1.08 - 0.08 * Math.min(1, (u - 0.12) / 0.1);
        const shrink = 1 - Math.pow(Math.max(0, (u - 0.3) / 0.7), 1.4);
        const s = (d.size + d.grow * Math.sqrt(u)) * pop * shrink;
        // Slightly squashed (cartoon); keep it resting on/above the floor.
        const r = s * 0.5;
        if (d.p.y < r * 0.85) d.p.y = r * 0.85;
        const hs = Math.hypot(d.v.x, d.v.z);
        const yaw = Math.atan2(d.v.z, d.v.x) * -1;
        const stretch = 1 + Math.min(0.45, hs * 0.35);
        put(live * 2, d.p.x, d.p.y, d.p.z, s, s * 0.85, yaw, stretch);
        const s2 = s * d.small;
        put(live * 2 + 1, d.p.x + d.off.x * s, Math.max(d.p.y + d.off.y * s, s2 * 0.45), d.p.z + d.off.z * s, s2, s2 * 0.88, yaw, 1 + (stretch - 1) * 0.6);
        live++;
      }
      dustMesh.thinInstanceCount = live * 2;
      // With 0 instances Babylon would draw the base sphere itself (a 1 m dome at the origin).
      dustMesh.isVisible = live > 0;
      if (live > 0) dustMesh.thinInstanceBufferUpdated("matrix");
    },
  };
}
