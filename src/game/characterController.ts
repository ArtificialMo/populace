/**
 * Kinematic character controller. Pure TypeScript, no engine dependency:
 * deterministic at a fixed tick, unit tested in tests/unit/controller.test.ts.
 *
 * Responsibilities: acceleration/braking, facing, jump & double jump (coyote time,
 * buffer, variable height), gravity, ground contact, rail grinding, flips/tricks,
 * and the combo meter. Animation, effects, and HUD read its public state.
 */
import { movement as defaultMovement, jumping as defaultJumping, grind as defaultGrind, car as defaultCar, boat as defaultBoat } from "../config/tuning.ts";
import { clamp, lerp, stepAngle, angleDelta, rng } from "../core/math.ts";
import type { InputFrame } from "../input/types.ts";
import type { World } from "./world.ts";
import { findGrindLatch, isApproachingRail, raycastRailTrajectory, sampleRail, type Rail, type RailSample } from "./rails.ts";
import { raycastWater, waterAt, type WaterZone } from "./water.ts";

type Numeric<T> = { -readonly [K in keyof T]: T[K] extends number ? number : T[K] };
export type MovementParams = Numeric<typeof defaultMovement>;
export type JumpParams = Numeric<typeof defaultJumping>;
export type GrindParams = Numeric<typeof defaultGrind>;

export type TrickKind = "frontflip" | "backflip" | "spin360" | "kickflip";

const TRICK_CYCLE: readonly TrickKind[] = ["frontflip", "spin360", "kickflip", "backflip"];

export interface ControllerEvents {
  jumped: boolean;
  /** True on the tick the character performs a mid-air double jump. */
  doubleJumped: boolean;
  /** Impact speed (m/s, positive) if the character landed this tick, else 0. */
  landed: number;
  /** True on the tick the robot latches onto a rail. */
  grindStarted: boolean;
  /** Non-null on the tick a flip or trick starts. */
  trickStarted: TrickKind | null;
  /** True on the tick an on-rail trick lands back on the rail. */
  trickLanded: boolean;
  /** True on the tick a sustained grind crosses a Long Grind bonus milestone. */
  longGrind: boolean;
  /** Final banked combo score (> 0) on the tick a combo finishes and banks. */
  comboBanked: number;
}

export class CharacterController {
  // Public, read-only-by-convention state (animation + camera + fx + HUD read these).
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
  /** Remaining mid-air jumps (resets to 1 on ground contact or rail latch). */
  airJumpsLeft = 1;
  /** 0..1 progress through the quick 360° double-jump flourish spin (0 when inactive). */
  doubleJumpSpin = 0;
  /** True when the robot should be transformed into skateboard mode (approaching/grinding/airborne from a rail). */
  boardMode = false;
  /** True when the robot has sprinted for >2 s and transformed into car mode. */
  carMode = false;
  /** True when on water or raycast predicts entering water (boat transform). */
  boatMode = false;
  /** True while physically floating on a water lagoon. */
  inWater = false;
  /** Continuous seconds spent sprinting on the ground. */
  sprintTimer = 0;

  // Rail grinding & trick state.
  grinding = false;
  grindRail: Rail | null = null;
  grindS = 0;
  grindDir: 1 | -1 = 1;
  grindSpeed = 0;
  /** -1..1 lateral balance lean while grinding. */
  grindLean = 0;
  /** Continuous seconds spent on the current rail grind. */
  grindDuration = 0;
  /** Active flip/spin trick, or null when not performing a trick. */
  trickKind: TrickKind | null = null;
  /** 0..1 progress through the active trick. */
  trickProgress = 0;
  /** Vertical hop offset above the rail during an on-rail trick (m). */
  railHopY = 0;

  // Combo meter state.
  /** Active combo multiplier (0 when no combo is active). */
  combo = 0;
  /** Accumulated base points in the current combo chain. */
  comboPoints = 0;
  /** 0..1 remaining chain window before the combo banks. */
  comboMeter = 0;
  /** Highest banked combo score in this session. */
  bestCombo = 0;
  /** Most recently banked combo score. */
  lastBankedScore = 0;
  /** Last performed trick or grind label for HUD callouts. */
  lastTrickLabel = "";

