import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { ShaderLanguage } from "@babylonjs/core/Materials/shaderLanguage";
import { Constants } from "@babylonjs/core/Engines/constants";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import type { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Scene } from "@babylonjs/core/scene";

/**
 * Volumetric dust puffs (WGSL). Each puff is a thin instance whose matrix holds only its
 * centre and radius (uniform scale). The vertex shader turns the unit quad into a camera-facing
 * square bounding that sphere; the fragment shader ray-marches soft fbm density through it,
 * with a short light march toward the sun for self-shadowing (dark cores, bright rims, like the
 * sky's clouds). Instance colour: r,g = seed, b = age 0..1 (drives erosion/dissipation), a = opacity.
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
varying vWorld : vec3<f32>;
varying vCenter : vec3<f32>;
varying vRadius : f32;
varying vData : vec4<f32>;
@vertex
fn main(input : VertexInputs) -> FragmentInputs {
  let center = vertexInputs.world3.xyz;
  let radius = length(vertexInputs.world0.xyz);
  // Camera right/up from the view matrix rows.
  let right = vec3<f32>(uniforms.view[0][0], uniforms.view[1][0], uniforms.view[2][0]);
  let up = vec3<f32>(uniforms.view[0][1], uniforms.view[1][1], uniforms.view[2][1]);
  let w = center + (right * vertexInputs.position.x + up * vertexInputs.position.y) * radius * 2.2;
  vertexOutputs.position = uniforms.viewProjection * vec4<f32>(w, 1.0);
  vertexOutputs.vWorld = w;
  vertexOutputs.vCenter = center;
  vertexOutputs.vRadius = radius;
  vertexOutputs.vData = vertexInputs.instanceColor;
}
`;

const fragment = /* wgsl */ `
varying vWorld : vec3<f32>;
varying vCenter : vec3<f32>;
varying vRadius : f32;
varying vData : vec4<f32>;
uniform cameraPosition : vec3<f32>;
uniform sunDir : vec3<f32>;
uniform litColor : vec3<f32>;
uniform shadeColor : vec3<f32>;
uniform density : f32;

fn hash3(p0 : vec3<f32>) -> f32 {
  let p = fract(p0 * 0.3183099 + vec3<f32>(0.1, 0.17, 0.13)) * 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
fn vnoise(x : vec3<f32>) -> f32 {
  let i = floor(x);
  let f = fract(x);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash3(i), hash3(i + vec3<f32>(1.0, 0.0, 0.0)), u.x), mix(hash3(i + vec3<f32>(0.0, 1.0, 0.0)), hash3(i + vec3<f32>(1.0, 1.0, 0.0)), u.x), u.y),
    mix(mix(hash3(i + vec3<f32>(0.0, 0.0, 1.0)), hash3(i + vec3<f32>(1.0, 0.0, 1.0)), u.x), mix(hash3(i + vec3<f32>(0.0, 1.0, 1.0)), hash3(i + vec3<f32>(1.0, 1.0, 1.0)), u.x), u.y),
    u.z);
}
// 4-octave fbm in WORLD space: overlapping puffs share one continuous field, so they merge
// into a single body of smoke instead of reading as separate sprites.
fn fbm(p0 : vec3<f32>) -> f32 {
  var p = p0;
  var a = 0.5;
  var v = 0.0;
  for (var i = 0; i < 4; i++) {
    v += a * vnoise(p);
    p = p * 2.07 + vec3<f32>(3.1, 1.7, 5.3);
    a *= 0.5;
  }
  return v;
}
// Density: soft sphere envelope x world-space noise, condensing at birth then dissipating:
// billowy, then fraying into softer, blurrier wisps that erode away. No alpha fades.
fn dens(q : vec3<f32>, w : vec3<f32>, seed : f32, age : f32) -> f32 {
  let env = 1.0 - smoothstep(0.0, 1.0, length(q));
  // Noise drifts up and swirls as the puff ages.
  // Blur: as the smoke spreads, its detail coarsens and softens (lower frequency, less contrast).
  let freq = mix(11.0, 5.0, age);
  let n = mix(fbm(w * freq + vec3<f32>(seed, seed * 1.3 - age * 2.5, seed * 0.7)), 0.5, age * 0.35);
  // Condense from nothing at birth, then erode away completely: no opacity fades.
  let born = smoothstep(0.0, 0.1, age);
  let erosion = mix(0.75, mix(0.05, 0.98, pow(max(age - 0.06, 0.0) / 0.94, 0.8)), born);
  // Spreading thins it (same smoke in a bigger volume).
  let thin = 1.0 / (1.0 + age * 1.2);
  return max(n * (0.6 + 0.6 * env) - erosion - (1.0 - env) * (0.7 - 0.35 * age), 0.0) * thin;
}

@fragment
fn main(input : FragmentInputs) -> FragmentOutputs {
  let R = fragmentInputs.vRadius;
  let ro = (uniforms.cameraPosition - fragmentInputs.vCenter) / R;
  let rd = normalize(fragmentInputs.vWorld - uniforms.cameraPosition);
  // Ray / unit sphere intersection.
  let b = dot(ro, rd);
  let c = dot(ro, ro) - 1.0;
  let h = b * b - c;
  if (h <= 0.0) { discard; }
  let sq = sqrt(h);
  let t0 = max(-b - sq, 0.0);
  let t1 = -b + sq;
  let seed = fragmentInputs.vData.r * 37.0 + fragmentInputs.vData.g * 11.0;
  let age = fragmentInputs.vData.b;
  let L = normalize(uniforms.sunDir);
  let steps = 14;
  let dt = (t1 - t0) / f32(steps);
  var T = 1.0;
  var col = vec3<f32>(0.0);
  var t = t0 + dt * 0.5;
  for (var i = 0; i < steps; i++) {
    let q = ro + rd * t;
    let w = fragmentInputs.vCenter + q * R;
    let d = dens(q, w, seed, age) * uniforms.density;
    if (d > 0.001) {
      // Light march toward the sun (2 taps): self-shadowing.
      let ld = dens(q + L * 0.3, w + L * 0.3 * R, seed, age) + dens(q + L * 0.65, w + L * 0.65 * R, seed, age);
      let sunT = exp(-ld * uniforms.density * 0.9);
      let powder = 1.0 - exp(-d * 2.0);
      let lum = mix(uniforms.shadeColor, uniforms.litColor, sunT * (0.5 + 0.5 * powder));
      let a = 1.0 - exp(-d * dt * 6.0);
      col += T * a * lum;
      T *= 1.0 - a;
    }
    t += dt;
  }
  let alpha = (1.0 - T) * fragmentInputs.vData.a;
  if (alpha < 0.003) { discard; }
  // Premultiplied output.
  fragmentOutputs.color = vec4<f32>(col * fragmentInputs.vData.a, alpha);
}
`;

export function createDustMaterial(scene: Scene, sunDir: Vector3, lit: readonly number[], shade: readonly number[], density: number): ShaderMaterial {
  const mat = new ShaderMaterial(
    "dustVolume",
    scene,
    { vertexSource: vertex, fragmentSource: fragment },
    {
      // Babylon adds the thin-instance attributes (world0..3, instanceColor) itself.
      attributes: ["position"],
      uniforms: ["viewProjection", "view", "cameraPosition", "sunDir", "litColor", "shadeColor", "density"],
      shaderLanguage: ShaderLanguage.WGSL,
      needAlphaBlending: true,
    },
  );
  mat.alphaMode = Constants.ALPHA_PREMULTIPLIED_PORTERDUFF;
  mat.disableDepthWrite = true;
  mat.backFaceCulling = false;
  mat.setVector3("sunDir", sunDir);
  mat.setColor3("litColor", new Color3(lit[0], lit[1], lit[2]));
  mat.setColor3("shadeColor", new Color3(shade[0], shade[1], shade[2]));
  mat.setFloat("density", density);
  return mat;
}
