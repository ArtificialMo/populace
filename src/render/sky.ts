import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { ShaderLanguage } from "@babylonjs/core/Materials/shaderLanguage";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { Vector3, Color3 } from "@babylonjs/core/Maths/math";
import type { Scene } from "@babylonjs/core/scene";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { palette } from "../config/graphics.ts";

/**
 * Procedural atmospheric sky in native WGSL (no textures, no GLSL transpiler).
 * Outputs the same tone-mapping (Khronos PBR Neutral) + gamma as Babylon's
 * image processing, so the horizon blends seamlessly into scene fog.
 * Dithered to eliminate gradient banding.
 */
const vertex = /* wgsl */ `
#include<sceneUboDeclaration>
#include<meshUboDeclaration>
attribute position : vec3<f32>;
varying vDir : vec3<f32>;
@vertex
fn main(input : VertexInputs) -> FragmentInputs {
  vertexOutputs.position = scene.viewProjection * mesh.world * vec4<f32>(vertexInputs.position, 1.0);
  vertexOutputs.vDir = vertexInputs.position;
}
`;

const fragment = /* wgsl */ `
varying vDir : vec3<f32>;
uniform sunDir : vec3<f32>;
uniform zenith : vec3<f32>;
uniform horizon : vec3<f32>;
uniform midSky : vec3<f32>;
uniform sunColor : vec3<f32>;
uniform exposure : f32;

fn pbrNeutral(c0 : vec3<f32>) -> vec3<f32> {
  let startCompression = 0.8 - 0.04;
  let desaturation = 0.15;
  let x = min(c0.r, min(c0.g, c0.b));
  let offset = select(0.04, x - 6.25 * x * x, x < 0.08);
  var c = c0 - vec3<f32>(offset);
  let peak = max(c.r, max(c.g, c.b));
  if (peak < startCompression) { return c; }
  let d = 1.0 - startCompression;
  let newPeak = 1.0 - d * d / (peak + d - startCompression);
  c = c * (newPeak / peak);
  let g = 1.0 - 1.0 / (desaturation * (peak - newPeak) + 1.0);
  return mix(c, vec3<f32>(newPeak), g);
}

fn ign(p : vec2<f32>) -> f32 {
  return fract(52.9829189 * fract(dot(p, vec2<f32>(0.06711056, 0.00583715))));
}

@fragment
fn main(input : FragmentInputs) -> FragmentOutputs {
  let d = normalize(fragmentInputs.vDir);
  let h = d.y;
  let up = max(h, 0.0);
  // Atmospheric gradient: wide warm haze near the horizon, deepening overhead.
  // Three-stop gradient (horizon → pale mid-sky → zenith) avoids grey mid-tones between warm and cool.
  let t1 = smoothstep(0.0, 0.32, up);
  let t2 = smoothstep(0.12, 0.95, up);
  var col = mix(mix(uniforms.horizon, uniforms.midSky, t1 * t1 * (3.0 - 2.0 * t1)), uniforms.zenith, t2);
  // Sun: broad glow, tighter halo, soft disc.
  let s = max(dot(d, normalize(uniforms.sunDir)), 0.0);
  let aboveHaze = smoothstep(0.0, 0.18, up);
  col += uniforms.sunColor * (0.22 * pow(s, 5.0) * aboveHaze + 0.45 * pow(s, 64.0) * aboveHaze + 4.0 * smoothstep(0.9994, 0.9997, s));
  // Below the horizon: pure fog colour (matches the fogged ground exactly).
  col = select(col, uniforms.horizon, h < 0.0);
  col = pbrNeutral(col * uniforms.exposure);
  col = pow(max(col, vec3<f32>(0.0)), vec3<f32>(1.0 / 2.2));
  col += (ign(fragmentInputs.position.xy) - 0.5) / 255.0;
  fragmentOutputs.color = vec4<f32>(col, 1.0);
}
`;

export function createSky(scene: Scene, sunDir: Vector3, exposure: number): Mesh {
  const mat = new ShaderMaterial(
    "sky",
    scene,
    { vertexSource: vertex, fragmentSource: fragment },
    {
      attributes: ["position"],
      uniforms: ["sunDir", "zenith", "horizon", "midSky", "sunColor", "exposure"],
      uniformBuffers: ["Scene", "Mesh"],
      shaderLanguage: ShaderLanguage.WGSL,
    },
  );
  mat.backFaceCulling = false;
  mat.disableDepthWrite = true;
  mat.setVector3("sunDir", sunDir);
  mat.setColor3("zenith", Color3.FromArray(palette.skyZenith as unknown as number[]));
  mat.setColor3("horizon", Color3.FromArray(palette.skyHorizon as unknown as number[]));
  mat.setColor3("midSky", Color3.FromArray(palette.skyMid as unknown as number[]));
  mat.setColor3("sunColor", Color3.FromArray(palette.sunColor as unknown as number[]));
  mat.setFloat("exposure", exposure);

  const sky = CreateSphere("sky", { diameter: 1000, segments: 24, sideOrientation: 1 }, scene);
  sky.material = mat;
  sky.infiniteDistance = true;
  sky.isPickable = false;
  sky.applyFog = false;
  sky.alwaysSelectAsActiveMesh = true;
  sky.doNotSyncBoundingInfo = true;
  sky.renderingGroupId = 0;
  return sky;
}
