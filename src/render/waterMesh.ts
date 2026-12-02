/**
 * Shimmering WGSL water lagoons (1 merged draw call for all water zones).
 *
 * Uses a native WGSL ShaderMaterial (zero external shaders/CDN) with animated
 * dual-layer ripples, sun specular glints, soft shoreline foam ring, and matching
 * exponential² fog so the water blends seamlessly into Populace's warm horizon.
 */
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { ShaderLanguage } from "@babylonjs/core/Materials/shaderLanguage";
import { Constants } from "@babylonjs/core/Engines/constants";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Scene } from "@babylonjs/core/scene";
import { lighting, palette } from "../config/graphics.ts";
import { sunDirection } from "./environment.ts";
import type { WaterZone } from "../game/water.ts";

const waterVertex = /* wgsl */ `
attribute position : vec3<f32>;
attribute uv : vec2<f32>;
uniform worldViewProjection : mat4x4<f32>;
varying vWorldPos : vec3<f32>;
varying vUV : vec2<f32>;

@vertex
fn main(input : VertexInputs) -> FragmentInputs {
  vertexOutputs.position = uniforms.worldViewProjection * vec4<f32>(vertexInputs.position, 1.0);
  vertexOutputs.vWorldPos = vertexInputs.position;
  vertexOutputs.vUV = vertexInputs.uv;
}
`;

const waterFragment = /* wgsl */ `
varying vWorldPos : vec3<f32>;
varying vUV : vec2<f32>;
uniform time : f32;
uniform cameraPos : vec3<f32>;
uniform sunDir : vec3<f32>;
uniform fogColor : vec3<f32>;
uniform fogDensity : f32;

@fragment
fn main(input : FragmentInputs) -> FragmentOutputs {
  let radial = length(fragmentInputs.vUV);
  if (radial > 1.0) { discard; }

  let wp = fragmentInputs.vWorldPos;
  let t = uniforms.time;
  // Dual-layer animated surface ripples.
  let w1 = sin(wp.x * 1.45 + t * 2.1) * cos(wp.z * 1.35 - t * 1.7);
  let w2 = sin((wp.x - wp.z) * 2.2 - t * 2.8) * 0.5;
  let ripple = (w1 + w2) * 0.04;
  let n = normalize(vec3<f32>(
    cos(wp.x * 1.45 + t * 2.1) * 0.07 + cos((wp.x - wp.z) * 2.2 - t * 2.8) * 0.05,
    1.0,
    -sin(wp.z * 1.35 - t * 1.7) * 0.07 - cos((wp.x - wp.z) * 2.2 - t * 2.8) * 0.05,
  ));

  let V = normalize(uniforms.cameraPos - wp);
  let L = normalize(uniforms.sunDir);
  let H = normalize(V + L);
  let ndv = clamp(dot(n, V), 0.0, 1.0);
  let fresnel = pow(1.0 - ndv, 3.0);
  let spec = pow(max(dot(n, H), 0.0), 72.0) * 1.1;

  // Turquoise-cyan lagoon palette that complements the warm horizon and robot cyan eyes.
  let deepCol = vec3<f32>(0.08, 0.34, 0.48);
  let shallowCol = vec3<f32>(0.22, 0.64, 0.72);
  let skyTint = vec3<f32>(0.78, 0.85, 0.92);
  var col = mix(deepCol, shallowCol, smoothstep(0.35, 0.96, radial) + ripple);
  col = mix(col, skyTint, fresnel * 0.55);
  col += vec3<f32>(1.0, 0.92, 0.78) * spec;

  // Animated shoreline foam ring.
  let foamWave = smoothstep(0.86, 0.98, radial + sin(t * 2.4 + wp.x * 0.9 + wp.z * 0.9) * 0.018);
  col = mix(col, vec3<f32>(0.94, 0.96, 0.98), foamWave * 0.65);

  // Match scene Exp² fog.
  let dist = length(uniforms.cameraPos - wp);
  let fogF = 1.0 - exp(-pow(dist * uniforms.fogDensity, 2.0));
  col = mix(col, uniforms.fogColor, clamp(fogF, 0.0, 1.0));

  let alpha = (0.86 + fresnel * 0.12) * (1.0 - smoothstep(0.96, 1.0, radial));
  fragmentOutputs.color = vec4<f32>(col, alpha);
}
`;

export interface WaterVisual {
  readonly mesh: Mesh;
  update(time: number, camPos: Vector3): void;
  dispose(): void;
}

export function createWaterVisual(scene: Scene, zones: readonly WaterZone[]): WaterVisual {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const segs = 36;

  for (const z of zones) {
    const center = positions.length / 3;
    positions.push(z.cx, z.surfaceY, z.cz);
    uvs.push(0, 0);
    const ringStart = positions.length / 3;
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      positions.push(z.cx + ca * z.radius, z.surfaceY, z.cz + sa * z.radius);
      uvs.push(ca, sa);
    }
    for (let i = 0; i < segs; i++) {
      const next = (i + 1) % segs;
      indices.push(center, ringStart + i, ringStart + next);
    }
  }

  const mesh = new Mesh("waterLagoons", scene);
  const vd = new VertexData();
  vd.positions = positions;
  vd.uvs = uvs;
  vd.indices = indices;
  vd.applyToMesh(mesh);
  mesh.isPickable = false;

  const mat = new ShaderMaterial(
    "waterLagoonMat",
    scene,
    { vertexSource: waterVertex, fragmentSource: waterFragment },
    {
      attributes: ["position", "uv"],
      uniforms: ["worldViewProjection", "time", "cameraPos", "sunDir", "fogColor", "fogDensity"],
      shaderLanguage: ShaderLanguage.WGSL,
      needAlphaBlending: true,
    },
  );
  mat.alphaMode = Constants.ALPHA_COMBINE;
  mat.disableDepthWrite = false;
  mat.backFaceCulling = false;
  mat.setFloat("time", 0);
  mat.setVector3("cameraPos", new Vector3(0, 2, -5));
  mat.setVector3("sunDir", sunDirection());
  const fog = new Color3(palette.fog[0], palette.fog[1], palette.fog[2]).toGammaSpace();
  mat.setColor3("fogColor", fog);
  mat.setFloat("fogDensity", lighting.fogDensity);
  mesh.material = mat;

  return {
    mesh,
    update(time, camPos) {
      mat.setFloat("time", time);
      mat.setVector3("cameraPos", camPos);
    },
    dispose() {
      mesh.dispose();
      mat.dispose();
    },
  };
}
