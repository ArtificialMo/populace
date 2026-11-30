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
 * SUN GLINTS: photographic glare where the sun's hot spot reflects into the camera, drawn as
 * camera-facing sprites in an overlay pass (a utility layer) so they sit on top of everything,
 * post effects included. Not a screen-wide effect: a handful of small quads.
 *
 * Where: the robot's head (the face whose curvature can mirror the sun to the camera, evaluated
 * with a GGX highlight falloff) and the floor (the sun's mirror image on the lacquered tiles).
 * Highlight brightness becomes glare energy in two tiers: a small glare for weak, grazing or
 * distant hot spots, and a hard knee that jumps to full blast when everything lines up. Energy then drives every lens component, like a real photograph:
 *  - core and veiling glow grow with energy;
 *  - six diffraction spikes (a six-blade aperture) lengthen and brighten, taper to their tips,
 *    and separate into colour (dispersion);
 *  - a faint rainbow halo ring appears on strong hits;
 *  - lens ghosts: tinted aperture-shaped discs on the line from the glint through the screen
 *    centre, sliding as the glint moves.
 * No fake animation: everything follows the real sun, surface and camera geometry.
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

const starFragment = /* wgsl */ `
varying vUV : vec2<f32>;
uniform color : vec3<f32>;
uniform energy : f32;
uniform rotation : f32;
uniform rays : f32;
uniform dispersion : f32;
const PI = 3.14159265;

// One colour channel of the glare; 'k' scales the radius per channel (dispersion).
fn glare(p0 : vec2<f32>, k : f32, e : f32, axes : i32) -> f32 {
  let p = p0 / k;
  let r = length(p);
  let a = atan2(p.y, p.x) + uniforms.rotation;
  // Core (grows with energy) and veiling glow.
  let core = 0.035 + 0.045 * min(e, 1.5);
  var v = exp(-(r * r) / (core * core)) * (0.8 + 0.6 * e);
  v += exp(-r / (0.08 + 0.1 * min(e, 1.5))) * 0.28 * e;
  // Diffraction spikes: length and brightness follow energy; they taper to nothing.
  let len = 0.3 + 0.55 * min(e, 1.4);
  for (var i = 0; i < axes; i++) {
    let ang = a - f32(i) * PI / f32(axes);
    let t = clamp(abs(cos(ang)) * r / len, 0.0, 1.0);
    let perp = abs(sin(ang)) * r;
    let width = mix(0.03, 0.004, t);
    v += exp(-(perp * perp) / (width * width)) * (1.0 - t) * (1.0 - t) * 0.7 * min(e, 1.3);
  }
  // Rainbow halo ring on strong hits.
  let ring = exp(-pow((r - 0.62) / 0.035, 2.0)) * 0.09 * smoothstep(0.6, 1.2, e);
  return v + ring;
}

@fragment
fn main(input : FragmentInputs) -> FragmentOutputs {
  let p = (fragmentInputs.vUV - vec2<f32>(0.5)) * 2.0;
  let axes = i32(uniforms.rays * 0.5);
  let e = uniforms.energy;
  let d = uniforms.dispersion;
  let rgb = vec3<f32>(glare(p, 1.0 + d, e, axes), glare(p, 1.0, e, axes), glare(p, 1.0 - d, e, axes));
  let edge = 1.0 - smoothstep(0.85, 1.0, length(p));
  fragmentOutputs.color = vec4<f32>(uniforms.color * rgb * edge, 1.0);
}
`;

const ghostFragment = /* wgsl */ `
varying vUV : vec2<f32>;
uniform color : vec3<f32>;
uniform energy : f32;
uniform rotation : f32;
@fragment
fn main(input : FragmentInputs) -> FragmentOutputs {
  let p0 = (fragmentInputs.vUV - vec2<f32>(0.5)) * 2.0;
  let c = cos(uniforms.rotation);
  let s = sin(uniforms.rotation);
  let p = abs(vec2<f32>(c * p0.x - s * p0.y, s * p0.x + c * p0.y));
  // Hexagonal aperture shape, soft edge, slightly brighter rim (as real lens ghosts look).
  let hex = max(p.x * 0.8660254 + p.y * 0.5, p.y);
  let body = 1.0 - smoothstep(0.8, 0.95, hex);
  let rim = smoothstep(0.55, 0.9, hex) * body;
  let v = (body * 0.55 + rim * 0.6) * uniforms.energy;
  fragmentOutputs.color = vec4<f32>(uniforms.color * v, 1.0);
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
  /** Current glare energies (debug/tests). */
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

type Sprite = { mesh: Mesh; mat: ShaderMaterial };

export function createGlints(scene: Scene, camera: TargetCamera, head: TransformNode, robotRoot: TransformNode, toSun: Vector3): Glints {
  // Overlay pass: rendered after the main scene and its post-processing, no shared depth.
  const layer = new UtilityLayerRenderer(scene, false);
  const overlay = layer.utilityLayerScene;

  const makeSprite = (name: string, fragmentSource: string, uniforms: string[]): Sprite => {
    const mat = new ShaderMaterial(
      name,
      overlay,
      { vertexSource: vertex, fragmentSource },
      { attributes: ["position", "uv"], uniforms, uniformBuffers: ["Scene", "Mesh"], shaderLanguage: ShaderLanguage.WGSL, needAlphaBlending: true },
    );
    mat.alphaMode = Constants.ALPHA_ADD;
    mat.disableDepthWrite = true;
    mat.depthFunction = Constants.ALWAYS;
    mat.backFaceCulling = false;
    mat.setColor3("color", new Color3(G.color[0], G.color[1], G.color[2]));
    mat.setFloat("energy", 0);
    mat.setFloat("rotation", G.rotation);
    const mesh = CreatePlane(name, { size: 1 }, overlay);
    mesh.material = mat;
    mesh.billboardMode = Mesh.BILLBOARDMODE_ALL;
    mesh.isPickable = false;
    mesh.isVisible = false;
    mesh.alwaysSelectAsActiveMesh = true;
    return { mesh, mat };
  };
  const starUniforms = ["color", "energy", "rotation", "rays", "dispersion"];
  const robotStar = makeSprite("glintRobot", starFragment, starUniforms);
  const floorStar = makeSprite("glintFloor", starFragment, starUniforms);
  for (const s of [robotStar, floorStar]) {
    s.mat.setFloat("rays", G.rays);
    s.mat.setFloat("dispersion", G.dispersion);
  }
  const ghosts = G.ghosts.map((g, i) => {
    const s = makeSprite(`glintGhost${i}`, ghostFragment, ["color", "energy", "rotation"]);
    s.mat.setColor3("color", new Color3(g.color[0], g.color[1], g.color[2]));
    return { ...s, cfg: g };
  });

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
  const tmp = new Vector3();
  const dir = new Vector3();
  let robotEnergy = 0;
  let floorEnergy = 0;

  const tanHalf = () => Math.tan(camera.fov / 2);
  /** World size that keeps a sprite at `fraction` of the screen height at distance `d`. */
  const screenSize = (fraction: number, d: number) => fraction * 2 * d * tanHalf();
  /**
   * Brightness -> glare energy. Two tiers: a small glare that rises softly from `softStart`
   * (weak, grazing or distant hot spots), and a hard knee at `threshold` that jumps to full
   * blast when sun, surface and camera line up.
   */
  const energyOf = (sharp: number, wide: number) =>
    G.softLevel * wide * smooth(G.softStart, G.softStart * 3, wide) + (1 - G.softLevel) * sharp * smooth(G.threshold, G.threshold + G.knee, sharp);
  /** Farther hot spots throw smaller, dimmer glare. */
  const distanceFade = (d: number) => Math.min(1, Math.max(G.minDistanceFade, G.fadeDistance / Math.max(d, 1e-3)));

  const placeStar = (s: Sprite, at: Vector3, energy: number, fraction: number, rotationOffset: number) => {
    s.mesh.isVisible = energy > 0.002;
    if (!s.mesh.isVisible) return;
    s.mesh.position.copyFrom(at);
    const d = Vector3.Distance(camera.globalPosition, at);
    // Bigger, brighter hot spots throw a bigger glare.
    // Perceptual curve: weak hot spots still read as a small star, strong ones go full blast.
    const shown = energy < G.perceptualKnee ? G.perceptualKnee * Math.sqrt(energy / G.perceptualKnee) : energy;
    s.mesh.scaling.setAll(screenSize(fraction, d) * (0.45 + 0.55 * Math.min(shown, 1.5)));
    s.mat.setFloat("energy", shown * G.intensity);
    s.mat.setFloat("rotation", G.rotation + rotationOffset);
  };

  /** Lens ghosts for the strongest glint: along the line from it through the screen centre. */
  const placeGhosts = (at: Vector3, energy: number) => {
    const view = camera.getViewMatrix();
    Vector3.TransformCoordinatesToRef(at, view, tmp);
    const aspect = scene.getEngine().getAspectRatio(camera);
    const th = tanHalf();
    const onScreen = tmp.z > 0.1;
    const nx = onScreen ? tmp.x / (tmp.z * th * aspect) : 0;
    const ny = onScreen ? tmp.y / (tmp.z * th) : 0;
    const show = onScreen && Math.abs(nx) < 1.1 && Math.abs(ny) < 1.1 && energy > G.ghostThreshold;
    const camWorld = camera.getWorldMatrix();
    for (const g of ghosts) {
      g.mesh.isVisible = show;
      if (!show) continue;
      // Ghost position in screen space: glint mirrored through the centre by g.cfg.at.
      const gx = nx * (1 - g.cfg.at);
      const gy = ny * (1 - g.cfg.at);
      dir.set(gx * th * aspect, gy * th, 1);
      Vector3.TransformNormalToRef(dir, camWorld, dir);
      dir.normalize();
      const D = 1.5;
      g.mesh.position.copyFrom(camera.globalPosition).addInPlace(dir.scaleInPlace(D));
      g.mesh.scaling.setAll(screenSize(g.cfg.size, D));
      g.mat.setFloat("energy", g.cfg.strength * Math.min(energy, 1.5) * G.intensity);
      g.mat.setFloat("rotation", G.rotation);
    }
  };

  return {
    get robot() {
      return robotEnergy;
    },
    get floor() {
      return floorEnergy;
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
        // Faces seen edge-on show a foreshortened, smaller highlight.
        const facing = smooth(0.05, 0.45, Vector3.Dot(n, V));
        const light = f.gloss * Math.min(1, nl * 3) * (0.85 + 0.6 * fresnel) * facing;
        // Sharp lobe drives the full-blast tier; a wider lobe gives the small glare off-angle.
        const e = energyOf(ggxFalloff(off, G.robotRoughness) * light, ggxFalloff(off, G.softRoughness) * light) * distanceFade(Vector3.Distance(camPos, c));
        if (e > top) {
          top = e;
          // Mirror point: where the face's normal equals H (spherical-cap approximation).
          tmp.copyFrom(n).scaleInPlace(hn);
          H.subtractToRef(tmp, tangent);
          tangent.scaleInPlace(f.halfSize / Math.sin(f.spread));
          const len = tangent.length();
          if (len > f.halfSize) tangent.scaleInPlace(f.halfSize / len);
          best.copyFrom(c).addInPlace(tangent);
        }
      }
      robotEnergy = top;
      placeStar(robotStar, best, top, G.robotScreenSize, 0);

      // ---- Floor: the sun's mirror image on the lacquered tiles ----
      floorEnergy = 0;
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
        // Grazing views reflect more of the sun (Fresnel), so the glare grows toward the horizon.
        const grazing = 1 - camPos.y / Math.hypot(lx, ly, lz);
        const fresnel = 0.04 + 0.96 * Math.pow(grazing, 5);
        const brightness = (onLine ? 0 : 1) * shade * (0.5 + 0.8 * Math.min(1, fresnel * 3)) * fog;
        floorEnergy = energyOf(brightness, brightness) * visible * distanceFade(t) * G.floorIntensity;
      }
      placeStar(floorStar, pt, floorEnergy, G.floorScreenSize, 0.25);

      // ---- Lens ghosts from whichever glint is strongest ----
      if (robotEnergy >= floorEnergy) placeGhosts(best, robotEnergy);
      else placeGhosts(pt, floorEnergy);
    },
  };
}
