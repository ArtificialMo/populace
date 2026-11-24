import { movement } from "../config/tuning.ts";
import { clamp } from "../core/math.ts";
import type { InputFrame } from "./types.ts";

/**
 * Map an analog stick vector (already dead-zoned, length 0..1) onto the shared
 * walk/run model: the inner `analogWalkZone` of travel ramps walking speed,
 * the outer ring blends from walking to running.
 */
export function applyAnalogMove(out: InputFrame, x: number, y: number, forceRun = false): void {
  const len = Math.min(1, Math.hypot(x, y));
  if (len < 1e-4) return;
  const zone = movement.analogWalkZone;
  const walk = clamp(len / zone, 0, 1);
  const run = forceRun ? 1 : clamp((len - zone) / (1 - zone), 0, 1);
  out.moveX += (x / len) * walk;
  out.moveY += (y / len) * walk;
  out.sprint = Math.max(out.sprint, run);
}
