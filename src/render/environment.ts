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
import { floor, lighting, palette, shadows, type QualityTier } from "../config/graphics.ts";
import { createSky } from "./sky.ts";

const c3 = (a: readonly number[]) => new Color3(a[0], a[1], a[2]);
const toSrgb = (v: number) => Math.round(Math.pow(Math.min(1, Math.max(0, v)), 1 / 2.2) * 255);
const css = (a: readonly number[]) => `rgb(${toSrgb(a[0]!)},${toSrgb(a[1]!)},${toSrgb(a[2]!)})`;

/** Tile size of the ground texture in metres. The ground mesh snaps to it so the grid never swims. */
const TILE = floor.tileSize;
const GROUND_SIZE = 640;

export interface Environment {
  sun: DirectionalLight;
  hemi: HemisphericLight;
  shadowGen: ShadowGenerator;
  sky: Mesh;
  ground: Mesh;
  blob: Mesh;
  environmentTexture: BaseTexture | null;
  /** Re-centre the world around the player (endless plane, shadow frustum, contact blob) and advance sky time. */
  follow(x: number, y: number, z: number, groundY: number, dt?: number): void;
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
  const skyObj = createSky(scene, toSun, lighting.exposure, quality);
  const sky = skyObj.mesh;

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

  // --- Shadows: tight frustum around the player, PCF filtering ---
  // Not PCSS (contact hardening): its rotated sample pattern left visible speckle/dither
  // in the penumbra (on the shoes and in their reflection). PCF is smooth and crisper.
  const size = shadows.mapSize[quality];
  const shadowGen = new ShadowGenerator(size, sun, true);
  shadowGen.usePercentageCloserFiltering = true;
  shadowGen.filteringQuality = quality === "low" ? ShadowGenerator.QUALITY_LOW : ShadowGenerator.QUALITY_HIGH;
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
  const grid = makeGridTextures(scene);
  gmat.albedoTexture = grid.albedo;
  // Roughness (G) and metalness (B) per texel: polished tiles, mirror-like metal strips.
  gmat.metallicTexture = grid.surface;
  gmat.useRoughnessFromMetallicTextureAlpha = false;
  gmat.useRoughnessFromMetallicTextureGreen = true;
  gmat.useMetallnessFromMetallicTextureBlue = true;
  gmat.metallic = 1;
  gmat.roughness = 1;
  gmat.metallicF0Factor = floor.reflectanceFactor;
  gmat.emissiveTexture = grid.glow;
  gmat.emissiveColor = new Color3(1, 1, 1);
  gmat.environmentIntensity = floor.environmentIntensity;
  // Two-layer finish: glossy base (soft reflection) + clear lacquer coat (sharp mirror).
  gmat.clearCoat.isEnabled = true;
  gmat.clearCoat.intensity = floor.coat.intensity;
  gmat.clearCoat.roughness = floor.coat.roughness;
  gmat.clearCoat.indexOfRefraction = floor.coat.indexOfRefraction;
  // Clear coat only on the tiles: the grid lines stay matte (inverse reflectivity).
  gmat.clearCoat.texture = grid.coat;
  // Bump: raised rounded beads along the grid lines.
  gmat.bumpTexture = grid.normal;
  gmat.bumpTexture.level = floor.bump;
  gmat.maxSimultaneousLights = 2;
  ground.material = gmat;
  ground.receiveShadows = true;
  ground.isPickable = false;
  ground.alwaysSelectAsActiveMesh = true;
  for (const t of [grid.albedo, grid.surface, grid.glow, grid.coat, grid.normal]) t.uScale = t.vScale = GROUND_SIZE / TILE;

  // --- Contact shadow blob: grounds the character even where the shadow map is soft ---
  const blob = CreatePlane("contactBlob", { size: 1.25 }, scene);
  blob.rotation.x = Math.PI / 2;
  const bmat = new PBRMaterial("blobMat", scene);
  bmat.unlit = true;
  bmat.albedoColor = new Color3(floor.blobColor[0], floor.blobColor[1], floor.blobColor[2]);
  bmat.opacityTexture = makeBlobTexture(scene);
  bmat.alpha = floor.blobOpacity;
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
    follow(x, y, z, groundY, dt = 0) {
      if (dt > 0) skyObj.update(dt);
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
      bmat.alpha = floor.blobOpacity * k * k;
    },
    addShadowCaster(mesh) {
      shadowGen.addShadowCaster(mesh, false);
    },
  };
}

