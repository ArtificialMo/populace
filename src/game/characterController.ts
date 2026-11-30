/**
 * Kinematic character controller. Pure TypeScript, no engine dependency:
 * deterministic at a fixed tick, unit tested in tests/unit/controller.test.ts.
 *
 * Responsibilities: acceleration/braking, facing, jump (coyote time, buffer,
 * variable height), gravity, ground contact. Animation reads its public state.
 */
import { movement as defaultMovement, jumping as defaultJumping } from "../config/tuning.ts";
import { clamp, lerp, stepAngle, angleDelta } from "../core/math.ts";
import type { InputFrame } from "../input/types.ts";
import type { World } from "./world.ts";

type Numeric<T> = { -readonly [K in keyof T]: T[K] extends number ? number : T[K] };
export type MovementParams = Numeric<typeof defaultMovement>;
export type JumpParams = Numeric<typeof defaultJumping>;

export interface ControllerEvents {
  jumped: boolean;
  /** Impact speed (m/s, positive) if the character landed this tick, else 0. */
  landed: number;
}

export class CharacterController {
  // Public, read-only-by-convention state (animation + camera read these).
  x = 0;
  y = 0;
  z = 0;
  vx = 0;
  vy = 0;
  vz = 0;
  /** Facing yaw (radians, 0 = +Z, positive turns toward +X). */
  yaw = 0;
  /** Facing angular velocity (rad/s), used for banking. */
  yawRate = 0;
  grounded = true;
  /** Horizontal acceleration this tick along the facing direction (m/s²). */
  forwardAccel = 0;
  /** Seconds since the character last left the ground (0 while grounded). */
  airTime = 0;
  readonly events: ControllerEvents = { jumped: false, landed: 0 };

  private coyote = 0;
  private jumpBuffer = 0;
  private jumping = false;
  /** Remaining brace time before take-off (s); > 0 while crouching to jump. */
  private squat = 0;

  private readonly world: World;
  move: MovementParams;
  jump: JumpParams;

  constructor(world: World, move: MovementParams = { ...defaultMovement }, jump: JumpParams = { ...defaultJumping }) {
    this.world = world;
    this.move = move;
    this.jump = jump;
  }

  get speed(): number {
    return Math.hypot(this.vx, this.vz);
  }

  /** Normalised 0 (walk) .. 1 (full run) for animation blending. */
  get runBlend(): number {
    return clamp((this.speed - this.move.walkSpeed) / (this.move.runSpeed - this.move.walkSpeed), 0, 1);
  }

  /** 0..1 progress through the pre-jump brace (0 when not bracing), for animation. */
  get squatProgress(): number {
    return this.squat > 0 && this.jump.jumpSquat > 0 ? Math.max(1e-3, 1 - this.squat / this.jump.jumpSquat) : 0;
  }

  get jumpVelocity(): number {
    return Math.sqrt(2 * this.jump.gravity * this.jump.jumpHeight);
  }

  teleport(x: number, y: number, z: number, yaw = this.yaw): void {
    this.x = x;
    this.y = y;
    this.z = z;
    this.vx = this.vy = this.vz = 0;
    this.yaw = yaw;
  }

