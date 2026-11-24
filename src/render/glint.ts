import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { ShaderLanguage } from "@babylonjs/core/Materials/shaderLanguage";
import { Constants } from "@babylonjs/core/Engines/constants";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { UtilityLayerRenderer } from "@babylonjs/core/Rendering/utilityLayerRenderer";
import type { Scene } from "@babylonjs/core/scene";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { TargetCamera } from "@babylonjs/core/Cameras/targetCamera";
import { glint as G, floor as F, lighting } from "../config/graphics.ts";

/**
 * SUN GLINTS: star-shaped glints where the sun's hot spot reflects into the camera, drawn as
 * camera-facing sprites in an overlay pass (a utility layer) so they sit on top of everything,
 * post effects included. Not a screen-wide effect: two small quads.
 *
 *  - Robot: for each glossy face of the head we find how far the sun/camera half-vector is from
 *    the face's cone of normals, and evaluate the specular highlight brightness there (GGX
 *    falloff). A hard knee maps brightness to glint strength, so it snaps from 0 to 100 % within
 *    about a degree; the brighter the hot spot, the stronger the glint. Shown at the mirror point.
 *  - Floor: the sun's mirror image on the lacquered tiles (glint off on the matte grid lines,
 *    in the robot's shadow, behind the robot, and faded by fog). Grazing views are brighter (Fresnel).
 */

const vertex = /* wgsl */ `
#include<sceneUboDeclaration>
#include<meshUboDeclaration>
attribute position : vec3<f32>;
attribute uv : vec2<f32>;
varying vUV : vec2<f32>;
@vertex
fn main(input : VertexInputs) -> FragmentInputs {
  vertexOutputs.position = scene.viewProjection * mesh.world * vec4<f32>(vertexInputs.position, 1.0);
  vertexOutputs.vUV = vertexInputs.uv;
}
`;

const fragment = /* wgsl */ `
varying vUV : vec2<f32>;
uniform color : vec3<f32>;
uniform intensity : f32;
uniform rotation : f32;
uniform rays : f32;
uniform dispersion : f32;
const PI = 3.14159265;

// One star channel: soft core + tapered rays. 'len' scales ray length (per colour channel).
fn star(p : vec2<f32>, len : f32, axes : i32) -> f32 {
  let r = length(p);
  let a = atan2(p.y, p.x) + uniforms.rotation;
  var v = exp(-r * r * 38.0) * 0.9 + exp(-r * 4.5) * 0.22;
  for (var k = 0; k < axes; k++) {
    let ang = a - f32(k) * PI / f32(axes);
    let along = abs(cos(ang)) * r / len;
    let perp = abs(sin(ang)) * r;
    // Taper: the ray narrows and fades smoothly to nothing at its tip.
    let t = clamp(along, 0.0, 1.0);
    let width = mix(0.045, 0.006, t);
    let fade = (1.0 - t) * (1.0 - t) * (1.0 - smoothstep(0.75, 1.0, t));
    v += exp(-(perp * perp) / (width * width)) * fade * 0.75;
  }
  return v;
}

@fragment
fn main(input : FragmentInputs) -> FragmentOutputs {
  let p = (fragmentInputs.vUV - vec2<f32>(0.5)) * 2.0;
  let axes = i32(uniforms.rays * 0.5);
  // Colour separation: red rays reach a little further than green, blue a little shorter
  // (lens dispersion), giving coloured fringes toward the tips.
  let d = uniforms.dispersion;
  let rgb = vec3<f32>(star(p, 0.95 * (1.0 + d), axes), star(p, 0.95, axes), star(p, 0.95 * (1.0 - d), axes));
  let edge = 1.0 - smoothstep(0.85, 1.0, length(p));
  fragmentOutputs.color = vec4<f32>(uniforms.color * rgb * uniforms.intensity * edge, 1.0);
}
`;

interface Face {
  center: Vector3;
  normal: Vector3;
  /** Half-size of the face (m) and the half-angle of its cone of normals (rad). */
  halfSize: number;
  spread: number;
  /** Relative glossiness (the glass visor flares more than the painted shell). */
  gloss: number;
}

