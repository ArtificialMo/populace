import { WebGPUEngine } from "@babylonjs/core/Engines/webgpuEngine";
import { animation as animTuning } from "../config/tuning.ts";
import { Scene } from "@babylonjs/core/scene";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { simulation } from "../config/tuning.ts";
import { type QualityTier, performance as perfConfig } from "../config/graphics.ts";
import { FixedClock } from "../core/clock.ts";
import { lerp } from "../core/math.ts";
import { InputManager } from "../input/inputManager.ts";
import { KeyboardMouseSource } from "../input/keyboardMouse.ts";
import { GamepadSource } from "../input/gamepad.ts";
import { TouchSource } from "../input/touch.ts";
import { ScriptedSource, type ScriptStep } from "../input/scripted.ts";
import { SHOWCASE_STEPS } from "../debug/showcase.ts";
import { CharacterController } from "./characterController.ts";
import { getDefaultRails, type Rail } from "./rails.ts";
import { getDefaultWaterZones, type WaterZone } from "./water.ts";
import { flatWorld } from "./world.ts";
import { FollowCamera } from "../camera/followCamera.ts";
import { createEnvironment, type Environment } from "../render/environment.ts";
import { createRailsVisual, type RailsVisual } from "../render/railsMesh.ts";
import { createWaterVisual, type WaterVisual } from "../render/waterMesh.ts";
import { createSparkFx, type SparkFx } from "../render/sparkFx.ts";
import { AdaptiveResolution } from "../render/adaptiveResolution.ts";
import { reflections as reflectionConfig } from "../config/graphics.ts";
import { createRobot, type RobotRig } from "../robot/robotModel.ts";
import { createRobotBoat, createRobotCar, createSkateboard, type SkateboardRig } from "../robot/skateboardMesh.ts";
import { addRimLine } from "../render/rimLight.ts";
import { addRobotShading } from "../render/robotShading.ts";
import { createGlints, type Glints } from "../render/glint.ts";
import { createGroundFx, type GroundFx } from "../render/groundFx.ts";
import { createSound, type Sound } from "../audio/sound.ts";
import { groundFx as groundFxConfig } from "../config/graphics.ts";
import { glint as glintConfig } from "../config/graphics.ts";
import { sunDirection } from "../render/environment.ts";
import { RobotAnimator } from "../robot/robotAnimator.ts";

export interface GameOptions {
  canvas: HTMLCanvasElement;
  mobile: boolean;
  quality: QualityTier;
  /** Disable adaptive resolution (benchmarks need a fixed workload). */
  fixedResolution?: number;
  /** Screen-space reflections; undefined = quality-tier default. */
  reflections?: boolean;
}

export interface FrameStats {
  frames: number;
  fps: number;
  frameMs: number;
  cpuMs: number;
  drawCalls: number;
  activeMeshes: number;
  triangles: number;
  renderScale: number;
  refreshHz: number;
}

/**
 * Owns the engine, scene and gameplay systems. One instance per page.
 * Update order per frame: input → fixed-step controller → interpolate →
 * animate → camera → environment follow → render.
 */
