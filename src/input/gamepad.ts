import { camera, movement } from "../config/tuning.ts";
import { shapeStick } from "../core/math.ts";
import { applyAnalogMove } from "./analog.ts";
import type { InputFrame, InputSource } from "./types.ts";

/** Standard-mapping gamepads: left stick move, right stick look, A jump, L3/RT sprint, bumpers zoom. */
export class GamepadSource implements InputSource {
  private prevJump = false;
  private prevTrick = false;
  private lastUse = -Infinity;

  get active(): boolean {
    return performance.now() - this.lastUse < 4000;
  }

  poll(out: InputFrame, dt: number): void {
    const pads = navigator.getGamepads?.() ?? [];
    for (const pad of pads) {
      if (!pad || !pad.connected || pad.mapping !== "standard") continue;
      const ax = pad.axes;
      const b = pad.buttons;
      const move = shapeStick(ax[0] ?? 0, -(ax[1] ?? 0), movement.analogDeadzone);
      const look = shapeStick(ax[2] ?? 0, ax[3] ?? 0, movement.analogDeadzone, camera.stickCurve);
      const forceRun = !!(b[10]?.pressed || (b[7]?.value ?? 0) > 0.5);
      if (move.x || move.y) {
        applyAnalogMove(out, move.x, move.y, forceRun);
        this.lastUse = performance.now();
      }
      out.lookYaw += look.x * camera.stickYawSpeed * dt;
      out.lookPitch += look.y * camera.stickPitchSpeed * dt * (camera.invertY ? -1 : 1);
      if (b[4]?.pressed) out.zoom -= camera.zoomStep * dt * 4;
      if (b[5]?.pressed) out.zoom += camera.zoomStep * dt * 4;
      const jump = !!b[0]?.pressed;
      if (jump && !this.prevJump) out.jumpPressed = true;
      if (jump) out.jumpHeld = true;
      this.prevJump = jump;
      const trick = !!(b[1]?.pressed || b[2]?.pressed || b[3]?.pressed);
      if (trick && !this.prevTrick) out.trickPressed = true;
      this.prevTrick = trick;
      if (look.x || look.y || jump || trick) this.lastUse = performance.now();
      break;
    }
  }

  dispose(): void {}
}
