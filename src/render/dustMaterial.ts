import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { ShaderLanguage } from "@babylonjs/core/Materials/shaderLanguage";
import { Constants } from "@babylonjs/core/Engines/constants";
import type { Scene } from "@babylonjs/core/scene";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import type { Vector3 } from "@babylonjs/core/Maths/math.vector";

/**
 * Soft dust puffs (WGSL): camera-facing quads with an analytic Gaussian falloff, lit like soft
 * spheres (normal from the quad position: wrapped sun diffuse, sky fill, floor bounce).
 * Each thin instance carries its colour + alpha (instanceColor), so a puff can diffuse:
 * wider and thinner over time (the CPU grows the quad and lowers alpha with the spread area).
 * Babylon's PBR unlit path ignores per-instance colour, hence this small shader.
 */
const vertex = /* wgsl */ `
attribute position : vec3<f32>;
attribute world0 : vec4<f32>;
attribute world1 : vec4<f32>;
attribute world2 : vec4<f32>;
attribute world3 : vec4<f32>;
attribute instanceColor : vec4<f32>;
uniform viewProjection : mat4x4<f32>;
uniform view : mat4x4<f32>;
varying vUV : vec2<f32>;
varying vColor : vec4<f32>;
@vertex
fn main(input : VertexInputs) -> FragmentInputs {
  let center = vertexInputs.world3.xyz;
  let size = length(vertexInputs.world0.xyz);
  let right = vec3<f32>(uniforms.view[0][0], uniforms.view[1][0], uniforms.view[2][0]);
  let up = vec3<f32>(uniforms.view[0][1], uniforms.view[1][1], uniforms.view[2][1]);
  let w = center + (right * vertexInputs.position.x + up * vertexInputs.position.y) * size;
  vertexOutputs.position = uniforms.viewProjection * vec4<f32>(w, 1.0);
  vertexOutputs.vUV = vertexInputs.position.xy * 2.0;
  vertexOutputs.vColor = vertexInputs.instanceColor;
}
`;

const fragment = /* wgsl */ `
varying vUV : vec2<f32>;
varying vColor : vec4<f32>;
uniform view : mat4x4<f32>;
uniform sunDir : vec3<f32>;
uniform sunColor : vec3<f32>;
uniform skyColor : vec3<f32>;
uniform bounceColor : vec3<f32>;
@fragment
fn main(input : FragmentInputs) -> FragmentOutputs {
  let uv = fragmentInputs.vUV;
  let r2 = dot(uv, uv);
  // Wide, soft Gaussian (no visible core), smoothly zero at the quad edge.
  let a = exp(-r2 * 3.0) * (1.0 - smoothstep(0.55, 1.0, r2)) * fragmentInputs.vColor.a;
  if (a < 0.002) { discard; }
  // Normal lighting: shade the puff as a soft sphere. View-space normal from the quad position,
  // turned into world space with the camera axes (rows of the view matrix).
  let right = vec3<f32>(uniforms.view[0][0], uniforms.view[1][0], uniforms.view[2][0]);
  let up = vec3<f32>(uniforms.view[0][1], uniforms.view[1][1], uniforms.view[2][1]);
  let back = vec3<f32>(uniforms.view[0][2], uniforms.view[1][2], uniforms.view[2][2]);
  let q = clamp(uv, vec2<f32>(-1.0), vec2<f32>(1.0));
  let nz = sqrt(max(0.0, 1.0 - min(dot(q, q), 1.0)));
  let n = normalize(right * q.x + up * q.y - back * nz);
  let L = normalize(uniforms.sunDir);
  // Wrapped diffuse (soft, cotton-like), sky fill from above, warm floor bounce from below.
  let diff = clamp((dot(n, L) + 0.5) / 1.5, 0.0, 1.0);
  let sky = clamp(n.y * 0.5 + 0.5, 0.0, 1.0);
  let light = uniforms.sunColor * diff + uniforms.skyColor * sky + uniforms.bounceColor * (1.0 - sky);
  let col = fragmentInputs.vColor.rgb * light;
  fragmentOutputs.color = vec4<f32>(col * a, a);
}
`;

export function createDustMaterial(scene: Scene, sunDir: Vector3, light: { sun: readonly number[]; sky: readonly number[]; bounce: readonly number[] }): ShaderMaterial {
  const mat = new ShaderMaterial(
    "dustSoft",
    scene,
    { vertexSource: vertex, fragmentSource: fragment },
    {
      // Babylon adds the thin-instance attributes (world0..3, instanceColor) itself.
      attributes: ["position"],
      uniforms: ["viewProjection", "view", "sunDir", "sunColor", "skyColor", "bounceColor"],
      shaderLanguage: ShaderLanguage.WGSL,
      needAlphaBlending: true,
    },
  );
  mat.alphaMode = Constants.ALPHA_PREMULTIPLIED_PORTERDUFF;
  mat.disableDepthWrite = true;
  mat.backFaceCulling = false;
  mat.setVector3("sunDir", sunDir);
  mat.setColor3("sunColor", new Color3(light.sun[0], light.sun[1], light.sun[2]));
  mat.setColor3("skyColor", new Color3(light.sky[0], light.sky[1], light.sky[2]));
  mat.setColor3("bounceColor", new Color3(light.bounce[0], light.bounce[1], light.bounce[2]));
  return mat;
}

/** Flat soft blob shadow under each puff (thin instances lying on the floor): dark Gaussian. */
const shadowVertex = /* wgsl */ `
attribute position : vec3<f32>;
attribute world0 : vec4<f32>;
attribute world1 : vec4<f32>;
attribute world2 : vec4<f32>;
attribute world3 : vec4<f32>;
attribute instanceColor : vec4<f32>;
uniform viewProjection : mat4x4<f32>;
varying vUV : vec2<f32>;
varying vAlpha : f32;
@vertex
fn main(input : VertexInputs) -> FragmentInputs {
  let center = vertexInputs.world3.xyz;
  let size = length(vertexInputs.world0.xyz);
  let w = center + vec3<f32>(vertexInputs.position.x, 0.0, vertexInputs.position.y) * size;
  vertexOutputs.position = uniforms.viewProjection * vec4<f32>(w, 1.0);
  vertexOutputs.vUV = vertexInputs.position.xy * 2.0;
  vertexOutputs.vAlpha = vertexInputs.instanceColor.a;
}
`;
const shadowFragment = /* wgsl */ `
varying vUV : vec2<f32>;
varying vAlpha : f32;
@fragment
fn main(input : FragmentInputs) -> FragmentOutputs {
  let r2 = dot(fragmentInputs.vUV, fragmentInputs.vUV);
  let a = exp(-r2 * 3.5) * (1.0 - smoothstep(0.6, 1.0, r2)) * fragmentInputs.vAlpha;
  if (a < 0.002) { discard; }
  fragmentOutputs.color = vec4<f32>(0.0, 0.0, 0.0, a);
}
`;

export function createDustShadowMaterial(scene: Scene): ShaderMaterial {
  const mat = new ShaderMaterial(
    "dustShadow",
    scene,
    { vertexSource: shadowVertex, fragmentSource: shadowFragment },
    { attributes: ["position"], uniforms: ["viewProjection"], shaderLanguage: ShaderLanguage.WGSL, needAlphaBlending: true },
  );
  mat.alphaMode = Constants.ALPHA_PREMULTIPLIED_PORTERDUFF;
  mat.disableDepthWrite = true;
  mat.backFaceCulling = false;
  mat.zOffset = -2;
  return mat;
}