export class Game {
  readonly engine: WebGPUEngine;
  readonly scene: Scene;
  readonly controller: CharacterController;
  readonly input: InputManager;
  readonly camera: FollowCamera;
  readonly env: Environment;
  readonly rails: readonly Rail[];
  readonly railsVisual: RailsVisual;
  readonly waterZones: readonly WaterZone[];
  readonly waterVisual: WaterVisual;
  readonly sparkFx: SparkFx;
  readonly robot: RobotRig;
  readonly skateboard: SkateboardRig;
  readonly car: SkateboardRig;
  readonly boat: SkateboardRig;
  readonly animator: RobotAnimator;
  readonly resolution: AdaptiveResolution;
  readonly touch: TouchSource;
  /** SSR pipeline when enabled (see render/reflections.ts). */
  ssr: { isEnabled?: boolean; dispose(): void } | null = null;
  /** Camera motion blur when enabled (see render/motionBlur.ts). */
  motionBlur: { dispose(): void } | null = null;
  private readonly reflectionsReady: Promise<void>;
  private readonly clock = new FixedClock(simulation.tickRate, simulation.maxTicksPerFrame);
  private prev = { x: 0, y: 0, z: 0, yaw: 0 };
  private time = 0;
  private frames = 0;
  /** Dizzy easter egg: recent camera yaw samples (time, unwrapped yaw). */
  private spinLog: Array<[number, number]> = [];
  private spinHead = 0;
  private spinYaw = 0;
  private lastCamYaw: number | null = null;
  private dizzyCooldown = 0;
  private readonly followTargetBuf = { x: 0, y: 0, z: 0, vx: 0, vz: 0, yaw: 0, speed: 0, runBlend: 0, grounded: true, landed: 0 };
  private readonly onResize: () => void;
  /** Sun glint sprite on the robot's head (see render/glint.ts). */
  glint: Glints | null = null;
  /** Footprints, dust and leaves (see render/groundFx.ts). */
  groundFx: GroundFx | null = null;
  /** Procedural sound (see audio/sound.ts). */
  readonly sound: Sound = createSound();
  private wasBracing = false;
  private wasBoardMode = false;
  private wasCarMode = false;
  private wasBoatMode = false;
  private cpuMs = 0;
  private landedAccum = 0;
  private jumpedAccum = false;
  private doubleJumpedAccum = false;
  private grindStartedAccum = false;
  private trickStartedAccum = false;
  private trickLandedAccum = false;
  private longGrindAccum = false;
  private scripted: ScriptedSource | null = null;
  private drawCallsTotal = 0;
  private drawCallsFrame = 0;
  /** Frame listeners (HUD, tests). */
  readonly onFrame: Array<(dt: number) => void> = [];
  /** Release video choreography (updated by future releases to showcase new features). */
  readonly showcaseSteps: ScriptStep[] = SHOWCASE_STEPS;

  static async create(opts: GameOptions): Promise<Game> {
    const engine = new WebGPUEngine(opts.canvas, {
      antialias: (opts.mobile ? perfConfig.msaaSamples.mobile : perfConfig.msaaSamples.desktop) > 1,
      adaptToDeviceRatio: false,
      powerPreference: "high-performance",
      stencil: false,
      audioEngine: false,
      enableAllFeatures: false,
      setMaximumLimits: false,
    });
    await engine.initAsync();
    return new Game(engine, opts);
  }

