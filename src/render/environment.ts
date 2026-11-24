import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import "@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { ReflectionProbe } from "@babylonjs/core/Probes/reflectionProbe";
import "@babylonjs/core/Probes/reflectionProbe";
import { RenderTargetTexture } from "@babylonjs/core/Materials/Textures/renderTargetTexture";
import { ImageProcessingConfiguration } from "@babylonjs/core/Materials/imageProcessingConfiguration";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { Color3, Color4, Vector3 } from "@babylonjs/core/Maths/math";
import { Scene } from "@babylonjs/core/scene";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { BaseTexture } from "@babylonjs/core/Materials/Textures/baseTexture";
import { lighting, palette, shadows, type QualityTier } from "../config/graphics.ts";
import { createSky } from "./sky.ts";

const c3 = (a: readonly number[]) => new Color3(a[0], a[1], a[2]);
const toSrgb = (v: number) => Math.round(Math.pow(Math.min(1, Math.max(0, v)), 1 / 2.2) * 255);
const css = (a: readonly number[]) => `rgb(${toSrgb(a[0]!)},${toSrgb(a[1]!)},${toSrgb(a[2]!)})`;

/** Tile size of the ground texture in metres. The ground mesh snaps to it so the grid never swims. */
const TILE = 4;
const GROUND_SIZE = 640;

export interface Environment {
  sun: DirectionalLight;
  hemi: HemisphericLight;
  shadowGen: ShadowGenerator;
  sky: Mesh;
  ground: Mesh;
  blob: Mesh;
  environmentTexture: BaseTexture | null;
  /** Re-centre the world around the player (endless plane, shadow frustum, contact blob). */
  follow(x: number, y: number, z: number, groundY: number): void;
  addShadowCaster(mesh: AbstractMesh): void;
}

export function sunDirection(): Vector3 {
  const el = lighting.sunElevation;
  const az = lighting.sunAzimuth;
  return new Vector3(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az));
}

