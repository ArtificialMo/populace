/**
 * Fixed-timestep accumulator. Simulation runs at a constant rate (deterministic,
 * testable); rendering interpolates between the last two states using `alpha`.
 */
export class FixedClock {
  readonly step: number;
  private acc = 0;
  alpha = 0;
  private readonly maxTicks: number;
  constructor(hz: number, maxTicks: number) {
    this.maxTicks = maxTicks;
    this.step = 1 / hz;
  }
  /** Returns how many fixed ticks to run for a frame of `dt` seconds. */
  advance(dt: number): number {
    this.acc += Math.min(dt, this.step * this.maxTicks);
    let ticks = Math.floor(this.acc / this.step);
    if (ticks > this.maxTicks) ticks = this.maxTicks;
    this.acc -= ticks * this.step;
    this.alpha = this.acc / this.step;
    return ticks;
  }
}
