import type { InputFrame, InputSource } from "./types.ts";

/** A keyframe of scripted input, used by benchmarks, e2e tests and attract modes. */
export interface ScriptStep {
  /** Duration in seconds. */
  t: number;
  moveX?: number;
  moveY?: number;
  sprint?: number;
  lookYaw?: number; // rad/s while the step lasts
  jump?: boolean; // press at step start, hold for the step
  trick?: boolean; // press trick at step start
}

export class ScriptedSource implements InputSource {
  private time = 0;
  private index = 0;
  private stepTime = 0;
  private pressed = false;
  private trickFired = false;
  readonly active = true;
  done = false;

  private readonly steps: ScriptStep[];
  private readonly loop: boolean;
  constructor(steps: ScriptStep[], loop = false) {
    this.steps = steps;
    this.loop = loop;
  }

  poll(out: InputFrame, dt: number): void {
    if (this.done) return;
    let step = this.steps[this.index];
    if (!step) return;
    this.time += dt;
    this.stepTime += dt;
    while (step && this.stepTime > step.t) {
      if (step.t <= 0) {
        this.done = true;
        return;
      }
      this.stepTime -= step.t;
      this.index++;
      this.pressed = false;
      this.trickFired = false;
      if (this.index >= this.steps.length) {
        if (!this.loop) {
          this.done = true;
          return;
        }
        this.index = 0;
      }
      step = this.steps[this.index];
    }
    if (!step) return;
    out.moveX += step.moveX ?? 0;
    out.moveY += step.moveY ?? 0;
    out.sprint = Math.max(out.sprint, step.sprint ?? 0);
    out.lookYaw += (step.lookYaw ?? 0) * dt;
    if (step.jump) {
      if (!this.pressed) out.jumpPressed = true;
      out.jumpHeld = true;
      this.pressed = true;
    }
    if (step.trick && !this.trickFired) {
      out.trickPressed = true;
      this.trickFired = true;
    }
  }

  dispose(): void {}
}