/**
 * Floor textures for one tile (4 m): minor lines every metre, a major line on the tile edge.
 * Two maps share the same layout so the shiny strips line up exactly:
 *  - albedo: warm floor colour, champagne-metal strips
 *  - surface: G = roughness, B = metalness (read linearly by the PBR shader)
 */
function makeGridTextures(scene: Scene): { albedo: DynamicTexture; surface: DynamicTexture; glow: DynamicTexture; coat: DynamicTexture; normal: DynamicTexture } {
  const px = 512;
  const draw = (name: string, base: string, line: string) => {
    const tex = new DynamicTexture(name, { width: px, height: px }, scene, true, Texture.TRILINEAR_SAMPLINGMODE);
    const ctx = tex.getContext() as CanvasRenderingContext2D;
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, px, px);
    ctx.fillStyle = line;
    const minor = floor.minorLineWidth;
    const major = floor.majorLineWidth;
    for (let i = 1; i < 4; i++) {
      const p = Math.round((i * px) / 4 - minor / 2);
      ctx.fillRect(p, 0, minor, px);
      ctx.fillRect(0, p, px, minor);
    }
    // Major line straddles the tile edge (half on each side) so it tiles seamlessly.
    const h = major / 2;
    ctx.fillRect(0, 0, h, px);
    ctx.fillRect(px - h, 0, h, px);
    ctx.fillRect(0, 0, px, h);
    ctx.fillRect(0, px - h, px, h);
    tex.update(true);
    tex.wrapU = tex.wrapV = Texture.WRAP_ADDRESSMODE;
    tex.anisotropicFilteringLevel = 16;
    return tex;
  };
  const byte = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255);
  const albedo = draw("floorAlbedo", css(palette.ground), css(floor.lineColor));
  const surface = draw(
    "floorSurface",
    `rgb(0,${byte(floor.tileRoughness)},${byte(floor.tileMetallic)})`,
    `rgb(0,${byte(floor.lineRoughness)},${byte(floor.lineMetallic)})`,
  );
  surface.gammaSpace = false;
  const glow = draw("floorGlow", "rgb(0,0,0)", css(floor.lineGlow));
  // Clear coat mask: R = coat intensity (tiles 1, lines 0).
  const coat = draw("floorCoat", "rgb(255,255,255)", "rgb(0,0,0)");
  coat.gammaSpace = false;
  const normal = makeFloorNormal(scene, px);
  return { albedo, surface, glow, coat, normal };
}

/**
 * Tangent-space normal map for one tile, generated from a height field:
 * a raised, rounded bead under each grid line; the tiles are flat.
 */
function makeFloorNormal(scene: Scene, px: number): DynamicTexture {
  const tex = new DynamicTexture("floorNormal", { width: px, height: px }, scene, true, Texture.TRILINEAR_SAMPLINGMODE);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  const lineCentres = [0, px / 4, px / 2, (3 * px) / 4, px];
  const groove = (c: number) => {
    let g = 0;
    for (const lc of lineCentres) {
      const half = (lc === 0 || lc === px ? floor.majorLineWidth : floor.minorLineWidth) / 2 + 1.5;
      const d = Math.abs(c - lc);
      if (d < half) g = Math.max(g, Math.cos((d / half) * Math.PI * 0.5));
    }
    return g;
  };
  const groove1D = new Float32Array(px);
  for (let i = 0; i < px; i++) groove1D[i] = groove(i);
  const height = new Float32Array(px * px);
  for (let y = 0; y < px; y++) {
    const gy = groove1D[y]!;
    const row = y * px;
    for (let x = 0; x < px; x++) {
      height[row + x] = Math.max(groove1D[x]!, gy) * floor.lineHeight;
    }
  }
  const img = ctx.createImageData(px, px);
  const hAt = (x: number, y: number) => height[(((y + px) % px) * px + ((x + px) % px))]!;
  for (let y = 0; y < px; y++) {
    for (let x = 0; x < px; x++) {
      const dx = hAt(x + 1, y) - hAt(x - 1, y);
      const dy = hAt(x, y + 1) - hAt(x, y - 1);
      let nx = -dx;
      let ny = -dy;
      let nz = 2;
      const l = Math.hypot(nx, ny, nz);
      nx /= l;
      ny /= l;
      nz /= l;
      const i = (y * px + x) * 4;
      img.data[i] = Math.round((nx * 0.5 + 0.5) * 255);
      img.data[i + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      img.data[i + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  tex.update(false);
  tex.gammaSpace = false;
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
