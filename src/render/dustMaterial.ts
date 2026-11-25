import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { ShaderLanguage } from "@babylonjs/core/Materials/shaderLanguage";
import { Constants } from "@babylonjs/core/Engines/constants";
import type { Scene } from "@babylonjs/core/scene";

/**
 * Soft dust puffs (WGSL): camera-facing quads with an analytic Gaussian falloff.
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
@fragment
fn main(input : FragmentInputs) -> FragmentOutputs {
  let r2 = dot(fragmentInputs.vUV, fragmentInputs.vUV);
  // Wide, soft Gaussian (no visible core), smoothly zero at the quad edge.
  let a = exp(-r2 * 3.0) * (1.0 - smoothstep(0.55, 1.0, r2)) * fragmentInputs.vColor.a;
  if (a < 0.002) { discard; }
  fragmentOutputs.color = vec4<f32>(fragmentInputs.vColor.rgb * a, a);
}
`;

export function createDustMaterial(scene: Scene): ShaderMaterial {
  const mat = new ShaderMaterial(
    "dustSoft",
    scene,
    { vertexSource: vertex, fragmentSource: fragment },
    {
      // Babylon adds the thin-instance attributes (world0..3, instanceColor) itself.
      attributes: ["position"],
      uniforms: ["viewProjection", "view"],
      shaderLanguage: ShaderLanguage.WGSL,
      needAlphaBlending: true,
    },
  );
  mat.alphaMode = Constants.ALPHA_PREMULTIPLIED_PORTERDUFF;
  mat.disableDepthWrite = true;
  mat.backFaceCulling = false;
  return mat;
}