  /**
   * Advance one fixed tick.
   * @param input device-agnostic input
   * @param cameraYaw yaw of the camera, so input is camera-relative
   */
  step(input: InputFrame, cameraYaw: number, dt: number): void {
    const m = this.move;
    const j = this.jump;
    this.events.jumped = false;
    this.events.landed = 0;

    // --- Desired horizontal velocity (camera relative) ---
    const fx = Math.sin(cameraYaw);
    const fz = Math.cos(cameraYaw);
    // right vector in a left-handed, Y-up world
    const rx = Math.cos(cameraYaw);
    const rz = -Math.sin(cameraYaw);
    let ix = rx * input.moveX + fx * input.moveY;
    let iz = rz * input.moveX + fz * input.moveY;
    const rawMag = Math.hypot(ix, iz);
    const mag = Math.min(1, rawMag);
    if (rawMag > 1e-4) {
      const inv = 1 / rawMag;
      ix *= inv;
      iz *= inv;
    }
    const targetSpeed = mag * lerp(m.walkSpeed, m.runSpeed, clamp(input.sprint, 0, 1));
    const tx = ix * targetSpeed;
    const tz = iz * targetSpeed;

    // --- Acceleration with braking and turnarounds ---
    const dvx = tx - this.vx;
    const dvz = tz - this.vz;
    const dvLen = Math.hypot(dvx, dvz);
    let rate: number;
    if (targetSpeed < 1e-3) rate = m.groundDeceleration;
    else if (this.vx * tx + this.vz * tz < 0) rate = m.turnaroundDeceleration;
    else rate = m.groundAcceleration;
    if (!this.grounded) rate *= m.airControl;
    const prevFwd = this.vx * Math.sin(this.yaw) + this.vz * Math.cos(this.yaw);
    if (dvLen > 1e-6) {
      const s = Math.min(1, (rate * dt) / dvLen);
      this.vx += dvx * s;
      this.vz += dvz * s;
    }

    // --- Facing follows intended direction (input), falling back to velocity ---
    const prevYaw = this.yaw;
    const speed = this.speed;
    let wantYaw = this.yaw;
    if (mag > 0.05) wantYaw = Math.atan2(ix, iz);
    else if (speed > 0.3) wantYaw = Math.atan2(this.vx, this.vz);
    const turnRate = lerp(m.turnRateSlow, m.turnRateFast, clamp(speed / m.runSpeed, 0, 1));
    this.yaw = stepAngle(this.yaw, wantYaw, turnRate * dt * (this.grounded ? 1 : 0.6));
    this.yawRate = angleDelta(prevYaw, this.yaw) / dt;
    const fwd = this.vx * Math.sin(this.yaw) + this.vz * Math.cos(this.yaw);
    this.forwardAccel = (fwd - prevFwd) / dt;

    // --- Jump: buffer + coyote time ---
    if (input.jumpPressed) this.jumpBuffer = j.jumpBuffer;
    else this.jumpBuffer = Math.max(0, this.jumpBuffer - dt);
    this.coyote = this.grounded ? j.coyoteTime : Math.max(0, this.coyote - dt);

    // A jump pressed on the ground braces first (squat), then launches. Coyote jumps (already
    // off the ground) launch at once: there is nothing to push against.
    let launch = false;
    if (this.squat > 0) {
      this.squat -= dt;
      if (this.squat <= 0) launch = true;
    } else if (this.jumpBuffer > 0 && this.coyote > 0) {
      this.jumpBuffer = 0;
      if (this.grounded && j.jumpSquat > 0) this.squat = j.jumpSquat;
      else launch = true;
    }
    if (launch) {
      this.squat = 0;
      this.vy = this.jumpVelocity;
      this.vx *= j.jumpMomentumKeep;
      this.vz *= j.jumpMomentumKeep;
      this.grounded = false;
      this.jumping = true;
      this.coyote = 0;
      this.jumpBuffer = 0;
      this.events.jumped = true;
    }

    // --- Gravity (asymmetric for weight; early release = short hop) ---
    if (!this.grounded) {
      let g = j.gravity;
      if (this.vy < 0) g *= j.fallGravityMultiplier;
      else if (this.jumping && !input.jumpHeld) g *= j.lowJumpGravityMultiplier;
      this.vy = Math.max(this.vy - g * dt, -j.terminalVelocity);
      this.airTime += dt;
    }

    // --- Integrate ---
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    this.y += this.vy * dt;

    // --- Ground contact ---
    const hit = this.world.groundAt(this.x, this.z);
    if (hit) {
      if (this.y <= hit.height) {
        if (!this.grounded) this.events.landed = Math.max(0, -this.vy);
        this.y = hit.height;
        this.vy = 0;
        this.grounded = true;
        this.jumping = false;
        this.airTime = 0;
      } else if (this.grounded && this.y - hit.height < 0.05 && this.vy <= 0) {
        this.y = hit.height; // stick to gentle slopes/steps
      } else {
        this.grounded = false;
      }
    } else {
      this.grounded = false;
    }
  }
}
