import { SSRRenderingPipeline } from "@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/ssrRenderingPipeline";
import "@babylonjs/core/PostProcesses/RenderPipeline/postProcessRenderPipelineManagerSceneComponent";
// The prepass renderer writes several targets at once; tree-shaking drops this WebGPU extension otherwise.
import "@babylonjs/core/Engines/WebGPU/Extensions/engine.multiRender";
import { Constants } from "@babylonjs/core/Engines/constants";
import type { Camera } from "@babylonjs/core/Cameras/camera";
import type { Scene } from "@babylonjs/core/scene";
import type { BaseTexture } from "@babylonjs/core/Materials/Textures/baseTexture";
import { reflections as R, type QualityTier } from "../config/graphics.ts";

/**
 * Screen-space reflections (Babylon SSR2, native WGSL). Reflects what is on screen
 * (the robot, mainly) in the glossy floor. Sky reflections come from the floor's own
 * image-based lighting, which stays consistent with the fogged horizon.
 *
 * Enabling post-processing moves rendering into an offscreen target, so MSAA is
 * configured on the pipeline instead of the canvas.
 */
export function createReflections(
  scene: Scene,
  camera: Camera,
  quality: QualityTier,
  environment: BaseTexture | null,
  msaaSamples: number,
): SSRRenderingPipeline {
  const ssr = new SSRRenderingPipeline("ssr", scene, [camera], false, Constants.TEXTURETYPE_UNSIGNED_BYTE);
  ssr.samples = msaaSamples;
  ssr.ssrDownsample = R.downsample[quality];
  ssr.maxSteps = R.maxSteps[quality];
  ssr.maxDistance = R.maxDistance;
  ssr.step = R.step[quality];
  // Refine hits with a binary search (sharper contact, fewer stair-step artefacts).
  ssr.enableAutomaticThicknessComputation = false;
  ssr.selfCollisionNumSkip = 1;
  // SSR models the mirror clear coat, not the semi-gloss base: no roughness jitter
  // (it scattered rays per pixel and made the reflection speckled/noisy).
  ssr.roughnessFactor = 0;
  ssr.thickness = R.thickness;
  ssr.strength = R.strength;
  ssr.reflectionSpecularFalloffExponent = R.reflectionSpecularFalloffExponent;
  ssr.reflectivityThreshold = R.reflectivityThreshold;
  ssr.blurDispersionStrength = R.blurDispersionStrength[quality];
  ssr.blurDownsample = 1;
  // Smooth reflections (jittered rays, blended) also hide the low-res stair-stepping on phones.
  ssr.enableSmoothReflections = quality !== "low";
  ssr.useFresnel = R.useFresnel;
  ssr.attenuateScreenBorders = true;
  ssr.attenuateIntersectionDistance = true;
  // Off: with fine steps, distant hits (the head) used most iterations and faded out.
  ssr.attenuateIntersectionIterations = false;
  ssr.attenuateFacingCamera = false;
  ssr.clipToFrustum = true;
  // Materials apply tone mapping + gamma themselves; SSR reads and writes gamma-space colour.
  ssr.inputTextureColorIsInGammaSpace = true;
  ssr.generateOutputInGammaSpace = true;
  // No sky fallback for missed rays: the floor material already reflects the sky (and is
  // fogged), whereas SSR is composited after fog. A fallback would draw unfogged sky onto
  // the distant floor and break the seamless horizon. SSR adds only real on-screen hits.
  void environment;
  return ssr;
}

