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
 * Cost control: the post-process is detached from the camera while the view is (nearly)
 * still, so a resting camera costs nothing; a short settle time avoids flicker.
 */
export function createMotionBlur(scene: Scene, camera: TargetCamera, quality: QualityTier): { dispose(): void } | null {
  if (!M.enabled[quality]) return null;
  // forceGeometryBuffer = false: use the prepass renderer SSR already runs (shared depth, no extra scene pass).
  const pp = new MotionBlurPostProcess("motionBlur", scene, 1, camera, undefined, undefined, false, undefined, false, false);
  pp.isObjectBased = false;
  pp.motionStrength = M.strength;
  pp.motionBlurSamples = M.samples[quality];

  let attached = true;
  let slot = -1;
  let stillSince = performance.now();
  let lastT = performance.now();
  const prevPos = camera.globalPosition.clone();
  const prevFwd = camera.getDirection(Vector3.Forward()).clone();
  const fwd = new Vector3();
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
    if (moving) stillSince = now;
    if (moving && !attached) {
      // Re-attach into the slot it left (attachPostProcess fills a null slot), so the
      // camera's post-process list never grows as the blur toggles.
      camera.attachPostProcess(pp, slot);
      attached = true;
    } else if (!moving && attached && now - stillSince > M.settleMs) {
      slot = camera._postProcesses.indexOf(pp);
      camera.detachPostProcess(pp);
      attached = false;
    }
  });
  return {
    dispose() {
      scene.onBeforeRenderObservable.remove(obs);
      pp.dispose(camera);
    },
  };
}
