import { MotionBlurPostProcess } from "@babylonjs/core/PostProcesses/motionBlurPostProcess";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Scene } from "@babylonjs/core/scene";
import type { TargetCamera } from "@babylonjs/core/Cameras/targetCamera";
import { motionBlur as M, type QualityTier } from "../config/graphics.ts";

/**
 * Camera motion blur (screen-based, native WGSL): per-pixel motion is reconstructed from the
 * depth in the prepass (shared with SSR, so no extra scene pass) and the previous
 * frame's view-projection. Only camera motion blurs, not the robot's own animation.
 *
 * It stays attached permanently in a fixed slot after SSR: detaching/re-attaching rebuilt the
 * post-process chain and prepass (hitches that could make adaptive quality shed SSR). When the
 * camera rests the strength eases to 0, so a still frame is unblurred.
 */
export function createMotionBlur(scene: Scene, camera: TargetCamera, quality: QualityTier): { dispose(): void } | null {
  if (!M.enabled[quality]) return null;
  // forceGeometryBuffer = false: use the prepass renderer SSR already runs (shared depth, no extra scene pass).
  const pp = new MotionBlurPostProcess("motionBlur", scene, 1, camera, undefined, undefined, false, undefined, false, false);
  pp.isObjectBased = false;
  pp.motionStrength = M.strength;
  pp.motionBlurSamples = M.samples[quality];

  // Stays attached in a fixed slot after SSR (re-attaching churns the chain and the prepass).
  // When the camera rests, the strength eases to 0 instead.
  let lastT = performance.now();
  let strength = 0;
  const prevPos = camera.globalPosition.clone();
  const prevFwd = camera.getDirection(Vector3.Forward()).clone();
  const fwd = new Vector3();
  pp.motionStrength = 0;
  const obs = scene.onBeforeRenderObservable.add(() => {
    const now = performance.now();
    const dt = Math.max((now - lastT) / 1000, 1e-3);
    lastT = now;
    camera.getDirectionToRef(Vector3.Forward(), fwd);
    const turn = Math.acos(Math.min(1, Math.max(-1, Vector3.Dot(fwd, prevFwd)))) / dt; // rad/s
    const move = Vector3.Distance(camera.globalPosition, prevPos) / dt; // m/s
    prevFwd.copyFrom(fwd);
    prevPos.copyFrom(camera.globalPosition);
    const moving = turn > M.minTurnRate || move > M.minSpeed;
    // Camera cut (teleport/snap): no blur at all, or the whole frame smears.
    if (turn > M.cutTurnRate || move > M.cutSpeed) {
      strength = 0;
      pp.motionStrength = 0;
      return;
    }
    // Fade in fast, out over settleMs, so blur never pops.
    const target = moving ? M.strength : 0;
    const rate = moving ? 1 / 0.05 : 1000 / M.settleMs;
    strength += Math.sign(target - strength) * Math.min(Math.abs(target - strength), rate * dt * M.strength);
    pp.motionStrength = strength;
  });
  return {
    dispose() {
      scene.onBeforeRenderObservable.remove(obs);
      pp.dispose(camera);
    },
  };
}