export function createEnvironment(scene: Scene, quality: QualityTier): Environment {
  const fog = c3(palette.fog);
  scene.clearColor = new Color4(fog.r, fog.g, fog.b, 1);
  scene.fogMode = Scene.FOGMODE_EXP2;
  scene.fogDensity = lighting.fogDensity;
  // Babylon's PBR shaders convert fogColor from gamma to linear; pass the gamma-encoded value so the
  // linear fog equals the sky shader's linear horizon colour exactly (seamless vanishing line).
  scene.fogColor = fog.toGammaSpace();

  const ip = scene.imageProcessingConfiguration;
  ip.toneMappingEnabled = true;
  ip.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_KHR_PBR_NEUTRAL;
  ip.exposure = lighting.exposure;
  ip.contrast = lighting.contrast;

  const toSun = sunDirection();
  const sky = createSky(scene, toSun, lighting.exposure);

  // --- Lights ---
  const sun = new DirectionalLight("sun", toSun.scale(-1), scene);
  sun.diffuse = c3(palette.sunColor);
  sun.specular = c3(palette.sunColor);
  sun.intensity = lighting.sunIntensity;
  sun.autoUpdateExtends = false;
  sun.autoCalcShadowZBounds = false;
  const hs = shadows.frustumHalfSize;
  sun.orthoLeft = -hs;
  sun.orthoRight = hs;
  sun.orthoTop = hs;
  sun.orthoBottom = -hs;
  sun.shadowMinZ = 0.5;
  sun.shadowMaxZ = 60;

  const hemi = new HemisphericLight("hemi", new Vector3(0, 1, 0), scene);
  hemi.diffuse = c3(palette.hemiSky);
  hemi.groundColor = c3(palette.hemiGround);
  hemi.specular = Color3.Black();
  hemi.intensity = lighting.hemiIntensity;

  // --- Shadows: tight frustum around the player, contact-hardening (PCSS) for soft penumbrae ---
  const size = shadows.mapSize[quality];
  const shadowGen = new ShadowGenerator(size, sun, true);
  if (quality === "low") {
    shadowGen.usePercentageCloserFiltering = true;
    shadowGen.filteringQuality = ShadowGenerator.QUALITY_LOW;
  } else {
    shadowGen.useContactHardeningShadow = true;
    shadowGen.contactHardeningLightSizeUVRatio = shadows.contactHardeningLightSizeUVRatio;
    shadowGen.filteringQuality = quality === "high" ? ShadowGenerator.QUALITY_HIGH : ShadowGenerator.QUALITY_MEDIUM;
  }
  shadowGen.bias = shadows.bias;
  shadowGen.normalBias = shadows.normalBias;
  shadowGen.setDarkness(shadows.darkness);
  shadowGen.transparencyShadow = false;
  const shadowMap = shadowGen.getShadowMap();
  if (shadowMap) shadowMap.refreshRate = RenderTargetTexture.REFRESHRATE_RENDER_ONEVERYFRAME;

  // --- Environment reflections: render the sky once into a cube map (zero download) ---
  let environmentTexture: BaseTexture | null = null;
  const probe = new ReflectionProbe("skyProbe", quality === "low" ? 64 : 128, scene, true, true);
  probe.renderList?.push(sky);
  probe.refreshRate = RenderTargetTexture.REFRESHRATE_RENDER_ONCE;
  probe.position = new Vector3(0, 1, 0);
  environmentTexture = probe.cubeTexture;
  scene.environmentTexture = environmentTexture;
  scene.environmentIntensity = 0.55;

  // --- Ground: endless plane = large snapped tile + fog that matches the sky horizon ---
  const ground = CreateGround("ground", { width: GROUND_SIZE, height: GROUND_SIZE, subdivisions: 1 }, scene);
  const gmat = new PBRMaterial("groundMat", scene);
  gmat.albedoTexture = makeGridTexture(scene);
  gmat.metallic = 0;
  gmat.roughness = 0.92;
  gmat.environmentIntensity = 0.35;
  gmat.specularIntensity = 0.4;
  gmat.maxSimultaneousLights = 2;
  ground.material = gmat;
  ground.receiveShadows = true;
  ground.isPickable = false;
  ground.alwaysSelectAsActiveMesh = true;
  const tex = gmat.albedoTexture as Texture;
  tex.uScale = tex.vScale = GROUND_SIZE / TILE;

  // --- Contact shadow blob: grounds the character even where the shadow map is soft ---
  const blob = CreatePlane("contactBlob", { size: 1.25 }, scene);
  blob.rotation.x = Math.PI / 2;
  const bmat = new PBRMaterial("blobMat", scene);
  bmat.unlit = true;
  bmat.albedoColor = new Color3(0.12, 0.09, 0.07);
  bmat.opacityTexture = makeBlobTexture(scene);
  bmat.alpha = 0.55;
  bmat.disableDepthWrite = true;
  bmat.backFaceCulling = true;
  blob.material = bmat;
  blob.isPickable = false;
  blob.applyFog = false;

  const lightRight = new Vector3();
  const lightUp = new Vector3();
  const dir = sun.direction.normalizeToNew();
  Vector3.CrossToRef(Vector3.Up(), dir, lightRight);
  lightRight.normalize();
  Vector3.CrossToRef(dir, lightRight, lightUp);
  const texel = (hs * 2) / size;

  return {
    sun,
    hemi,
    shadowGen,
    sky,
    ground,
    blob,
    environmentTexture,
    follow(x, y, z, groundY) {
      // Snap the ground to whole tiles so the texture appears world-fixed.
      ground.position.x = Math.round(x / TILE) * TILE;
      ground.position.z = Math.round(z / TILE) * TILE;
      ground.position.y = groundY;
      // Shadow frustum centre snapped to shadow-map texels in light space (no shimmering).
      const cx = x, cy = groundY + 0.6, cz = z;
      const r = cx * lightRight.x + cy * lightRight.y + cz * lightRight.z;
      const u = cx * lightUp.x + cy * lightUp.y + cz * lightUp.z;
      const dr = Math.round(r / texel) * texel - r;
      const du = Math.round(u / texel) * texel - u;
      sun.position.set(
        cx + lightRight.x * dr + lightUp.x * du - dir.x * 25,
        cy + lightRight.y * dr + lightUp.y * du - dir.y * 25,
        cz + lightRight.z * dr + lightUp.z * du - dir.z * 25,
      );
      // Contact blob shrinks and fades with height.
      const h = Math.max(0, y - groundY);
      const k = 1 / (1 + h * 1.4);
      blob.position.set(x, groundY + 0.003, z);
      blob.scaling.setAll(0.6 + 0.4 * k);
      bmat.alpha = 0.55 * k * k;
    },
    addShadowCaster(mesh) {
      shadowGen.addShadowCaster(mesh, false);
    },
  };
}

function makeGridTexture(scene: Scene): DynamicTexture {
  const px = 512; // 4 m tile → 128 px per metre
  const tex = new DynamicTexture("groundGrid", { width: px, height: px }, scene, true, Texture.TRILINEAR_SAMPLINGMODE);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  ctx.fillStyle = css(palette.ground);
  ctx.fillRect(0, 0, px, px);
  const line = css(palette.groundLine);
  // Minor lines every metre, major line on the tile edge. Drawn soft for clean mip levels.
  ctx.strokeStyle = line;
  ctx.globalAlpha = 0.07;
  ctx.lineWidth = 2;
  for (let i = 1; i < 4; i++) {
    const p = (i * px) / 4;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, px);
    ctx.moveTo(0, p);
    ctx.lineTo(px, p);
    ctx.stroke();
  }
  ctx.globalAlpha = 0.15;
  ctx.lineWidth = 3;
  ctx.strokeRect(0, 0, px, px);
  ctx.globalAlpha = 1;
  tex.update(true);
  tex.wrapU = tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.anisotropicFilteringLevel = 16;
  return tex;
}

function makeBlobTexture(scene: Scene): DynamicTexture {
  const px = 128;
  const tex = new DynamicTexture("blob", { width: px, height: px }, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  const g = ctx.createRadialGradient(px / 2, px / 2, 0, px / 2, px / 2, px / 2);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.35, "rgba(255,255,255,0.55)");
  g.addColorStop(0.7, "rgba(255,255,255,0.12)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.clearRect(0, 0, px, px);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, px, px);
  tex.hasAlpha = true;
  tex.getAlphaFromRGB = false;
  tex.update(false);
  return tex;
}
