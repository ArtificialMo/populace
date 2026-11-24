import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { ShaderLanguage } from "@babylonjs/core/Materials/shaderLanguage";
import { Constants } from "@babylonjs/core/Engines/constants";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import type { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Scene } from "@babylonjs/core/scene";

/**
 * Cartoon dust puffballs (WGSL): sphere-traced signed distance fields (smooth union of spheres). Each puff is a thin instance whose matrix holds only its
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

// Polynomial smooth minimum: merges the blobs into one soft-cornered puff.
fn smin(a : f32, b : f32, k : f32) -> f32 {
  let h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}

// Signed distance to a cartoon puffball: a smooth union of 5 spheres (puff-local units).
// Life: pops in and swells, blobs drift apart a little, then shrink away.
fn sdf(q : vec3<f32>, seed : f32, age : f32) -> f32 {
  let born = smoothstep(0.0, 0.08, age);
  let shrink = 1.0 - smoothstep(0.35, 1.0, age);
  var d = 1e3;
  for (var k = 0; k < 5; k++) {
    let fk = f32(k);
    let dir = normalize(vec3<f32>(h1(seed + fk * 7.1) - 0.5, (h1(seed + fk * 3.7) - 0.5) * 0.7 + 0.12, h1(seed + fk * 5.3) - 0.5) + vec3<f32>(1e-4));
    let c = dir * select(0.3, 0.0, k == 0) * (1.0 + age * 0.5);
    let r = mix(0.26, 0.36, h1(seed + fk * 9.7)) * select(1.0, 1.2, k == 0) * born * shrink;
    d = smin(d, length(q - c) - r, 0.12 * (0.4 + 0.6 * shrink));
  }
  return d;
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
  // Pixel footprint in puff units (computed before any discard: uniform control flow).
  let px = length(fwidth(fragmentInputs.vWorld)) / max(R, 1e-4);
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
  // Sphere tracing: converges exactly on the surface (stable frame to frame, no flicker).
  var t = max(-b - sq, 0.0);
  var minD = 1e3;
  var minT = t;
  var hit = false;
  for (var i = 0; i < 40; i++) {
    let d = sdf(ro + rd * t, seed, age);
    if (d < minD) { minD = d; minT = t; }
    if (d < 0.0015) { hit = true; break; }
    t += max(d, 0.004);
    if (t > t1) { break; }
  }
  // Opaque: coverage only for the antialiased silhouette (1-2 px), nothing see-through.
  let cover = select(1.0 - smoothstep(0.0, px * 1.5, minD), 1.0, hit);
  let alpha = cover;
  if (alpha < 0.003) { discard; }
  let p = ro + rd * select(minT, t, hit);
  let n = sdfNormal(p, seed, age);
  let L = normalize(uniforms.sunDir);
  // Soft self-shadow: short SDF march toward the sun (blobs shade each other).
  var sh = 1.0;
  var st = 0.03;
  for (var i = 0; i < 10; i++) {
    let d = sdf(p + L * st, seed, age);
    sh = min(sh, 8.0 * d / st);
    st += clamp(d, 0.02, 0.15);
    if (sh < 0.01 || st > 1.5) { break; }
  }
  sh = clamp(sh, 0.0, 1.0);
  // Ambient occlusion from the SDF: creases between blobs darken.
  let ao = clamp(0.45 + 0.55 * (sdf(p + n * 0.08, seed, age) / 0.08) * 0.6 + 0.4 * sdf(p + n * 0.2, seed, age) / 0.2, 0.0, 1.0);
  // Matte, cotton-like shading: wrapped diffuse sun x shadow, cool sky fill, warm floor bounce.
  let diff = smoothstep(-0.25, 0.9, dot(n, L)) * mix(0.6, 1.0, sh);
  var col = mix(uniforms.shadeColor, uniforms.litColor, diff);
  col += vec3<f32>(0.05, 0.035, 0.02) * clamp(-n.y, 0.0, 1.0);
  col *= mix(0.86, 1.0, ao);
  let fresnel = pow(1.0 - max(dot(n, -rd), 0.0), 2.0);
  col = mix(col, mix(col, uniforms.litColor, 0.25), fresnel * 0.4 * diff);
  fragmentOutputs.color = vec4<f32>(col * alpha, alpha);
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
