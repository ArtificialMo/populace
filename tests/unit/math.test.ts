import { describe, expect, it } from "vitest";
import { Spring, angleDelta, shapeStick, wrapAngle, rng, stepAngle } from "../../src/core/math.ts";
import { FixedClock } from "../../src/core/clock.ts";

describe("math", () => {
  it("wraps angles into [-PI, PI)", () => {
    expect(Math.abs(wrapAngle(3 * Math.PI))).toBeCloseTo(Math.PI, 6);
    expect(wrapAngle(0.5 + 4 * Math.PI)).toBeCloseTo(0.5, 6);
    expect(angleDelta(Math.PI - 0.1, -Math.PI + 0.1)).toBeCloseTo(0.2, 6);
    expect(stepAngle(0, 1, 0.25)).toBeCloseTo(0.25);
  });
  it("springs settle on their target", () => {
    const s = new Spring(0, 3, 0.7);
    for (let i = 0; i < 600; i++) s.update(1, 1 / 120);
    expect(s.value).toBeCloseTo(1, 3);
  });
  it("applies stick deadzone and keeps unit length", () => {
    expect(shapeStick(0.05, 0.05, 0.12)).toEqual({ x: 0, y: 0 });
    const v = shapeStick(1, 0, 0.12);
    expect(Math.hypot(v.x, v.y)).toBeCloseTo(1);
  });
  it("seeded rng is reproducible", () => {
    const a = rng(1), b = rng(1);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });
  it("fixed clock produces stable tick counts", () => {
    const c = new FixedClock(120, 8);
    let ticks = 0;
    for (let i = 0; i < 60; i++) ticks += c.advance(1 / 60);
    expect(ticks).toBeGreaterThanOrEqual(119);
    expect(ticks).toBeLessThanOrEqual(120);
    expect(c.advance(10)).toBe(8); // spiral-of-death guard
  });
});

describe("Spring stability", () => {
  // Phones run at 20-60 fps: stiff springs used to blow up there (the robot got shakier until it broke).
  for (const fps of [144, 60, 30, 20, 10]) {
    it(`a stiff, critically damped spring settles at ${fps} fps`, () => {
      const s = new Spring(0, 9, 1);
      s.impulse(1);
      let last = 0;
      for (let i = 0; i < fps * 5; i++) last = s.update(0, 1 / fps);
      expect(Math.abs(last)).toBeLessThan(1e-3);
    });
  }
  it("a bouncy spring stays bounded at 20 fps", () => {
    const s = new Spring(0, 7, 0.1);
    s.impulse(5);
    let peak = 0;
    for (let i = 0; i < 200; i++) peak = Math.max(peak, Math.abs(s.update(0, 1 / 20)));
    expect(peak).toBeLessThan(1);
  });
});
