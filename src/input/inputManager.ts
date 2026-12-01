import { emptyInput, type InputFrame, type InputSource } from "./types.ts";

/**
 * Merges all input sources into one InputFrame per rendered frame.
 * Jump presses are latched until a fixed simulation tick consumes them,
 * so a tap is never lost on high-refresh displays where a frame may run 0 ticks.
 */
export class InputManager {
  readonly frame: InputFrame = emptyInput();
  private latchedJump = false;
  private latchedTrick = false;
  enabled = true;

  readonly sources: InputSource[];
  constructor(sources: InputSource[]) {
    this.sources = sources;
  }

  add(source: InputSource): void {
    this.sources.push(source);
  }

  update(dt: number): InputFrame {
    const f = this.frame;
    f.moveX = 0;
    f.moveY = 0;
    f.sprint = 0;
    f.lookYaw = 0;
    f.lookPitch = 0;
    f.zoom = 0;
    f.jumpPressed = false;
    f.jumpHeld = false;
    f.trickPressed = false;
    if (!this.enabled) return f;
    for (const s of this.sources) s.poll(f, dt);
    const len = Math.hypot(f.moveX, f.moveY);
    if (len > 1) {
      f.moveX /= len;
      f.moveY /= len;
    }
    if (f.jumpPressed) this.latchedJump = true;
    f.jumpPressed = this.latchedJump;
    if (f.trickPressed) this.latchedTrick = true;
    f.trickPressed = this.latchedTrick;
    return f;
  }

  /** Call after a simulation tick has seen the frame. */
  consumeJump(): void {
    this.latchedJump = false;
    this.frame.jumpPressed = false;
    this.latchedTrick = false;
    this.frame.trickPressed = false;
  }

  dispose(): void {
    for (const s of this.sources) s.dispose();
  }
}
