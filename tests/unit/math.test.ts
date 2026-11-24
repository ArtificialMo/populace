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
