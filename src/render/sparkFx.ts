/**
 * MASSIVE FLASHY GRINDING SPARKS (WGSL, single draw call via thin instances).
 *
 * Renders velocity-stretched glowing spark streaks + incandescent contact flares
 * using additive blending so overlapping sparks bloom into a blinding white-gold
 * and coral-orange shower. Sparks shoot backward from the grinding shoes, arc
 * under gravity, and bounce/skitter across the glossy floor.
 *
 * When no sparks are alive, `mesh.isVisible = false` → 0 draw calls.
 */
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { ShaderLanguage } from "@babylonjs/core/Materials/shaderLanguage";
import { Constants } from "@babylonjs/core/Engines/constants";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { Scene } from "@babylonjs/core/scene";
import { rng } from "../core/math.ts";

const sparkVertex = /* wgsl */ `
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
varying vFlare : f32;

@vertex
fn main(input : VertexInputs) -> FragmentInputs {
  let center = vertexInputs.world3.xyz;
  // world0.xyz encodes the 3D streak vector (0 = isotropic radial contact flare).
  let streak = vertexInputs.world0.xyz;
  let width = vertexInputs.world1.x;
  let flare = vertexInputs.world1.y;
  let right = vec3<f32>(uniforms.view[0][0], uniforms.view[1][0], uniforms.view[2][0]);
  let up = vec3<f32>(uniforms.view[0][1], uniforms.view[1][1], uniforms.view[2][1]);
  let camFwd = vec3<f32>(uniforms.view[0][2], uniforms.view[1][2], uniforms.view[2][2]);

  var w : vec3<f32>;
  if (flare > 0.5) {
    w = center + (right * vertexInputs.position.x + up * vertexInputs.position.y) * width;
  } else {
    let sLen = max(length(streak), 0.001);
    let dir = streak / sLen;
    var side = cross(dir, camFwd);
    let sideLen = length(side);
    if (sideLen < 0.001) {
      side = right;
    } else {
      side = side / sideLen;
    }
    w = center + dir * (vertexInputs.position.x * sLen) + side * (vertexInputs.position.y * width);
  }
  vertexOutputs.position = uniforms.viewProjection * vec4<f32>(w, 1.0);
  vertexOutputs.vUV = vertexInputs.position.xy * 2.0;
  vertexOutputs.vColor = vertexInputs.instanceColor;
  vertexOutputs.vFlare = flare;
}
`;

const sparkFragment = /* wgsl */ `
varying vUV : vec2<f32>;
varying vColor : vec4<f32>;
varying vFlare : f32;

@fragment
fn main(input : FragmentInputs) -> FragmentOutputs {
  let uv = fragmentInputs.vUV;
  var intensity : f32;
  if (fragmentInputs.vFlare > 0.5) {
    // Starburst incandescent contact flash right under the grinding shoes.
    let r2 = dot(uv, uv);
    let core = exp(-r2 * 5.5);
    let crossStar = exp(-abs(uv.x) * 8.0 - abs(uv.y) * 1.8) + exp(-abs(uv.y) * 8.0 - abs(uv.x) * 1.8);
    let edge = 1.0 - smoothstep(0.65, 1.0, r2);
    intensity = (core * 1.5 + crossStar * 0.55) * edge;
  } else {
    // Tapered razor-hot spark streak: brightest at leading tip (x > 0), soft tail behind.
    let r2 = uv.x * uv.x * 1.05 + uv.y * uv.y * 4.5;
    let core = exp(-r2 * 2.4);
    let tip = smoothstep(-1.0, 0.6, uv.x);
    let edge = 1.0 - smoothstep(0.75, 1.0, uv.x * uv.x + uv.y * uv.y);
    intensity = core * (0.45 + 0.75 * tip) * edge;
  }
  let a = intensity * fragmentInputs.vColor.a;
  if (a < 0.004) { discard; }
  // Hot white-core boost where intensity is highest.
  let hot = clamp(intensity * 0.9, 0.0, 1.0);
  let col = mix(fragmentInputs.vColor.rgb, vec3<f32>(1.0, 0.98, 0.9), hot * 0.65);
  fragmentOutputs.color = vec4<f32>(col * a, a);
}
`;

interface SparkParticle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  size: number;
  streak: number;
  flare: boolean;
  /** 0 = golden-white, 1 = electric coral-orange */
  hue: number;
}

export interface SparkFx {
  readonly mesh: Mesh;
  /** Emit continuous grinding shower from `(x, y, z)` traveling along `(vx, vy, vz)`. */
  emitGrind(x: number, y: number, z: number, vx: number, vy: number, vz: number, dt: number): void;
  /** Dramatic radial spark burst (on rail latch or landing a rail trick). */
  burst(x: number, y: number, z: number, count?: number): void;
  /** Swirling energy-ring & starburst visual flourish on every robot <-> vehicle transform. */
  flourish(x: number, y: number, z: number, mode?: "board" | "car" | "boat" | "robot"): void;
  update(dt: number): void;
  dispose(): void;
}