  private constructor(engine: WebGPUEngine, opts: GameOptions) {
    this.engine = engine;
    engine.useReverseDepthBuffer = true;
    const scene = new Scene(engine);
    this.scene = scene;
    scene.skipPointerMovePicking = true;
    scene.skipPointerDownPicking = true;
    scene.skipPointerUpPicking = true;
    scene.constantlyUpdateMeshUnderPointer = false;
    scene.autoClearDepthAndStencil = true;

    this.env = createEnvironment(scene, opts.quality);
    this.rails = getDefaultRails();
    this.railsVisual = createRailsVisual(scene, this.rails);
    this.waterZones = getDefaultWaterZones();
    this.waterVisual = createWaterVisual(scene, this.waterZones);
    this.sparkFx = createSparkFx(scene);
    this.robot = createRobot(scene);
    this.skateboard = createSkateboard(scene, this.robot.root);
    this.car = createRobotCar(scene, this.robot.root);
    this.boat = createRobotBoat(scene, this.robot.root);
    const nonCasters = new Set<AbstractMesh>(this.robot.eyes);
    for (const m of this.robot.meshes) {
      if (!nonCasters.has(m) && m.name !== "glint") this.env.addShadowCaster(m as AbstractMesh);
    }
    this.env.addShadowCaster(this.skateboard.mesh);
    this.env.addShadowCaster(this.car.mesh);
    this.env.addShadowCaster(this.boat.mesh);
    this.animator = new RobotAnimator(this.robot, this.skateboard, this.car, this.boat);

    this.controller = new CharacterController(flatWorld, undefined, undefined, this.rails, undefined, this.waterZones);
    this.controller.yaw = Math.PI * 0.82; // face the camera slightly at the start — say hello
    this.prev.yaw = this.controller.yaw;
    this.camera = new FollowCamera(scene, 0);
    this.camera.snap(this.followTarget());
    this.glint = glintConfig.enabled ? createGlints(scene, this.camera.camera, this.robot.head, this.robot.root, sunDirection()) : null;
    if (groundFxConfig.enabled[opts.quality]) {
      const fx = createGroundFx(scene, this.camera.camera, this.robot.root, [this.robot.legs[0].ankle, this.robot.legs[1].ankle], opts.quality);
      this.groundFx = fx;
    }
    this.animator.onStep = (leg, w) => {
      this.groundFx?.step(leg, w, this.controller.runBlend);
      this.sound.step(w, this.controller.runBlend);
    };
    this.animator.onAct = (kind) => this.sound.chirp(kind);
    const rm = this.robot.materials;
    addRobotShading([rm.shell, rm.accent, rm.joint, rm.visor]);
    addRimLine([rm.shell, rm.accent, rm.joint, rm.visor], sunDirection());

    // Screen-space reflections are loaded on demand so tiers without SSR never download it.
    this.reflectionsReady =
      (opts.reflections ?? reflectionConfig.enabled[opts.quality])
        ? import("../render/reflections.ts").then(async ({ createReflections }) => {
            const samples = (opts.mobile ? perfConfig.msaaSamples.mobile : perfConfig.msaaSamples.desktop) > 1 ? 4 : 1;
            this.ssr = createReflections(scene, this.camera.camera, opts.quality, this.env.environmentTexture, samples);
            // Camera motion blur shares SSR's prepass depth. Created (and compiled) before the game
            // reports ready, placed after SSR, and never detached (no post-process chain churn).
            const { createMotionBlur } = await import("../render/motionBlur.ts");
            this.motionBlur = createMotionBlur(scene, this.camera.camera, opts.quality);
            // Shed gracefully: first the blur; SSR only if frames are still too slow afterwards.
            let ssrReduced = false;
            this.resolution.onStruggling = () => {
              if (this.motionBlur) {
                console.info("[game] frame budget exceeded at minimum resolution: disabling motion blur");
                this.motionBlur.dispose();
                this.motionBlur = null;
                this.resolution.rearmStruggle();
                return;
              }
              // Before giving up on reflections, make them much cheaper (quarter res, fewer steps).
              const ssr = this.ssr as unknown as { ssrDownsample: number; maxSteps: number; step: number } | null;
              if (ssr && !ssrReduced) {
                ssrReduced = true;
                console.info("[game] frame budget exceeded at minimum resolution: reducing screen-space reflections");
                ssr.ssrDownsample = 2;
                ssr.maxSteps = Math.min(ssr.maxSteps, 32);
                ssr.step = Math.max(ssr.step, 6);
                this.resolution.rearmStruggle();
                return;
              }
              // Phones keep their (already reduced) reflections: they're part of the look.
              if (opts.mobile) return;
              console.info("[game] frame budget exceeded at minimum resolution: disabling screen-space reflections");
              this.ssr?.dispose();
              this.ssr = null;
            };
          })
        : Promise.resolve();

    this.touch = new TouchSource(opts.canvas.parentElement ?? document.body);
    this.input = new InputManager([new KeyboardMouseSource(opts.canvas), this.touch, new GamepadSource()]);

    this.resolution = new AdaptiveResolution(engine, opts.mobile);
    if (opts.fixedResolution) {
      this.resolution.enabled = false;
      this.resolution.setScale(opts.fixedResolution);
    }

    this.onResize = () => {
      this.resolution.apply();
      engine.resize();
    };
    window.addEventListener("resize", this.onResize);
    // Freeze materials that never change at runtime (skips per-frame uniform re-binding work).
    for (const m of Object.values(this.robot.materials)) m.freeze();
    for (const m of this.robot.meshes) {
      if (m.name === "glint") m.material?.freeze();
    }
    this.env.ground.material?.freeze();
  }

  /** Resolves once shaders are compiled and the first frame can render without hitches. */
  async whenReady(): Promise<void> {
    await this.reflectionsReady;
    await new Promise<void>((res) => this.scene.executeWhenReady(() => res()));
  }

  start(): void {
    this.engine.runRenderLoop(() => this.frame());
  }

  /** Replace player input with a scripted sequence (benchmarks, e2e tests, attract mode). */
  runScript(steps: ScriptStep[], loop = false): ScriptedSource {
    if (this.scripted) {
      const idx = this.input.sources.indexOf(this.scripted);
      if (idx !== -1) this.input.sources.splice(idx, 1);
    }
    this.scripted = new ScriptedSource(steps, loop);
    this.input.add(this.scripted);
    return this.scripted;
  }

  private followTarget() {
    const c = this.controller;
    const ft = this.followTargetBuf;
    ft.x = c.x;
    ft.y = c.y;
    ft.z = c.z;
    ft.vx = c.vx;
    ft.vz = c.vz;
    ft.yaw = c.yaw;
    ft.speed = c.speed;
    ft.runBlend = c.runBlend;
    ft.grounded = c.grounded;
    ft.landed = this.landedAccum;
    return ft;
  }