export interface Glints {
  update(): void;
  /** Current strengths 0..1 (debug/tests). */
  readonly robot: number;
  readonly floor: number;
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** GGX highlight brightness relative to its peak, `off` radians away from perfect alignment. */
function ggxFalloff(off: number, alpha: number): number {
  const c = Math.cos(off);
  const a2 = alpha * alpha;
  const d = c * c * (a2 - 1) + 1;
  return (a2 * a2) / (d * d);
}

export function createGlints(scene: Scene, camera: TargetCamera, head: TransformNode, robotRoot: TransformNode, toSun: Vector3): Glints {
  // Overlay pass: rendered after the main scene and its post-processing, no shared depth.
  const layer = new UtilityLayerRenderer(scene, false);
  const overlay = layer.utilityLayerScene;

  const makeSprite = (name: string) => {
    const mat = new ShaderMaterial(
      name,
      overlay,
      { vertexSource: vertex, fragmentSource: fragment },
      {
        attributes: ["position", "uv"],
        uniforms: ["color", "intensity", "rotation", "rays", "dispersion"],
        uniformBuffers: ["Scene", "Mesh"],
        shaderLanguage: ShaderLanguage.WGSL,
        needAlphaBlending: true,
      },
    );
    mat.alphaMode = Constants.ALPHA_ADD;
    mat.disableDepthWrite = true;
    mat.depthFunction = Constants.ALWAYS;
    mat.backFaceCulling = false;
    mat.setColor3("color", new Color3(G.color[0], G.color[1], G.color[2]));
    mat.setFloat("rays", G.rays);
    mat.setFloat("intensity", 0);
    mat.setFloat("rotation", G.rotation);
    mat.setFloat("dispersion", G.dispersion);
    const mesh = CreatePlane(name, { size: 1 }, overlay);
    mesh.material = mat;
    mesh.billboardMode = Mesh.BILLBOARDMODE_ALL;
    mesh.isPickable = false;
    mesh.isVisible = false;
    mesh.alwaysSelectAsActiveMesh = true;
    return { mesh, mat };
  };
  const robotSprite = makeSprite("glintRobot");
  const floorSprite = makeSprite("glintFloor");

  // Glossy faces of the head, in head-local space. Visor = the glass screen.
  const faces: Face[] = [
    { center: new Vector3(0, -0.005, 0.285), normal: new Vector3(0, 0, 1), halfSize: 0.17, spread: 0.32, gloss: 1 },
    { center: new Vector3(0, 0.245, 0), normal: new Vector3(0, 1, 0), halfSize: 0.2, spread: 0.36, gloss: 0.8 },
    { center: new Vector3(0.31, 0, 0), normal: new Vector3(1, 0, 0), halfSize: 0.16, spread: 0.34, gloss: 0.8 },
    { center: new Vector3(-0.31, 0, 0), normal: new Vector3(-1, 0, 0), halfSize: 0.16, spread: 0.34, gloss: 0.8 },
    { center: new Vector3(0, 0, -0.27), normal: new Vector3(0, 0, -1), halfSize: 0.18, spread: 0.34, gloss: 0.8 },
  ];
  const L = toSun.normalizeToNew();
  const chain: TransformNode[] = [];
  for (let node: TransformNode | null = head; node; node = node.parent as TransformNode | null) chain.unshift(node);
  const c = new Vector3();
  const n = new Vector3();
  const V = new Vector3();
  const H = new Vector3();
  const best = new Vector3();
  const tangent = new Vector3();
  const pt = new Vector3();
  let robotStrength = 0;
  let floorStrength = 0;

  /** World size that keeps a sprite at `fraction` of the screen height at distance `d`. */
  const screenSize = (fraction: number, d: number) => fraction * 2 * d * Math.tan(camera.fov / 2);
  /** Hard knee: brightness below `threshold` gives nothing, `threshold + knee` and above full blast. */
  const knee = (b: number) => smooth(G.threshold, G.threshold + G.knee, b);

  const place = (s: { mesh: Mesh; mat: ShaderMaterial }, at: Vector3, strength: number, fraction: number, rotationOffset: number) => {
    s.mesh.isVisible = strength > 0.002;
    if (!s.mesh.isVisible) return;
    s.mesh.position.copyFrom(at);
    // No fake animation: size and brightness follow only the real highlight strength.
    const d = Vector3.Distance(camera.globalPosition, at);
    s.mesh.scaling.setAll(screenSize(fraction, d) * (0.55 + 0.45 * strength));
    s.mat.setFloat("intensity", G.intensity * strength);
    s.mat.setFloat("rotation", G.rotation + rotationOffset);
  };

  return {
    get robot() {
      return robotStrength;
    },
    get floor() {
      return floorStrength;
    },
    update() {
      for (const node of chain) node.computeWorldMatrix(true);
      camera.computeWorldMatrix();
      const camPos = camera.globalPosition;

      // ---- Robot: brightest sun hot spot on the head ----
      let top = 0;
      const wm = head.getWorldMatrix();
      for (const f of faces) {
        Vector3.TransformCoordinatesToRef(f.center, wm, c);
        Vector3.TransformNormalToRef(f.normal, wm, n);
        n.normalize();
        camPos.subtractToRef(c, V);
        V.normalize();
        const nl = Vector3.Dot(n, L);
        if (Vector3.Dot(n, V) < 0.05 || nl < 0.05) continue;
        L.addToRef(V, H);
        H.normalize();
        const hn = Vector3.Dot(H, n);
        // How far the needed normal lies outside the face's curvature cone -> highlight brightness.
        const off = Math.max(0, Math.acos(Math.min(1, hn)) - f.spread);
        const fresnel = Math.pow(1 - Math.max(0, Vector3.Dot(V, H)), 5);
        const brightness = ggxFalloff(off, G.robotRoughness) * f.gloss * Math.min(1, nl * 3) * (0.85 + 0.6 * fresnel);
        const k = knee(brightness) * Math.min(1, brightness);
        if (k > top) {
          top = k;
          // Mirror point: where the face's normal equals H (spherical-cap approximation).
          H.subtractToRef(n.scale(hn), tangent);
          tangent.scaleInPlace(f.halfSize / Math.sin(f.spread));
          const len = tangent.length();
          if (len > f.halfSize) tangent.scaleInPlace(f.halfSize / len);
          best.copyFrom(c).addInPlace(tangent);
        }
      }
      robotStrength = top;
      place(robotSprite, best, top, G.robotScreenSize, 0);

      // ---- Floor: the sun's mirror image on the lacquered tiles ----
      floorStrength = 0;
      if (L.y > 0.01 && camPos.y > 0.05) {
        // Mirror image of the sun seen from the camera: direction (Lx, -Ly, Lz) hits y = 0.
        const t = camPos.y / L.y;
        pt.set(camPos.x + L.x * t, 0, camPos.z + L.z * t);
        // Matte grid lines (minor every metre, major on tile edges) show no glint.
        const lineDist = (v: number) => Math.abs(v - Math.round(v));
        const major = (v: number) => Math.abs(v - Math.round(v / F.tileSize) * F.tileSize);
        const px = F.tileSize / 512; // metres per texel
        const onLine =
          Math.min(lineDist(pt.x), lineDist(pt.z)) < (F.minorLineWidth / 2) * px ||
          Math.min(major(pt.x), major(pt.z)) < (F.majorLineWidth / 2) * px;
        // In the robot's shadow? (shadow of its body centre along the sun direction)
        const rp = robotRoot.position;
        const bodyY = 0.7 + rp.y;
        const sx = rp.x - (L.x * bodyY) / L.y;
        const sz = rp.z - (L.z * bodyY) / L.y;
        const shade = smooth(0.25, 0.45, Math.hypot(pt.x - sx, pt.z - sz));
        // Hidden behind the robot? (distance from the robot to the camera -> glint line)
        const bx = rp.x - camPos.x;
        const by = bodyY - camPos.y;
        const bz = rp.z - camPos.z;
        const lx = pt.x - camPos.x;
        const ly = -camPos.y;
        const lz = pt.z - camPos.z;
        const u = (bx * lx + by * ly + bz * lz) / (lx * lx + ly * ly + lz * lz);
        const miss = Math.hypot(bx - lx * u, by - ly * u, bz - lz * u);
        const visible = u > 0 && u < 1 ? smooth(0.35, 0.55, miss) : 1;
        const fog = Math.exp(-Math.pow(lighting.fogDensity * t, 2));
        const grazing = 1 - camPos.y / Math.hypot(lx, ly, lz);
        const fresnel = 0.04 + 0.96 * Math.pow(grazing, 5);
        const brightness = (onLine ? 0 : 1) * shade * (0.55 + 0.45 * Math.min(1, fresnel * 4)) * fog;
        floorStrength = knee(brightness) * brightness * visible * G.floorIntensity;
      }
      place(floorSprite, pt, floorStrength, G.floorScreenSize, 0.25);
    },
  };
}