  readonly events: ControllerEvents = {
    jumped: false,
    doubleJumped: false,
    landed: 0,
    grindStarted: false,
    trickStarted: null,
    trickLanded: false,
    longGrind: false,
    comboBanked: 0,
  };

  private coyote = 0;
  private jumpBuffer = 0;
  private jumping = false;
  /** Remaining brace time before take-off (s); > 0 while crouching to jump. */
  private squat = 0;
  private reLatchTimer = 0;
  private reLatchRailId: string | null = null;
  private trickTimer = 0;
  private trickDuration = 0.54;
  private doubleJumpSpinTimer = 0;
  private launchCarryTimer = 0;
  private carExitTimer = 0;
  private railTrick = false;
  private launchedFromRail = false;
  private longGrindTier = 0;
  private trickIndex = 0;
  private readonly rand = rng(303);
  private readonly sampleBuf: RailSample = { x: 0, y: 0, z: 0, s: 0, tx: 0, ty: 0, tz: 1 };

  private readonly world: World;
  private readonly rails: readonly Rail[];
  private readonly waterZones: readonly WaterZone[];
  move: MovementParams;
  jump: JumpParams;
  grind: GrindParams;

  constructor(
    world: World,
    move: MovementParams = { ...defaultMovement },
    jump: JumpParams = { ...defaultJumping },
    rails: readonly Rail[] = [],
    grindParams: GrindParams = { ...defaultGrind },
    waterZones: readonly WaterZone[] = [],
  ) {
    this.world = world;
    this.move = move;
    this.jump = jump;
    this.rails = rails;
    this.grind = grindParams;
    this.waterZones = waterZones;
  }

  get speed(): number {
    return Math.hypot(this.vx, this.vz);
  }

