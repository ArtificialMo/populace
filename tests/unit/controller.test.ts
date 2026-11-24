import { describe, expect, it } from "vitest";
import { CharacterController } from "../../src/game/characterController.ts";
import { flatWorld } from "../../src/game/world.ts";
import { emptyInput, type InputFrame } from "../../src/input/types.ts";
import { jumping, movement } from "../../src/config/tuning.ts";

const DT = 1 / 120;
const run = (c: CharacterController, input: Partial<InputFrame>, seconds: number, cameraYaw = 0) => {
  const f = { ...emptyInput(), ...input };
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    c.step(f, cameraYaw, DT);
    f.jumpPressed = false; // edge only on the first tick
  }
};

describe("CharacterController", () => {
  it("accelerates to walk speed and stops when released", () => {
    const c = new CharacterController(flatWorld);
    run(c, { moveY: 1 }, 1.5);
    expect(c.speed).toBeCloseTo(movement.walkSpeed, 2);
    expect(c.z).toBeGreaterThan(1);
    run(c, {}, 1);
    expect(c.speed).toBeLessThan(1e-3);
  });

  it("sprints to run speed", () => {
    const c = new CharacterController(flatWorld);
    run(c, { moveY: 1, sprint: 1 }, 2);
    expect(c.speed).toBeCloseTo(movement.runSpeed, 2);
    expect(c.runBlend).toBeCloseTo(1, 3);
  });

  it("moves relative to the camera", () => {
    const c = new CharacterController(flatWorld);
    run(c, { moveY: 1 }, 1, Math.PI / 2); // camera looking +X
    expect(c.x).toBeGreaterThan(1);
    expect(Math.abs(c.z)).toBeLessThan(1e-6);
    run(c, { moveX: 1 }, 1, 0); // strafe right with camera looking +Z → +X
    expect(c.vx).toBeGreaterThan(0);
  });

  it("turns to face the movement direction", () => {
    const c = new CharacterController(flatWorld);
    run(c, { moveX: 1 }, 1);
    expect(c.yaw).toBeCloseTo(Math.PI / 2, 2);
  });

  it("jumps to the configured apex height when jump is held", () => {
    const c = new CharacterController(flatWorld);
    let apex = 0;
    const f = { ...emptyInput(), jumpPressed: true, jumpHeld: true };
    for (let i = 0; i < 240; i++) {
      c.step(f, 0, DT);
      f.jumpPressed = false;
      apex = Math.max(apex, c.y);
    }
    expect(apex).toBeGreaterThan(jumping.jumpHeight * 0.97);
    expect(apex).toBeLessThan(jumping.jumpHeight * 1.03);
    expect(c.grounded).toBe(true);
  });

  it("does a shorter hop when jump is released early", () => {
    const c = new CharacterController(flatWorld);
    let apex = 0;
    const f = { ...emptyInput(), jumpPressed: true, jumpHeld: true };
    for (let i = 0; i < 240; i++) {
      if (i > 6) f.jumpHeld = false;
      c.step(f, 0, DT);
      f.jumpPressed = false;
      apex = Math.max(apex, c.y);
    }
    expect(apex).toBeLessThan(jumping.jumpHeight * 0.75);
  });

  it("reports landing impact and jump events", () => {
    const c = new CharacterController(flatWorld);
    const f = { ...emptyInput(), jumpPressed: true, jumpHeld: true };
    let jumped = false;
    for (let i = 0; i < 30 && !jumped; i++) {
      c.step(f, 0, DT);
      f.jumpPressed = false;
      jumped = c.events.jumped;
    }
    expect(jumped).toBe(true);
    let landed = 0;
    for (let i = 0; i < 240 && !landed; i++) {
      c.step(f, 0, DT);
      landed = c.events.landed;
    }
    expect(landed).toBeGreaterThan(3);
  });

  it("braces briefly on the ground before taking off", () => {
    const c = new CharacterController(flatWorld);
    const f = { ...emptyInput(), jumpPressed: true, jumpHeld: true };
    c.step(f, 0, DT);
    f.jumpPressed = false;
    expect(c.events.jumped).toBe(false);
    expect(c.grounded).toBe(true);
    expect(c.squatProgress).toBeGreaterThan(0);
    let t = DT;
    while (!c.events.jumped && t < 1) {
      c.step(f, 0, DT);
      t += DT;
    }
    expect(c.events.jumped).toBe(true);
    expect(t).toBeGreaterThanOrEqual(jumping.jumpSquat);
    expect(t).toBeLessThanOrEqual(jumping.jumpSquat + 2 * DT + 1e-9);
    expect(c.squatProgress).toBe(0);
  });

  it("buffers a jump pressed shortly before landing", () => {
    const c = new CharacterController(flatWorld);
    c.teleport(0, 0.05, 0);
    c.grounded = false;
    const f = { ...emptyInput(), jumpPressed: true, jumpHeld: true };
    let jumped = false;
    for (let i = 0; i < 30; i++) {
      c.step(f, 0, DT);
      f.jumpPressed = false;
      if (c.events.jumped) jumped = true;
    }
    expect(jumped).toBe(true);
  });

  it("allows a coyote-time jump just after leaving the ground", () => {
    const ledge = { groundAt: (x: number) => (x < 1 ? { height: 0, nx: 0, ny: 1, nz: 0 } : { height: -50, nx: 0, ny: 1, nz: 0 }) };
    const c = new CharacterController(ledge);
    c.teleport(0.9, 0, 0, Math.PI / 2);
    c.vx = 4;
    run(c, { moveX: 1 }, 0.05);
    expect(c.grounded).toBe(false);
    run(c, { moveX: 1, jumpPressed: true, jumpHeld: true }, DT);
    expect(c.vy).toBeGreaterThan(0);
  });

  it("is deterministic", () => {
    const a = new CharacterController(flatWorld);
    const b = new CharacterController(flatWorld);
    for (const c of [a, b]) {
      run(c, { moveY: 1, sprint: 1 }, 0.7);
      run(c, { moveX: 0.6, moveY: 0.4, jumpPressed: true, jumpHeld: true }, 0.9, 0.4);
    }
    expect([a.x, a.y, a.z, a.yaw]).toEqual([b.x, b.y, b.z, b.yaw]);
  });
});
