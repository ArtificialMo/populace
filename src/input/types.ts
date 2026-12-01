/**
 * Device-agnostic input frame. Every input source (keyboard+mouse, touch,
 * gamepad, scripted bots/benchmarks) produces this shape and the character
 * controller consumes it — so all devices share exactly one controller.
 */
export interface InputFrame {
  /** Desired movement in camera space: x = right, y = forward. Length 0..1. */
  moveX: number;
  moveY: number;
  /** 0 = walk, 1 = full run (analog for sticks, 0/1 for Shift). */
  sprint: number;
  /** Camera look deltas this frame, radians (already scaled by sensitivity). */
  lookYaw: number;
  lookPitch: number;
  /** Zoom delta in metres (positive = further). */
  zoom: number;
  /** True only on the frame jump was pressed. */
  jumpPressed: boolean;
  /** True while jump is held (variable jump height). */
  jumpHeld: boolean;
  /** True only on the frame trick/flip was pressed (E/F/Q, gamepad X/B/Y, touch button). */
  trickPressed?: boolean;
}

export const emptyInput = (): InputFrame => ({
  moveX: 0,
  moveY: 0,
  sprint: 0,
  lookYaw: 0,
  lookPitch: 0,
  zoom: 0,
  jumpPressed: false,
  jumpHeld: false,
  trickPressed: false,
});

export interface InputSource {
  /** Accumulate this source's contribution into `out` for a frame of `dt` seconds. */
  poll(out: InputFrame, dt: number): void;
  /** Whether this source produced input recently (for UI hints). */
  readonly active: boolean;
  dispose(): void;
}