  /**
   * When paused, the render loop keeps drawing but game time stops. Tests and
   * visual tooling use `simulate()` to advance time deterministically.
   */
  paused = false;

  /** Advance the game by `seconds` at a fixed frame rate without rendering (deterministic). */
  simulate(seconds: number, fps = 60): void {
    const n = Math.round(seconds * fps);
    for (let i = 0; i < n; i++) this.update(1 / fps);
  }

  private frame(): void {
    const dtMs = this.engine.getDeltaTime();
    this.resolution.frame(dtMs);
    if (!this.paused) this.update(Math.min(dtMs / 1000, 0.1));
    this.glint?.update();
    this.scene.render();
    // Babylon's counter is cumulative unless instrumentation resets it; derive the per-frame value.
    const total = (this.engine as unknown as { _drawCalls?: { current: number } })._drawCalls?.current ?? 0;
    this.drawCallsFrame = total - this.drawCallsTotal;
    this.drawCallsTotal = total;
  }

  private update(dt: number): void {
    const t0 = performance.now();
    this.time += dt;
    this.frames++;

    const input = this.input.update(dt);
    const c = this.controller;
    const ticks = this.clock.advance(dt);
    this.landedAccum = 0;
    this.jumpedAccum = false;
    this.doubleJumpedAccum = false;
    this.grindStartedAccum = false;
    this.trickStartedAccum = false;
    this.trickLandedAccum = false;
    this.longGrindAccum = false;
    for (let i = 0; i < ticks; i++) {
      this.prev.x = c.x;
      this.prev.y = c.y;
      this.prev.z = c.z;
      this.prev.yaw = c.yaw;
      c.step(input, this.camera.yaw, this.clock.step);
      this.input.consumeJump();
      input.jumpPressed = false;
      input.trickPressed = false;
      if (c.events.jumped) this.jumpedAccum = true;
      if (c.events.doubleJumped) this.doubleJumpedAccum = true;
      if (c.events.landed > 0) this.landedAccum = Math.max(this.landedAccum, c.events.landed);
      if (c.events.grindStarted) this.grindStartedAccum = true;
      if (c.events.trickStarted) this.trickStartedAccum = true;
      if (c.events.trickLanded) this.trickLandedAccum = true;
      if (c.events.longGrind) this.longGrindAccum = true;
    }

    // Interpolate render transform between the last two fixed ticks.
    const a = this.clock.alpha;
    const rx = lerp(this.prev.x, c.x, a);
    const ry = lerp(this.prev.y, c.y, a);
    const rz = lerp(this.prev.z, c.z, a);
    const dyaw = Math.atan2(Math.sin(c.yaw - this.prev.yaw), Math.cos(c.yaw - this.prev.yaw));
    const root = this.robot.root;
    root.position.set(rx, ry, rz);
    root.rotation.y = this.prev.yaw + dyaw * a;

    this.animator.update({
      dt,
      time: this.time,
      speed: c.speed,
      runBlend: c.runBlend,
      forwardAccel: c.forwardAccel,
      yawRate: c.yawRate,
      grounded: c.grounded,
      vy: c.vy,
      jumped: this.jumpedAccum,
      landed: this.landedAccum,
      squat: c.squatProgress,
      grinding: c.grinding,
      grindSpeed: c.grindSpeed,
      grindLean: c.grindLean,
      trickKind: c.trickKind,
      trickProgress: c.trickProgress,
      grindStarted: this.grindStartedAccum,
      trickLanded: this.trickLandedAccum,
      doubleJumpSpin: c.doubleJumpSpin,
      boardMode: c.boardMode,
      carMode: c.carMode,
      boatMode: c.boatMode,
      inWater: c.inWater,
      cameraYawRelative: Math.atan2(Math.sin(this.camera.yaw + Math.PI - root.rotation.y), Math.cos(this.camera.yaw + Math.PI - root.rotation.y)),
    });

    if (c.boardMode !== this.wasBoardMode) {
      this.wasBoardMode = c.boardMode;
      this.sound.morph(c.boardMode);
      this.sparkFx.flourish(rx, ry, rz, c.boardMode ? "board" : "robot");
    }
    if (c.carMode !== this.wasCarMode) {
      this.wasCarMode = c.carMode;
      this.sound.morph(c.carMode);
      this.sparkFx.flourish(rx, ry, rz, c.carMode ? "car" : "robot");
    }
    if (c.boatMode !== this.wasBoatMode) {
      this.wasBoatMode = c.boatMode;
      this.sound.morph(c.boatMode);
      this.sparkFx.flourish(rx, ry, rz, c.boatMode ? "boat" : "robot");
    }

    const ft = this.followTarget();
    ft.x = rx;
    ft.y = ry;
    ft.z = rz;
    this.camera.update(input, ft, dt);
    this.waterVisual.update(this.time, this.camera.camera.position);
    this.checkDizzy(dt);
    this.env.follow(rx, ry, rz, 0, dt);
    // Massive flashy grinding sparks: continuous rooster tail on the rail + big bursts on latch/trick land!
    if (this.grindStartedAccum) {
      this.sparkFx.burst(rx, ry, rz, 54);
      this.sound.grindLatch();
    }
    if (this.trickStartedAccum) {
      this.sound.trick();
    }
    if (this.trickLandedAccum) {
      this.sparkFx.burst(rx, ry, rz, 64);
      this.sound.grindLatch();
    }
    if (this.doubleJumpedAccum) {
      this.sparkFx.burst(rx, ry, rz, c.trickKind ? 46 : 24);
    }
    if (this.longGrindAccum) {
      this.sparkFx.burst(rx, ry, rz, 36);
    }
    const grindingOnRail = c.grinding && c.railHopY < 0.08;
    if (grindingOnRail) {
      this.sparkFx.emitGrind(rx, ry, rz, c.vx, c.vy, c.vz, dt);
    }
    this.sparkFx.update(dt);
    this.sound.setGrind(grindingOnRail, c.grindSpeed);
    if (this.groundFx) {
      if (this.landedAccum > 0.5) this.groundFx.land(this.landedAccum);
      this.groundFx.update(dt);
    }
    if (this.landedAccum > 0.5) this.sound.land(this.landedAccum);
    if (this.doubleJumpedAccum) this.sound.doubleJump();
    else if (this.jumpedAccum) this.sound.jump();
    const bracing = c.squatProgress > 0;
    if (bracing && !this.wasBracing) this.sound.brace();
    this.wasBracing = bracing;

    for (const f of this.onFrame) f(dt);
    this.cpuMs = lerp(this.cpuMs, performance.now() - t0, 0.05);
  }

