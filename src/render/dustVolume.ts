import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { ShaderLanguage } from "@babylonjs/core/Materials/shaderLanguage";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import type { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Scene } from "@babylonjs/core/scene";

/**
 * Cartoon dust puffs (WGSL): opaque, sphere-traced SDF (two merged blobs) that write real depth. Each puff is a thin instance whose matrix holds only its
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

fn h1(n : f32) -> f32 { return fract(sin(n) * 43758.5453); }

fn smin(a : f32, b : f32, k : f32) -> f32 {
  let h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}

// One solid puff: a big blob merged with one smaller blob (puff-local units, fits the unit sphere).
// Life: pops in, swells, then shrinks smoothly to nothing as one piece.
fn sdf(q : vec3<f32>, seed : f32, age : f32) -> f32 {
  let s = smoothstep(0.0, 0.1, age) * (1.0 - smoothstep(0.3, 1.0, age));
  let dir = normalize(vec3<f32>(h1(seed) - 0.5, h1(seed + 3.1) * 0.4 + 0.1, h1(seed + 7.7) - 0.5) + vec3<f32>(1e-4));
  let r0 = 0.58 * s;
  let r1 = mix(0.3, 0.42, h1(seed + 11.3)) * s;
  let a = length(q + dir * 0.12) - r0;
  let b = length(q - dir * 0.36) - r1;
  return smin(a, b, 0.18 * max(s, 0.05));
}

fn sdfNormal(p : vec3<f32>, seed : f32, age : f32) -> vec3<f32> {
  let e = vec2<f32>(0.004, -0.004);
  return normalize(
    e.xyy * sdf(p + e.xyy, seed, age) + e.yyx * sdf(p + e.yyx, seed, age) +
    e.yxy * sdf(p + e.yxy, seed, age) + e.xxx * sdf(p + e.xxx, seed, age));
}

@fragment
fn main(input : FragmentInputs) -> FragmentOutputs {
  let R = fragmentInputs.vRadius;
  let ro = (uniforms.cameraPosition - fragmentInputs.vCenter) / R;
  let rd = normalize(fragmentInputs.vWorld - uniforms.cameraPosition);
  let b = dot(ro, rd);
  let c = dot(ro, ro) - 1.0;
  let h = b * b - c;
  if (h <= 0.0) { discard; }
  let sq = sqrt(h);
  let t1 = -b + sq;
  let seed = fragmentInputs.vData.r * 97.0 + fragmentInputs.vData.g * 13.0;
  let age = fragmentInputs.vData.b;
  // Sphere tracing: exact, stable surface (no flicker).
  var t = max(-b - sq, 0.0);
  var hit = false;
  for (var i = 0; i < 48; i++) {
    let d = sdf(ro + rd * t, seed, age);
    if (d < 0.001) { hit = true; break; }
    t += d;
    if (t > t1) { break; }
  }
  if (!hit) { discard; }
  let p = ro + rd * t;
  let n = sdfNormal(p, seed, age);
  let L = normalize(uniforms.sunDir);
  // Soft self-shadow toward the sun.
  var sh = 1.0;
  var st = 0.04;
  for (var i = 0; i < 10; i++) {
    let d = sdf(p + L * st, seed, age);
    sh = min(sh, 8.0 * d / st);
    st += clamp(d, 0.02, 0.15);
    if (sh < 0.01 || st > 1.5) { break; }
  }
  sh = clamp(sh, 0.0, 1.0);
  let ao = clamp(0.5 + 0.5 * sdf(p + n * 0.15, seed, age) / 0.15, 0.0, 1.0);
  // Solid, matte, bright: wrapped sun light, light cool shade, warm floor bounce, soft crease AO.
  let diff = smoothstep(-0.3, 0.9, dot(n, L)) * mix(0.6, 1.0, sh);
  var col = mix(uniforms.shadeColor, uniforms.litColor, diff);
  col += vec3<f32>(0.05, 0.035, 0.02) * clamp(-n.y, 0.0, 1.0);
  col *= mix(0.86, 1.0, ao);
  // Real depth of the SDF surface: solid intersections with the robot and other puffs.
  let world = fragmentInputs.vCenter + p * R;
  let clip = uniforms.viewProjection * vec4<f32>(world, 1.0);
  fragmentOutputs.fragDepth = clip.z / clip.w;
  fragmentOutputs.color = vec4<f32>(col, 1.0);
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
    },
  );
  // Opaque geometry: no blending, writes real depth (no sorting, no see-through, no flicker).
  mat.backFaceCulling = false;
  mat.setVector3("sunDir", sunDir);
  mat.setColor3("litColor", new Color3(lit[0], lit[1], lit[2]));
  mat.setColor3("shadeColor", new Color3(shade[0], shade[1], shade[2]));
  mat.setFloat("density", density);
  return mat;
}
