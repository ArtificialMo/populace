import { TargetCamera } from "@babylonjs/core/Cameras/targetCamera";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Scene } from "@babylonjs/core/scene";
import { camera as C } from "../config/tuning.ts";
import { Spring, angleDelta, clamp, damp, dampFactor, lerp, stepAngle } from "../core/math.ts";
import type { InputFrame } from "../input/types.ts";

export interface FollowTarget {
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number;
  speed: number;
  runBlend: number;
  grounded: boolean;
  landed: number;
}

/**
 * Third-person orbit camera: mouse/stick orbit, smoothed follow with separate
 * vertical damping (jumps feel big), velocity look-ahead, gentle auto-follow
 * behind the robot, sprint FOV kick and a small landing dip.
 */
export class FollowCamera {
  readonly camera: TargetCamera;
  yaw: number;
  pitch: number = C.defaultPitch;
  distance: number = C.distance;
  /** Debug/test switch for automatic re-centring behind the robot. */
  autoFollow = true;
  private pivot = new Vector3();
  private lookAhead = new Vector3();
  private lastManual = -Infinity;
  private time = 0;
  private dip = new Spring(0, 3.5, 0.55);
  private distanceSmoothed: number = C.distance;
  private tmp = new Vector3();
  private targetTmp = new Vector3();

  constructor(scene: Scene, initialYaw = 0) {
    this.yaw = initialYaw;
    this.camera = new TargetCamera("followCam", new Vector3(0, 2, -5), scene);
    this.camera.minZ = 0.08;
    this.camera.maxZ = 1400;
    this.camera.fov = C.fov;
    scene.activeCamera = this.camera;
  }

  snap(t: FollowTarget): void {
    this.pivot.set(t.x, t.y + C.pivotHeight, t.z);
    this.lookAhead.setAll(0);
    this.place(0);
  }

  update(input: InputFrame, t: FollowTarget, dt: number): void {
    this.time += dt;
    const manual = Math.abs(input.lookYaw) + Math.abs(input.lookPitch) > 1e-5;
    if (manual) this.lastManual = this.time;
    this.yaw += input.lookYaw;
    this.pitch = clamp(this.pitch + input.lookPitch, C.minPitch, C.maxPitch);
    this.distance = clamp(this.distance + input.zoom, C.minDistance, C.maxDistance);
    this.distanceSmoothed = damp(this.distanceSmoothed, this.distance, 10, dt);

    // Auto-follow: drift behind the robot while it moves, unless the player is steering the camera
    // or the robot is running toward the camera (a 180° whip would be disorienting).
    if (this.autoFollow && C.autoFollowRate > 0 && this.time - this.lastManual > C.autoFollowDelay && t.speed > 0.5 && t.grounded) {
      const d = angleDelta(this.yaw, t.yaw);
      if (Math.abs(d) < 2.2) {
        const rate = C.autoFollowRate * clamp(t.speed / 4, 0.2, 1) * (Math.abs(d) / 1.2);
        this.yaw = stepAngle(this.yaw, t.yaw, rate * dt);
      }
    }

    const ahead = C.lookAhead;
    this.lookAhead.x = damp(this.lookAhead.x, t.vx * ahead, 2.5, dt);
    this.lookAhead.z = damp(this.lookAhead.z, t.vz * ahead, 2.5, dt);
    const kx = dampFactor(C.followSharpness, dt);
    const ky = dampFactor(C.followSharpnessVertical, dt);
    this.pivot.x = lerp(this.pivot.x, t.x + this.lookAhead.x, kx);
    this.pivot.z = lerp(this.pivot.z, t.z + this.lookAhead.z, kx);
    // Follow the ground height tightly, the jump arc loosely.
    const targetY = t.y + C.pivotHeight;
    this.pivot.y = lerp(this.pivot.y, targetY, t.grounded ? Math.max(ky, kx * 0.6) : ky);

    if (t.landed > 4) this.dip.impulse(-Math.min(t.landed, 20) * 0.035);
    this.place(dt);
    this.camera.fov = damp(this.camera.fov, lerp(C.fov, C.fovRun, t.runBlend), 4, dt);
  }

  private place(dt: number): void {
    const dip = dt > 0 ? this.dip.update(0, dt) : 0;
    const cp = Math.cos(this.pitch);
    const d = this.distanceSmoothed;
    const fx = Math.sin(this.yaw);
    const fz = Math.cos(this.yaw);
    const pos = this.tmp.set(this.pivot.x - fx * d * cp, this.pivot.y + d * Math.sin(this.pitch) + dip, this.pivot.z - fz * d * cp);
    pos.y = Math.max(pos.y, 0.25);
    this.camera.position.copyFrom(pos);
    this.targetTmp.set(this.pivot.x, this.pivot.y + dip * 0.5, this.pivot.z);
    this.camera.setTarget(this.targetTmp);
  }
}
