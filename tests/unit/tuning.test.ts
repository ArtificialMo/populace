import { describe, expect, it } from "vitest";
import * as T from "../../src/config/tuning.ts";

/** Guard rails for community-driven balance changes: keep values in sane ranges. */
describe("tuning sanity", () => {
  it("movement", () => {
    expect(T.movement.walkSpeed).toBeGreaterThan(0.5);
    expect(T.movement.runSpeed).toBeGreaterThan(T.movement.walkSpeed);
    expect(T.movement.runSpeed).toBeLessThan(40);
    expect(T.movement.airControl).toBeGreaterThanOrEqual(0);
    expect(T.movement.airControl).toBeLessThanOrEqual(1);
    expect(T.movement.analogWalkZone).toBeGreaterThan(T.movement.analogDeadzone);
  });
  it("jumping", () => {
    expect(T.jumping.jumpHeight).toBeGreaterThan(0.1);
    expect(T.jumping.jumpHeight).toBeLessThan(50);
    expect(T.jumping.doubleJumpHeight).toBeGreaterThan(0.1);
    expect(T.jumping.doubleJumpHeight).toBeLessThan(50);
    expect(T.jumping.gravity).toBeGreaterThan(1);
    expect(T.jumping.fallGravityMultiplier).toBeGreaterThanOrEqual(1);
  });
  it("camera", () => {
    expect(T.camera.minDistance).toBeLessThanOrEqual(T.camera.distance);
    expect(T.camera.maxDistance).toBeGreaterThanOrEqual(T.camera.distance);
    expect(T.camera.minPitch).toBeLessThan(T.camera.maxPitch);
    expect(T.camera.maxPitch).toBeLessThan(Math.PI / 2);
  });
  it("simulation", () => {
    expect(T.simulation.tickRate).toBeGreaterThanOrEqual(60);
  });
  it("grind", () => {
    expect(T.grind.minSpeed).toBeGreaterThan(1);
    expect(T.grind.maxSpeed).toBeGreaterThan(T.grind.minSpeed);
    expect(T.grind.latchRadius).toBeGreaterThan(0.1);
    expect(T.grind.trickDuration).toBeGreaterThan(0.15);
    expect(T.grind.jumpHeight).toBeGreaterThan(0.3);
  });
  it("car", () => {
    expect(T.car.sprintTriggerTime).toBeGreaterThanOrEqual(1);
    expect(T.car.topSpeed).toBeGreaterThan(T.movement.runSpeed);
    expect(T.car.morphDuration).toBeCloseTo(0.5, 2);
  });
  it("boat", () => {
    expect(T.boat.topSpeed).toBeGreaterThan(T.movement.runSpeed);
    expect(T.boat.raycastLookahead).toBeGreaterThan(0.2);
  });
});