  /** Easter egg: swing the camera around him a lot (A.dizzyRotation rad within A.dizzyWindow s) to make him dizzy. */
  private checkDizzy(dt: number): void {
    const y = this.camera.yaw;
    // Total swing in either direction: back-and-forth shaking counts as much as full spins.
    if (this.lastCamYaw !== null) this.spinYaw += Math.abs(Math.atan2(Math.sin(y - this.lastCamYaw), Math.cos(y - this.lastCamYaw)));
    this.lastCamYaw = y;
    this.dizzyCooldown = Math.max(0, this.dizzyCooldown - dt);
    this.spinLog.push([this.time, this.spinYaw]);
    while (this.spinHead < this.spinLog.length && this.time - this.spinLog[this.spinHead]![0] > animTuning.dizzyWindow) {
      this.spinHead++;
    }
    if (this.spinHead > 64 && this.spinHead * 2 >= this.spinLog.length) {
      this.spinLog = this.spinLog.slice(this.spinHead);
      this.spinHead = 0;
    }
    const oldest = this.spinLog[this.spinHead]![1];
    if (this.dizzyCooldown === 0 && this.spinYaw - oldest >= animTuning.dizzyRotation) {
      this.animator.dizzy();
      this.dizzyCooldown = animTuning.dizzyCooldown;
      this.spinLog.length = 0;
      this.spinHead = 0;
    }
  }

  stats(): FrameStats {
    const e = this.engine;
    return {
      frames: this.frames,
      fps: e.getFps(),
      frameMs: e.getDeltaTime(),
      cpuMs: this.cpuMs,
      drawCalls: this.drawCallsFrame,
      activeMeshes: this.scene.getActiveMeshes().length,
      triangles: this.scene.getActiveIndices() / 3,
      renderScale: this.resolution.scale,
      refreshHz: this.resolution.refreshHz,
    };
  }

  dispose(): void {
    window.removeEventListener("resize", this.onResize);
    this.railsVisual.dispose();
    this.waterVisual.dispose();
    this.skateboard.dispose();
    this.car.dispose();
    this.boat.dispose();
    this.sparkFx.dispose();
    this.sound.dispose();
    this.input.dispose();
    this.engine.dispose();
  }
}