const MAX_SPARKS = 240;

export function createSparkFx(scene: Scene): SparkFx {
  const rand = rng(9021);
  const mat = new ShaderMaterial(
    "grindSparks",
    scene,
    { vertexSource: sparkVertex, fragmentSource: sparkFragment },
    {
      attributes: ["position"],
      uniforms: ["viewProjection", "view"],
      shaderLanguage: ShaderLanguage.WGSL,
      needAlphaBlending: true,
    },
  );
  mat.alphaMode = Constants.ALPHA_ADD;
  mat.disableDepthWrite = true;
  mat.backFaceCulling = false;

  const mesh = CreatePlane("grindSparks", { size: 1 }, scene);
  mesh.material = mat;
  mesh.isPickable = false;
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.isVisible = false;
  mesh.setEnabled(false);

  const matrices = new Float32Array(16 * MAX_SPARKS);
  const colors = new Float32Array(4 * MAX_SPARKS);
  mesh.thinInstanceSetBuffer("matrix", matrices, 16, false);
  mesh.thinInstanceSetBuffer("color", colors, 4, false);

  const pool: SparkParticle[] = Array.from({ length: MAX_SPARKS }, () => ({
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    age: 1e9,
    life: 0.5,
    size: 0.06,
    streak: 0.12,
    flare: false,
    hue: 0,
  }));
  let next = 0;
  let emitAccum = 0;

  const spawn = (
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    life: number,
    size: number,
    streak: number,
    flare = false,
  ) => {
    const p = pool[next]!;
    next = (next + 1) % MAX_SPARKS;
    p.x = x;
    p.y = y;
    p.z = z;
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    p.age = 0;
    p.life = life;
    p.size = size;
    p.streak = streak;
    p.flare = flare;
    p.hue = rand();
  };

  return {
    mesh,
    emitGrind(x, y, z, vx, vy, vz, dt) {
      const speed = Math.hypot(vx, vy, vz);
      const inv = speed > 1e-3 ? 1 / speed : 1;
      const dx = vx * inv;
      const dy = vy * inv;
      const dz = vz * inv;
      // Perpendicular horizontal vector for wide rooster-tail fan-out.
      const sx = -dz;
      const sz = dx;

      // Dense, blazing stream (~220-280 sparks/sec scaled by grind speed).
      const rate = 200 + Math.min(100, speed * 10);
      emitAccum += rate * dt;
      const count = Math.min(18, Math.floor(emitAccum));
      emitAccum -= count;

      for (let i = 0; i < count; i++) {
        const backSpeed = (3.2 + rand() * 5.8) * (0.7 + speed * 0.06);
        const fan = (rand() - 0.5) * 4.6;
        const upSpeed = 1.6 + rand() * 4.2;
        const jitterX = (rand() - 0.5) * 0.12;
        const jitterZ = (rand() - 0.5) * 0.12;
        spawn(
          x + jitterX,
          y + 0.02 + rand() * 0.05,
          z + jitterZ,
          -dx * backSpeed + sx * fan,
          -dy * backSpeed * 0.35 + upSpeed,
          -dz * backSpeed + sz * fan,
          0.32 + rand() * 0.48,
          0.045 + rand() * 0.055,
          0.085 + rand() * 0.075,
          false,
        );
      }

      // Bright flickering starburst contact flare right at the shoe-rail contact point.
      if (count > 0) {
        spawn(
          x - dx * 0.06 + (rand() - 0.5) * 0.08,
          y + 0.04,
          z - dz * 0.06 + (rand() - 0.5) * 0.08,
          0,
          0,
          0,
          0.065 + rand() * 0.045,
          0.55 + rand() * 0.45,
          0,
          true,
        );
      }
    },
    burst(x, y, z, count = 56) {
      // Big hot flash at the burst center.
      spawn(x, y + 0.06, z, 0, 0, 0, 0.14, 1.35, 0, true);
      spawn(x, y + 0.06, z, 0, 0, 0, 0.1, 0.9, 0, true);
      for (let i = 0; i < count; i++) {
        const angle = rand() * Math.PI * 2;
        const elev = 0.25 + rand() * 1.1;
        const sp = 2.8 + rand() * 6.5;
        const ch = Math.cos(elev);
        spawn(
          x + (rand() - 0.5) * 0.1,
          y + 0.04,
          z + (rand() - 0.5) * 0.1,
          Math.cos(angle) * ch * sp,
          Math.sin(elev) * sp + 1.4,
          Math.sin(angle) * ch * sp,
          0.4 + rand() * 0.55,
          0.055 + rand() * 0.065,
          0.095 + rand() * 0.08,
          false,
        );
      }
    },
    flourish(x, y, z, mode = "robot") {
      // Twin hot starburst flashes + swirling 360° helical ring of sparks around the robot!
      spawn(x, y + 0.35, z, 0, 0, 0, 0.26, 1.85, 0, true);
      spawn(x, y + 0.35, z, 0, 0, 0, 0.18, 1.25, 0, true);
      const count = 42;
      const tint = mode === "boat" ? -0.45 : mode === "car" ? 0.35 : 0.1;
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2;
        const r = 0.35 + (i % 3) * 0.12;
        const tangential = 3.4 + rand() * 2.2;
        const radial = 2.2 + rand() * 2.6;
        const vy = 1.8 + (i / count) * 3.2 + rand() * 1.2;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        spawn(
          x + ca * r,
          y + 0.12 + (i / count) * 0.55,
          z + sa * r,
          ca * radial - sa * tangential,
          vy,
          sa * radial + ca * tangential,
          0.38 + rand() * 0.28,
          0.06 + rand() * 0.045,
          0.09 + rand() * 0.05,
          false,
        );
        const p = pool[(next - 1 + MAX_SPARKS) % MAX_SPARKS]!;
        p.hue = Math.max(0, Math.min(1, p.hue + tint));
      }
    },
    update(dt) {
      if (dt <= 0) return;
      const step = Math.min(dt, 1 / 30);
      let live = 0;
      const drag = 1 - Math.min(1, 1.6 * step);

      for (let k = 0; k < MAX_SPARKS; k++) {
        const p = pool[k]!;
        p.age += step;
        const u = p.age / p.life;
        if (u >= 1) continue;

        if (!p.flare) {
          p.vy -= 16.5 * step;
          p.vx *= drag;
          p.vz *= drag;
          p.x += p.vx * step;
          p.y += p.vy * step;
          p.z += p.vz * step;
          // Bounce and skitter across the glossy floor!
          if (p.y < 0.015) {
            p.y = 0.015;
            p.vy = Math.abs(p.vy) * 0.48;
            p.vx *= 0.82;
            p.vz *= 0.82;
          }
        }

        const i = live++;
        const mOff = i * 16;
        // Pack custom instance data into the 4x4 matrix columns read by the WGSL vertex shader:
        // world0.xyz = streak vector, world1.x = width, world1.y = flare flag, world3.xyz = position.
        if (p.flare) {
          const pulse = p.size * (1 - u * 0.45);
          matrices[mOff + 0] = 0;
          matrices[mOff + 1] = 0;
          matrices[mOff + 2] = 0;
          matrices[mOff + 3] = 0;
          matrices[mOff + 4] = pulse;
          matrices[mOff + 5] = 1;
          matrices[mOff + 6] = 0;
          matrices[mOff + 7] = 0;
        } else {
          const streakScale = p.streak * (1 - u * 0.35);
          matrices[mOff + 0] = p.vx * streakScale;
          matrices[mOff + 1] = p.vy * streakScale;
          matrices[mOff + 2] = p.vz * streakScale;
          matrices[mOff + 3] = 0;
          matrices[mOff + 4] = p.size * (1 - u * 0.4);
          matrices[mOff + 5] = 0;
          matrices[mOff + 6] = 0;
          matrices[mOff + 7] = 0;
        }
        matrices[mOff + 8] = 0;
        matrices[mOff + 9] = 0;
        matrices[mOff + 10] = 1;
        matrices[mOff + 11] = 0;
        matrices[mOff + 12] = p.x;
        matrices[mOff + 13] = p.y;
        matrices[mOff + 14] = p.z;
        matrices[mOff + 15] = 1;

        // Blackbody color ramp: blinding white-gold → vivid amber → fiery coral-orange.
        const cOff = i * 4;
        const fade = (1 - u) * (1 - u * 0.25);
        if (p.flare) {
          colors[cOff + 0] = 1.9;
          colors[cOff + 1] = 1.25;
          colors[cOff + 2] = 0.35;
          colors[cOff + 3] = fade * 1.25;
        } else {
          // Shift from blazing gold at birth toward fiery coral-orange embers as the spark cools.
          const cool = Math.min(1, u * 1.25 + p.hue * 0.3);
          colors[cOff + 0] = 1.85;
          colors[cOff + 1] = 1.2 - cool * 0.92;
          colors[cOff + 2] = Math.max(0.02, 0.38 - cool * 0.36);
          colors[cOff + 3] = fade * 1.45;
        }
      }

      mesh.thinInstanceCount = live;
      const active = live > 0;
      if (mesh.isEnabled() !== active) mesh.setEnabled(active);
      mesh.isVisible = active;
      if (active) {
        mesh.thinInstanceBufferUpdated("matrix");
        mesh.thinInstanceBufferUpdated("color");
      }
    },
    dispose() {
      mesh.dispose();
      mat.dispose();
    },
  };
}
