import type { AbstractEngine } from "@babylonjs/core/Engines/abstractEngine";
import { performance as P } from "../config/graphics.ts";
import { clamp } from "../core/math.ts";

/**
 * Adaptive resolution. Estimates the display refresh interval from the fastest
 * frames observed, then lowers render scale when frames run consistently long
 * and raises it again after sustained headroom. Works for 60/120/144 Hz alike.
 */
export class AdaptiveResolution {
  scale: number;
  enabled = true;
  /**
   * Called once when frames stay long even at the minimum render scale, so the
   * game can shed an expensive effect (screen-space reflections) as a last resort.
   */
  onStruggling: (() => void) | null = null;
  private struggleReported = false;
  private deltas: number[] = [];
  private refresh = 1000 / 60;
  private elapsed = 0;
  private headroom = 0;
  private readonly dprCap: number;

  private readonly engine: AbstractEngine;
  constructor(engine: AbstractEngine, mobile: boolean) {
    this.engine = engine;
    this.scale = mobile ? P.initialRenderScale.mobile : P.initialRenderScale.desktop;
    this.dprCap = mobile ? P.maxPixelRatio.mobile : P.maxPixelRatio.desktop;
    this.apply();
  }

  get pixelRatio(): number {
    return Math.min(window.devicePixelRatio || 1, this.dprCap) * this.scale;
  }

  apply(): void {
    this.engine.setHardwareScalingLevel(1 / this.pixelRatio);
  }

  /** Allow onStruggling to fire again (after shedding one effect, check whether that was enough). */
  rearmStruggle(): void {
    this.struggleReported = false;
    this.deltas.length = 0;
    this.elapsed = 0;
  }

  setScale(s: number): void {
    this.scale = clamp(s, P.minRenderScale, P.maxRenderScale);
    this.apply();
  }

  frame(dtMs: number): void {
    if (!this.enabled || dtMs <= 0 || dtMs > 250 || document.hidden) return;
    this.deltas.push(dtMs);
    if (this.deltas.length > 120) this.deltas.shift();
    this.elapsed += dtMs;
    if (this.elapsed < 1000 || this.deltas.length < 30) return;
    this.elapsed = 0;
    const sorted = [...this.deltas].sort((a, b) => a - b);
    const pct = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!;
    // Refresh estimate: fastest typical frame, snapped to common display rates (>= 60 Hz so
    // struggling 60 Hz devices are never misclassified as 30 Hz monitors and still downscale).
    const fast = pct(0.1);
    this.refresh = [1000 / 240, 1000 / 165, 1000 / 144, 1000 / 120, 1000 / 90, 1000 / 75, 1000 / 60].reduce((best, r) =>
      Math.abs(r - fast) < Math.abs(best - fast) ? r : best,
    );
    const p75 = pct(0.75);
    const p90 = pct(0.9);
    if (p75 > this.refresh * P.downgradeRatio && this.scale > P.minRenderScale) {
      this.setScale(this.scale - 0.1);
      this.headroom = 0;
      this.deltas.length = 0;
    } else if (p75 > this.refresh * P.downgradeRatio && !this.struggleReported && this.onStruggling) {
      this.struggleReported = true;
      this.deltas.length = 0;
      this.onStruggling();
    } else if (p90 < this.refresh * P.upgradeRatio) {
      this.headroom += 1;
      if (this.headroom >= P.upgradeAfter && this.scale < P.maxRenderScale) {
        this.setScale(this.scale + 0.05);
        this.headroom = 0;
      }
    } else this.headroom = 0;
  }

  get refreshHz(): number {
    return Math.round(1000 / this.refresh);
  }
}