  /** Total live combo score (`basePoints × multiplier`). */
  get comboScore(): number {
    return this.combo > 0 ? Math.round(this.comboPoints) * this.combo : 0;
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

  get doubleJumpVelocity(): number {
    return Math.sqrt(2 * this.jump.gravity * this.jump.doubleJumpHeight);
  }

  get railJumpVelocity(): number {
    return Math.sqrt(2 * this.jump.gravity * this.grind.jumpHeight);
  }

  teleport(x: number, y: number, z: number, yaw = this.yaw): void {
    this.x = x;
    this.y = y;
    this.z = z;
    this.vx = this.vy = this.vz = 0;
    this.yaw = yaw;
    this.airJumpsLeft = 1;
    this.doubleJumpSpin = 0;
    this.doubleJumpSpinTimer = 0;
    this.launchCarryTimer = 0;
    this.carExitTimer = 0;
    this.boardMode = false;
    this.carMode = false;
    this.boatMode = false;
    this.inWater = false;
    this.sprintTimer = 0;
    this.grinding = false;
    this.grindRail = null;
    this.grindSpeed = 0;
    this.grindLean = 0;
    this.grindDuration = 0;
    this.longGrindTier = 0;
    this.launchedFromRail = false;
    this.trickKind = null;
    this.trickProgress = 0;
    this.railHopY = 0;
    this.combo = 0;
    this.comboPoints = 0;
    this.comboMeter = 0;
  }

  private pickTrick(input: InputFrame, randomPick = false): TrickKind {
    if (randomPick) {
      const idx = Math.floor(this.rand() * TRICK_CYCLE.length) % TRICK_CYCLE.length;
      return TRICK_CYCLE[idx]!;
    }
    if (input.moveY < -0.35) return "backflip";
    if (Math.abs(input.moveX) > 0.45) return "kickflip";
    if (input.moveY > 0.35 && input.sprint > 0.5) return "frontflip";
    const kind = TRICK_CYCLE[this.trickIndex % TRICK_CYCLE.length]!;
    this.trickIndex++;
    return kind;
  }

  private trickName(kind: TrickKind, quick: boolean): string {
    const base =
      kind === "frontflip" ? "FRONTFLIP" : kind === "backflip" ? "BACKFLIP" : kind === "spin360" ? "360 SPIN" : "KICKFLIP";
    return quick ? `QUICK ${base}` : base;
  }

  private startTrick(input: InputFrame, onRail: boolean, quickRandom = false): void {
    const kind = this.pickTrick(input, quickRandom);
    this.trickKind = kind;
    this.trickTimer = 0;
    this.trickDuration = quickRandom ? this.grind.quickTrickDuration : this.grind.trickDuration;
    this.trickProgress = 0;
    this.railTrick = onRail;
    this.combo++;
    this.comboPoints += quickRandom ? 280 : 220;
    this.comboMeter = 1;
    this.lastTrickLabel = this.trickName(kind, quickRandom);
    this.events.trickStarted = kind;
    if (onRail) {
      this.grindSpeed = clamp(this.grindSpeed + this.grind.trickBoost, this.grind.minSpeed, this.grind.maxSpeed);
    } else if (!quickRandom) {
      // Gentle playful hangtime pop so manual mid-air flips read cleanly.
      this.vy = Math.max(this.vy, 2.2);
    }
  }

  private tickComboMeter(dt: number): void {
    if (this.combo <= 0) return;
    if (this.grinding || this.trickKind) {
      this.comboMeter = 1;
      return;
    }
    const drain = this.grounded ? this.grind.comboGroundDrain : this.grind.comboAirDrain;
    this.comboMeter = Math.max(0, this.comboMeter - drain * dt);
    if (this.comboMeter === 0) {
      const banked = this.comboScore;
      this.lastBankedScore = banked;
      if (banked > this.bestCombo) this.bestCombo = banked;
      this.events.comboBanked = banked;
      this.combo = 0;
      this.comboPoints = 0;
    }
  }

  /**
   * Advance one fixed tick.
   * @param input device-agnostic input
   * @param cameraYaw yaw of the camera, so input is camera-relative
   */
  step(input: InputFrame, cameraYaw: number, dt: number): void {
    const m = this.move;
    const j = this.jump;
    const gr = this.grind;
    this.events.jumped = false;
    this.events.doubleJumped = false;
    this.events.landed = 0;
    this.events.grindStarted = false;
    this.events.trickStarted = null;
    this.events.trickLanded = false;
    this.events.longGrind = false;
    this.events.comboBanked = 0;

    if (this.reLatchTimer > 0) {
      this.reLatchTimer = Math.max(0, this.reLatchTimer - dt);
      if (this.reLatchTimer === 0) this.reLatchRailId = null;
    }
    if (this.launchCarryTimer > 0) {
      this.launchCarryTimer = Math.max(0, this.launchCarryTimer - dt);
    }
    if (this.doubleJumpSpinTimer > 0) {
      this.doubleJumpSpinTimer = Math.max(0, this.doubleJumpSpinTimer - dt);
      this.doubleJumpSpin =
        this.doubleJumpSpinTimer > 0 ? clamp(1 - this.doubleJumpSpinTimer / j.doubleJumpSpinDuration, 0, 1) : 0;
    } else {
      this.doubleJumpSpin = 0;
    }

    // Advance active trick timer.
    if (this.trickKind) {
      this.trickTimer += dt;
      this.trickProgress = clamp(this.trickTimer / this.trickDuration, 0, 1);
      if (this.railTrick && this.grinding) {
        this.railHopY = Math.sin(Math.PI * this.trickProgress) * gr.railHopHeight;
      } else {
        this.railHopY = 0;
      }
      if (this.trickTimer >= this.trickDuration) {
        const wasRailTrick = this.railTrick && this.grinding;
        this.trickKind = null;
        this.trickProgress = 0;
        this.railHopY = 0;
        this.railTrick = false;
        if (wasRailTrick) this.events.trickLanded = true;
      }
    } else {
      this.railHopY = 0;
    }

    // --- Grinding state ---
    if (this.grinding && this.grindRail) {
      const rail = this.grindRail;
      // Lateral balance lean for style.
      const targetLean = clamp(input.moveX, -1, 1);
      this.grindLean += (targetLean - this.grindLean) * Math.min(1, dt * 10);

      // Continuous grind points & Long Grind bonus milestones!
      this.grindDuration += dt;
      this.comboPoints += (100 + this.grindSpeed * 12) * dt;
      this.comboMeter = 1;
      const tier = Math.floor(this.grindDuration / gr.longGrindStep);
      if (tier > this.longGrindTier) {
        this.longGrindTier = tier;
        this.combo++;
        this.comboPoints += 150;
        this.lastTrickLabel = "LONG GRIND!";
        this.events.longGrind = true;
      }

      // Jump off the rail immediately (no squat delay) with lateral transfer steering.
      // Preserves `launchedFromRail = true` and `airJumpsLeft = 1` so pressing jump again
      // mid-air performs a double jump + random quick trick!
      if (input.jumpPressed) {
        const sampleNow = sampleRail(rail, this.grindS, this.sampleBuf);
        const rx = Math.cos(cameraYaw);
        const rz = -Math.sin(cameraYaw);
        const fx = Math.sin(cameraYaw);
        const fz = Math.cos(cameraYaw);
        const steerX = rx * input.moveX + fx * input.moveY;
        const steerZ = rz * input.moveX + fz * input.moveY;
        // Preserve & slightly boost forward rail momentum so jumps carry smoothly to the next rail.
        const carrySpeed = Math.max(this.grindSpeed * gr.launchMomentumBoost, gr.minSpeed);
        const horizLen = Math.hypot(sampleNow.tx, sampleNow.tz) || 1;
        this.vx = (sampleNow.tx / horizLen) * this.grindDir * carrySpeed + steerX * 2.4;
        this.vz = (sampleNow.tz / horizLen) * this.grindDir * carrySpeed + steerZ * 2.4;
        this.grinding = false;
        this.grindRail = null;
        this.reLatchRailId = rail.id;
        this.reLatchTimer = gr.reLatchCooldown;
        this.launchCarryTimer = gr.launchCarryTime;
        this.vy = this.railJumpVelocity;
        this.grounded = false;
        this.jumping = true;
        this.coyote = 0;
        this.jumpBuffer = 0;
        this.airJumpsLeft = 1;
        this.launchedFromRail = true;
        this.boardMode = true;
        this.railHopY = 0;
        this.railTrick = false;
        this.events.jumped = true;
        // Integrate this tick after launching off the rail.
        this.x += this.vx * dt;
        this.z += this.vz * dt;
        this.y += this.vy * dt;
        this.airTime += dt;
        return;
      }

      // On-rail flip / trick!
      if (input.trickPressed && !this.trickKind) {
        this.startTrick(input, true, false);
      }

      const sample = sampleRail(rail, this.grindS, this.sampleBuf);
      // Slope acceleration + player push/brake.
      const push = clamp(input.moveY + input.sprint * 0.6, -0.8, 1.2);
      const slopeAcc = -sample.ty * this.grindDir * gr.slopeGravity;
      this.grindSpeed = clamp(this.grindSpeed + (push * gr.accel + slopeAcc) * dt, gr.minSpeed, gr.maxSpeed);

      this.grindS += this.grindDir * this.grindSpeed * dt;

      // Launch cleanly off the end of the rail.
      if (this.grindS <= 0 || this.grindS >= rail.length) {
        const endS = clamp(this.grindS, 0, rail.length);
        const endSample = sampleRail(rail, endS, this.sampleBuf);
        this.x = endSample.x;
        this.y = endSample.y + rail.radius + this.railHopY;
        this.z = endSample.z;
        this.vx = endSample.tx * this.grindDir * this.grindSpeed;
        this.vy = Math.max(endSample.ty * this.grindDir * this.grindSpeed, 2.6);
        this.vz = endSample.tz * this.grindDir * this.grindSpeed;
        this.grinding = false;
        this.grindRail = null;
        this.reLatchRailId = rail.id;
        this.reLatchTimer = gr.reLatchCooldown;
        this.grounded = false;
        this.jumping = false;
        this.coyote = j.coyoteTime;
        this.airJumpsLeft = 1;
        this.launchedFromRail = true;
        this.launchCarryTimer = gr.launchCarryTime;
        this.boardMode = true;
        this.railHopY = 0;
        this.railTrick = false;
        return;
      }

      const nextSample = sampleRail(rail, this.grindS, this.sampleBuf);
      this.x = nextSample.x;
      this.y = nextSample.y + rail.radius + this.railHopY;
      this.z = nextSample.z;
      this.vx = nextSample.tx * this.grindDir * this.grindSpeed;
      this.vy = nextSample.ty * this.grindDir * this.grindSpeed;
      this.vz = nextSample.tz * this.grindDir * this.grindSpeed;

      const prevYaw = this.yaw;
      const wantYaw = Math.atan2(this.vx, this.vz);
      this.yaw = stepAngle(this.yaw, wantYaw, 18 * dt);
      this.yawRate = angleDelta(prevYaw, this.yaw) / dt;
      this.forwardAccel = 0;
      this.grounded = false;
      this.boardMode = true;
      this.airTime = 0;
      return;
    }

    this.grindLean += (0 - this.grindLean) * Math.min(1, dt * 10);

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
    const targetSpeed =
      mag *
      (this.inWater
        ? defaultBoat.topSpeed
        : this.carMode
          ? defaultCar.topSpeed
          : lerp(m.walkSpeed, m.runSpeed, clamp(input.sprint, 0, 1)));
    const tx = ix * targetSpeed;
    const tz = iz * targetSpeed;

    // --- Car Mode trigger: sprint continuously for > 2 seconds on dry ground to transform into a car! ---
    if (this.grounded && !this.boardMode && !this.boatMode && !this.inWater) {
      const sprintingNow = input.sprint > 0.5 && mag > 0.2 && this.speed > m.walkSpeed * 1.1;
      if (sprintingNow) {
        this.sprintTimer += dt;
        this.carExitTimer = 0;
        if (this.sprintTimer >= defaultCar.sprintTriggerTime) {
          this.carMode = true;
        }
      } else {
        this.sprintTimer = 0;
        if (this.carMode) {
          this.carExitTimer += dt;
          if (this.carExitTimer >= defaultCar.exitGraceTime || this.speed < m.walkSpeed * 0.85) {
            this.carMode = false;
            this.carExitTimer = 0;
          }
        }
      }
    } else if (this.boardMode || this.boatMode || this.inWater) {
      this.carMode = false;
      this.sprintTimer = 0;
      this.carExitTimer = 0;
    }

    // --- Acceleration with braking and turnarounds ---
    const dvx = tx - this.vx;
    const dvz = tz - this.vz;
    const dvLen = Math.hypot(dvx, dvz);
    let rate: number;
    if (this.inWater) {
      rate = targetSpeed < 1e-3 ? defaultBoat.deceleration : defaultBoat.acceleration;
    } else if (targetSpeed < 1e-3) rate = m.groundDeceleration;
    else if (this.vx * tx + this.vz * tz < 0) rate = m.turnaroundDeceleration;
    else rate = this.carMode ? defaultCar.acceleration : m.groundAcceleration;
    if (!this.grounded) {
      rate *= m.airControl;
      // After launching off a rail, preserve forward momentum unless the player actively brakes backward.
      if (this.launchCarryTimer > 0 && this.vx * tx + this.vz * tz >= 0 && this.speed > targetSpeed) {
        rate *= 0.12;
      }
    }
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
    const turnRate = this.inWater
      ? defaultBoat.turnRate
      : this.carMode
        ? defaultCar.turnRate
        : lerp(m.turnRateSlow, m.turnRateFast, clamp(speed / m.runSpeed, 0, 1));
    this.yaw = stepAngle(this.yaw, wantYaw, turnRate * dt * (this.grounded ? 1 : 0.6));
    this.yawRate = angleDelta(prevYaw, this.yaw) / dt;
    const fwd = this.vx * Math.sin(this.yaw) + this.vz * Math.cos(this.yaw);
    this.forwardAccel = (fwd - prevFwd) / dt;

    // --- Dedicated manual mid-air flip / trick ---
    if (!this.grounded && !this.trickKind && input.trickPressed) {
      this.startTrick(input, false, false);
    }

    // --- Jump & Double Jump: buffer + coyote time ---
    if (input.jumpPressed) this.jumpBuffer = j.jumpBuffer;
    else this.jumpBuffer = Math.max(0, this.jumpBuffer - dt);
    this.coyote = this.grounded ? j.coyoteTime : Math.max(0, this.coyote - dt);

    // Mid-air double jump when airborne past coyote time with an air jump available!
    // If the jump came from a rail, also perform a random quick trick!
    let didDoubleJump = false;
    if (!this.grounded && input.jumpPressed && this.coyote <= 0 && this.airJumpsLeft > 0) {
      this.airJumpsLeft--;
      this.vy = this.doubleJumpVelocity;
      this.jumping = true;
      this.jumpBuffer = 0;
      this.squat = 0;
      this.events.jumped = true;
      this.events.doubleJumped = true;
      didDoubleJump = true;
      if (this.launchedFromRail && !this.trickKind) {
        this.startTrick(input, false, true);
      } else {
        // Quick little 360° flourish on every standard double jump!
        this.doubleJumpSpinTimer = j.doubleJumpSpinDuration;
        this.doubleJumpSpin = 1e-3;
      }
    }

    // A jump pressed on the ground braces first (squat), then launches. Coyote jumps (already
    // off the ground) launch at once: there is nothing to push against.
    let launch = false;
    if (!didDoubleJump) {
      if (this.squat > 0) {
        this.squat -= dt;
        if (this.squat <= 0) launch = true;
      } else if (this.jumpBuffer > 0 && this.coyote > 0) {
        this.jumpBuffer = 0;
        if (this.grounded && j.jumpSquat > 0) this.squat = j.jumpSquat;
        else launch = true;
      }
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
    const prevY = this.y;
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    this.y += this.vy * dt;

    // --- Rail latch check (while airborne and not rising too steeply) ---
    if (!this.grounded && this.rails.length > 0 && this.vy <= 3.1) {
      const latch = findGrindLatch(
        this.rails,
        this.x,
        this.y,
        this.z,
        prevY,
        gr.latchRadius,
        gr.latchHeightAbove,
        gr.latchHeightBelow,
        this.reLatchRailId,
      );
      if (latch) {
        const pt = latch.point;
        const proj = this.vx * pt.tx + this.vz * pt.tz;
        const faceProj = Math.sin(this.yaw) * pt.tx + Math.cos(this.yaw) * pt.tz;
        this.grindDir = (Math.abs(proj) > 0.25 ? proj : faceProj) >= 0 ? 1 : -1;
        this.grindSpeed = clamp(Math.max(Math.abs(proj), this.speed) + gr.latchMomentumBoost, gr.minSpeed, gr.maxSpeed);
        this.grindRail = latch.rail;
        this.grindS = latch.s;
        this.grinding = true;
        this.boardMode = true;
        this.carMode = false;
        this.boatMode = false;
        this.inWater = false;
        this.sprintTimer = 0;
        this.doubleJumpSpinTimer = 0;
        this.doubleJumpSpin = 0;
        this.grindDuration = 0;
        this.longGrindTier = 0;
        this.launchedFromRail = false;
        this.airJumpsLeft = 1;
        this.x = pt.x;
        this.y = pt.y + latch.rail.radius;
        this.z = pt.z;
        this.vx = pt.tx * this.grindDir * this.grindSpeed;
        this.vy = pt.ty * this.grindDir * this.grindSpeed;
        this.vz = pt.tz * this.grindDir * this.grindSpeed;
        this.yaw = Math.atan2(this.vx, this.vz);
        this.grounded = false;
        this.jumping = false;
        this.airTime = 0;
        this.squat = 0;
        // Landing a mid-air trick directly onto a rail keeps the combo going with a speed boost!
        if (this.trickKind) {
          this.trickKind = null;
          this.trickProgress = 0;
          this.railTrick = false;
          this.grindSpeed = clamp(this.grindSpeed + gr.trickBoost, gr.minSpeed, gr.maxSpeed);
        }
        this.combo++;
        this.comboPoints += this.combo > 1 ? 200 : 100;
        this.comboMeter = 1;
        this.lastTrickLabel = this.combo > 1 ? "RAIL TRANSFER" : "RAIL GRIND";
        this.events.grindStarted = true;
        return;
      }
    }

    // --- Ground & Water surface contact ---
    const waterZone = this.waterZones.length > 0 ? waterAt(this.waterZones, this.x, this.z) : null;
    const hit = this.world.groundAt(this.x, this.z);
    const surfaceHeight = waterZone ? waterZone.surfaceY : (hit ? hit.height : -Infinity);
    if (hit || waterZone) {
      if (this.y <= surfaceHeight) {
        if (!this.grounded) {
          this.events.landed = Math.max(0, -this.vy);
          this.trickKind = null;
          this.trickProgress = 0;
          this.railHopY = 0;
          this.railTrick = false;
        }
        this.y = surfaceHeight;
        this.vy = 0;
        this.grounded = true;
        this.inWater = waterZone !== null;
        this.jumping = false;
        this.airTime = 0;
        this.airJumpsLeft = 1;
        this.launchedFromRail = false;
        this.launchCarryTimer = 0;
        this.doubleJumpSpinTimer = 0;
        this.doubleJumpSpin = 0;
        this.boardMode = false;
      } else if (this.grounded && this.y - surfaceHeight < 0.08 && this.vy <= 0) {
        this.y = surfaceHeight; // stick to gentle slopes/water
        this.inWater = waterZone !== null;
      } else {
        this.grounded = false;
        this.inWater = false;
      }
    } else {
      this.grounded = false;
      this.inWater = false;
    }

    // --- Predictive raycasts to enter & exit transforms BEFORE reaching rails, ground, or water ---
    const lookahead = defaultBoat.raycastLookahead;
    const waterRay =
      this.waterZones.length > 0
        ? raycastWater(this.waterZones, this.x, this.z, this.vx, this.vz, lookahead)
        : { hitWater: false, leavingWater: false };

    if (!this.grounded && !this.grinding) {
      const fallG = j.gravity * j.fallGravityMultiplier;
      const railRayHit =
        this.rails.length > 0 &&
        (isApproachingRail(this.rails, this.x, this.y, this.z, 1.35, 1.15, 0.8, this.reLatchRailId) ||
          raycastRailTrajectory(
            this.rails,
            this.x,
            this.y,
            this.z,
            this.vx,
            this.vy,
            this.vz,
            fallG,
            lookahead,
            0.95,
            this.reLatchRailId,
          ));
      // Ballistic ground raycast: time until touching y = 0.
      const disc = this.vy * this.vy + 2 * fallG * Math.max(0, this.y);
      const timeToGround = (this.vy + Math.sqrt(disc)) / fallG;
      const landingX = this.x + this.vx * timeToGround;
      const landingZ = this.z + this.vz * timeToGround;
      const landingInWater = this.waterZones.length > 0 && waterAt(this.waterZones, landingX, landingZ) !== null;
      const approachingDryGround = timeToGround <= lookahead && this.vy < 1.5 && !landingInWater && !railRayHit;

      if (railRayHit) {
        this.boardMode = true;
        this.boatMode = false;
        this.carMode = false;
      } else if (landingInWater && timeToGround <= lookahead + 0.15) {
        this.boatMode = true;
        this.boardMode = false;
        this.carMode = false;
      } else {
        this.boardMode = this.launchedFromRail && !approachingDryGround;
        this.boatMode = false;
        if (this.boardMode) this.carMode = false;
      }
    } else if (this.grounded) {
      this.boardMode = false;
      // Predictive water raycast on the surface: transform into boat BEFORE entering water,
      // and transform back to robot BEFORE reaching dry shore!
      if (this.inWater) {
        this.boatMode = !waterRay.leavingWater;
      } else {
        this.boatMode = waterRay.hitWater;
      }
      if (this.boatMode) this.carMode = false;
    }

    this.tickComboMeter(dt);
  }
}
