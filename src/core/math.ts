/** Dependency-free math helpers shared by simulation and animation (unit tested). */

export interface V2 { x: number; y: number }
export interface V3 { x: number; y: number; z: number }

export const TAU = Math.PI * 2;
export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
export const clamp01 = (v: number): number => clamp(v, 0, 1);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const invLerp = (a: number, b: number, v: number): number => (a === b ? 0 : (v - a) / (b - a));
export const smoothstep = (a: number, b: number, v: number): number => {
  const t = clamp01(invLerp(a, b, v));
  return t * t * (3 - 2 * t);
};

/** Frame-rate independent exponential smoothing factor for a given sharpness (1/s). */
export const dampFactor = (sharpness: number, dt: number): number => 1 - Math.exp(-sharpness * dt);
export const damp = (current: number, target: number, sharpness: number, dt: number): number =>
  lerp(current, target, dampFactor(sharpness, dt));

/** Wrap angle to [-PI, PI). */
export const wrapAngle = (a: number): number => {
  a = (a + Math.PI) % TAU;
  if (a < 0) a += TAU;
  return a - Math.PI;
};
export const angleDelta = (from: number, to: number): number => wrapAngle(to - from);
export const dampAngle = (current: number, target: number, sharpness: number, dt: number): number =>
  current + angleDelta(current, target) * dampFactor(sharpness, dt);
/** Rotate `current` toward `target` by at most `maxStep` radians. */
export const stepAngle = (current: number, target: number, maxStep: number): number => {
  const d = angleDelta(current, target);
  return Math.abs(d) <= maxStep ? target : current + Math.sign(d) * maxStep;
};

/**
 * Critically-damped / under-damped spring (semi-implicit Euler, stable for game dt).
 * frequency: Hz-like stiffness, damping: 1 = critical, <1 bouncy.
 */
export class Spring {
  value: number;
  velocity = 0;
  frequency: number;
  damping: number;
  constructor(value = 0, frequency = 4, damping = 1) {
    this.value = value;
    this.frequency = frequency;
    this.damping = damping;
  }
  update(target: number, dt: number): number {
    const w = TAU * this.frequency;
    // Semi-implicit Euler is only stable while w*dt (and 2*damping*w*dt) stay small. Low frame
    // rates (phones at 20-60 fps) break that for stiff springs and the motion blows up, so long
    // frames are split into small substeps.
    const stiff = w * Math.max(1, 2 * this.damping);
    const n = Math.min(32, Math.max(1, Math.ceil((stiff * dt) / 0.25)));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      const accel = w * w * (target - this.value) - 2 * this.damping * w * this.velocity;
      this.velocity += accel * h;
      this.value += this.velocity * h;
    }
    if (!Number.isFinite(this.value) || !Number.isFinite(this.velocity)) this.reset(target);
    return this.value;
  }
  impulse(v: number): void {
    this.velocity += v;
  }
  reset(v = 0): void {
    this.value = v;
    this.velocity = 0;
  }
}

/** Response curve for analog sticks: radial deadzone, rescale, and exponent. */
export function shapeStick(x: number, y: number, deadzone: number, exponent = 1): V2 {
  const len = Math.hypot(x, y);
  if (len <= deadzone) return { x: 0, y: 0 };
  const scaled = Math.pow(clamp01((len - deadzone) / (1 - deadzone)), exponent);
  return { x: (x / len) * scaled, y: (y / len) * scaled };
}

/** Seeded PRNG (mulberry32) so benchmarks and tests are deterministic. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Smooth 1D value noise in [-1, 1] — for idle fidgets and organic motion. */
export function noise1(t: number, seed = 0): number {
  const i = Math.floor(t);
  const f = t - i;
  const h = (n: number) => {
    const s = Math.sin((n + seed * 101.7) * 127.1) * 43758.5453;
    return (s - Math.floor(s)) * 2 - 1;
  };
  const u = f * f * (3 - 2 * f);
  return lerp(h(i), h(i + 1), u);
}
