import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { ShaderLanguage } from "@babylonjs/core/Materials/shaderLanguage";
import { Constants } from "@babylonjs/core/Engines/constants";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import type { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Scene } from "@babylonjs/core/scene";

/**
 * Cartoon dust puffballs (WGSL). (Formerly volumetric noise; now smooth metaball puffs.) Each puff is a thin instance whose matrix holds only its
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

// Cartoon puffball: a few soft blobs (metaballs) merged into one rounded shape.
// Life: pops in and swells, blobs drift apart a little, then shrink away. No noise.
fn field(q : vec3<f32>, seed : f32, age : f32) -> f32 {
  let born = smoothstep(0.0, 0.12, age);
  let shrink = 1.0 - smoothstep(0.45, 1.0, age);
  var f = 0.0;
  for (var k = 0; k < 5; k++) {
    let fk = f32(k);
    let dir = normalize(vec3<f32>(h1(seed + fk * 7.1) - 0.5, (h1(seed + fk * 3.7) - 0.5) * 0.7 + 0.12, h1(seed + fk * 5.3) - 0.5) + vec3<f32>(1e-4));
    let c = dir * (select(0.32, 0.0, k == 0)) * (1.0 + age * 0.5);
    let r = mix(0.38, 0.52, h1(seed + fk * 9.7)) * select(1.0, 1.15, k == 0) * born * mix(1.0, 0.0, 1.0 - shrink) * (1.0 - fk * 0.04);
    let d2 = dot(q - c, q - c);
    let x = max(0.0, 1.0 - d2 / max(r * r, 1e-4));
    f += x * x;
  }
  return f;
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
  let t0 = max(-b - sq, 0.0);
  let t1 = -b + sq;
  let seed = fragmentInputs.vData.r * 97.0 + fragmentInputs.vData.g * 13.0;
  let age = fragmentInputs.vData.b;
  // Surface threshold; edges get softer as the puff dissipates (a cartoon "blur out").
  let th = 0.3;
  // Tight edge while fresh (solid, opaque body), softening as it dissipates.
  let soft = mix(0.025, 0.16, age * age);
  // March to the surface, remembering the densest point (for the soft silhouette).
  let steps = 24;
  let dt = (t1 - t0) / f32(steps);
  var t = t0;
  var maxF = 0.0;
  var hitT = -1.0;
  for (var i = 0; i < steps; i++) {
    let f = field(ro + rd * t, seed, age);
    maxF = max(maxF, f);
    if (f > th && hitT < 0.0) { hitT = t; break; }
    t += dt;
  }
  let alpha = smoothstep(th - soft, th + soft * 0.3, maxF) * fragmentInputs.vData.a * uniforms.density;
  if (alpha < 0.003) { discard; }
  // Normal from the field gradient at the surface (or the densest point for soft edges).
  let tp = select(t, hitT, hitT >= 0.0);
  let p = ro + rd * tp;
  let e = 0.04;
  let n = normalize(-vec3<f32>(
    field(p + vec3<f32>(e, 0.0, 0.0), seed, age) - field(p - vec3<f32>(e, 0.0, 0.0), seed, age),
    field(p + vec3<f32>(0.0, e, 0.0), seed, age) - field(p - vec3<f32>(0.0, e, 0.0), seed, age),
    field(p + vec3<f32>(0.0, 0.0, e), seed, age) - field(p - vec3<f32>(0.0, 0.0, e), seed, age)) + vec3<f32>(0.0, 1e-4, 0.0));
  let L = normalize(uniforms.sunDir);
  // Matte, cotton-like shading (no specular, no glassy rim): wrapped diffuse sun light,
  // a cool shaded side, a darker core where blobs meet, and slightly lighter fuzzy edges.
  let wrap = smoothstep(-0.3, 0.9, dot(n, L));
  let up = n.y * 0.5 + 0.5;
  var col = mix(uniforms.shadeColor, uniforms.litColor, wrap);
  col = col * mix(0.85, 1.03, up);
  let fresnel = pow(1.0 - max(dot(n, -rd), 0.0), 2.0);
  col = mix(col, mix(col, uniforms.litColor, 0.35), fresnel * 0.5);
  let crease = smoothstep(0.9, 2.2, field(p, seed, age));
  col *= 1.0 - crease * 0.18;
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
