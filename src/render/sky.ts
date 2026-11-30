import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { ShaderLanguage } from "@babylonjs/core/Materials/shaderLanguage";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { Vector3, Vector4, Color3 } from "@babylonjs/core/Maths/math";
import type { Scene } from "@babylonjs/core/scene";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { palette, clouds, type QualityTier } from "../config/graphics.ts";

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
uniform time : f32;
uniform cloudCoverage : f32;
uniform cloudDensity : f32;
uniform cloudParams : vec4<f32>; // x: base m, y: top m, z: noise scale, w: wind m/s
uniform cloudSteps : f32;

// ---- Volumetric clouds: ray-marched fbm slab, lit by a short march toward the sun ----
fn hash3(p0 : vec3<f32>) -> f32 {
  var p = fract(p0 * 0.3183099 + vec3<f32>(0.1, 0.17, 0.13)) * 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
fn vnoise(x : vec3<f32>) -> f32 {
  let i = floor(x);
  let f = fract(x);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash3(i), hash3(i + vec3<f32>(1.0, 0.0, 0.0)), u.x),
        mix(hash3(i + vec3<f32>(0.0, 1.0, 0.0)), hash3(i + vec3<f32>(1.0, 1.0, 0.0)), u.x), u.y),
    mix(mix(hash3(i + vec3<f32>(0.0, 0.0, 1.0)), hash3(i + vec3<f32>(1.0, 0.0, 1.0)), u.x),
        mix(hash3(i + vec3<f32>(0.0, 1.0, 1.0)), hash3(i + vec3<f32>(1.0, 1.0, 1.0)), u.x), u.y), u.z);
}
fn fbm(p0 : vec3<f32>, octaves : i32) -> f32 {
  var p = p0;
  var a = 0.5;
  var v = 0.0;
  for (var i = 0; i < octaves; i++) {
    v += a * vnoise(p);
    p = p * 2.03 + vec3<f32>(1.7, 9.2, 3.1);
    a *= 0.5;
  }
  return v;
}
fn cloudDensityAt(p : vec3<f32>, octaves : i32) -> f32 {
  let base = uniforms.cloudParams.x;
  let top = uniforms.cloudParams.y;
  let hf = clamp((p.y - base) / (top - base), 0.0, 1.0);
  // Flat-ish bottoms, rounded tops.
  let shape = smoothstep(0.0, 0.12, hf) * smoothstep(1.0, 0.45, hf);
  let wind = vec3<f32>(uniforms.time * uniforms.cloudParams.w, 0.0, uniforms.time * uniforms.cloudParams.w * 0.35);
  let n = fbm((p + wind) * uniforms.cloudParams.z, octaves);
  return max(n * shape - (1.0 - uniforms.cloudCoverage), 0.0) * uniforms.cloudDensity;
}
fn renderClouds(d : vec3<f32>, sun : vec3<f32>, jitter : f32, ambient : vec3<f32>) -> vec4<f32> {
  if (d.y <= 0.015) { return vec4<f32>(0.0, 0.0, 0.0, 1.0); }
  let t0 = uniforms.cloudParams.x / d.y;
  let t1 = min(uniforms.cloudParams.y / d.y, t0 + 9000.0);
  let n = i32(uniforms.cloudSteps);
  let dt = (t1 - t0) / uniforms.cloudSteps;
  var T = 1.0;
  var light = vec3<f32>(0.0);
  let mu = dot(d, sun);
  // Henyey-Greenstein-ish forward scatter (silver lining toward the sun) + isotropic floor.
  let g = 0.6;
  let hg = (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * mu, 1.5) * 0.08 + 0.25;
  var t = t0 + dt * jitter;
  for (var i = 0; i < n; i++) {
    let p = d * t;
    let den = cloudDensityAt(p, 4);
    if (den > 0.002) {
      // Light march toward the sun (3 taps) for self-shadowing.
      var ld = 0.0;
      for (var j = 1; j <= 3; j++) {
        ld += cloudDensityAt(p + sun * (f32(j) * 140.0), 3);
      }
      let sunT = exp(-ld * 140.0 * 0.006) ;
      let powder = 1.0 - exp(-den * dt * 0.012);
      let hfrac = clamp((p.y - uniforms.cloudParams.x) / (uniforms.cloudParams.y - uniforms.cloudParams.x), 0.0, 1.0);
      let lum = uniforms.sunColor * sunT * hg * 3.2 * (0.35 + 0.65 * powder) + ambient * (0.55 + 0.45 * hfrac);
      let a = 1.0 - exp(-den * dt * 0.006);
      light += T * a * lum;
      T *= 1.0 - a;
      if (T < 0.02) { break; }
    }
    t += dt;
  }
  // Aerial perspective: distant clouds dissolve into the horizon haze.
  let haze = 1.0 - exp(-t0 * 0.00011);
  light = mix(light, uniforms.horizon * (1.0 - T), haze);
  return vec4<f32>(light, T);
}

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
  // Clouds: fade in above the horizon so the horizon line still equals the fog colour exactly.
  if (uniforms.cloudSteps > 0.5 && h > 0.0) {
    let ambient = mix(uniforms.midSky, uniforms.horizon, 0.45) * 1.05;
    let c = renderClouds(d, normalize(uniforms.sunDir), ign(fragmentInputs.position.xy + vec2<f32>(uniforms.time * 61.0, 0.0)), ambient);
    let fade = smoothstep(0.015, 0.12, h);
    col = mix(col, col * c.a + c.rgb, fade);
  }
  // Below the horizon: pure fog colour (matches the fogged ground exactly).
  col = select(col, uniforms.horizon, h < 0.0);
  col = pbrNeutral(col * uniforms.exposure);
  col = pow(max(col, vec3<f32>(0.0)), vec3<f32>(1.0 / 2.2));
  col += (ign(fragmentInputs.position.xy) - 0.5) / 255.0;
  fragmentOutputs.color = vec4<f32>(col, 1.0);
}
`;

export interface Sky {
  mesh: Mesh;
  update(dt: number): void;
}

export function createSky(scene: Scene, sunDir: Vector3, exposure: number, quality: QualityTier = "high"): Sky {
  const mat = new ShaderMaterial(
    "sky",
    scene,
    { vertexSource: vertex, fragmentSource: fragment },
    {
      attributes: ["position"],
      uniforms: ["sunDir", "zenith", "horizon", "midSky", "sunColor", "exposure", "time", "cloudCoverage", "cloudDensity", "cloudParams", "cloudSteps"],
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
  mat.setFloat("cloudCoverage", clouds.coverage);
  mat.setFloat("cloudDensity", clouds.density);
  mat.setVector4("cloudParams", new Vector4(clouds.base, clouds.top, clouds.noiseScale, clouds.wind));
  mat.setFloat("cloudSteps", clouds.enabled ? clouds.steps[quality] : 0);
  let time = 0;
  mat.setFloat("time", time);

  const sky = CreateSphere("sky", { diameter: 1000, segments: 24, sideOrientation: 1 }, scene);
  sky.material = mat;
  sky.infiniteDistance = true;
  sky.isPickable = false;
  sky.applyFog = false;
  sky.alwaysSelectAsActiveMesh = true;
  sky.doNotSyncBoundingInfo = true;
  sky.renderingGroupId = 0;
  return {
    mesh: sky,
    update(dt: number) {
      time += dt;
      mat.setFloat("time", time);
    },
  };
}
