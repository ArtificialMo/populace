import { describe, expect, it } from "vitest";
import { CharacterController } from "../../src/game/characterController.ts";
import { buildRail, getDefaultRails, sampleRail } from "../../src/game/rails.ts";
import { getDefaultWaterZones, raycastWater, waterAt } from "../../src/game/water.ts";
import { flatWorld } from "../../src/game/world.ts";
import { emptyInput, type InputFrame } from "../../src/input/types.ts";
import { grind } from "../../src/config/tuning.ts";

const DT = 1 / 120;
const run = (c: CharacterController, input: Partial<InputFrame>, seconds: number, cameraYaw = 0) => {
  const f = { ...emptyInput(), ...input };
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    c.step(f, cameraYaw, DT);
    f.jumpPressed = false;
    f.trickPressed = false;
  }
};

describe("Grind rails & tricks", () => {
  it("builds valid default rails with positive length and clear spawn", () => {
    const rails = getDefaultRails();
    expect(rails.length).toBeGreaterThanOrEqual(8);
    for (const r of rails) {
      expect(r.length).toBeGreaterThan(5);
      expect(r.samples.length).toBeGreaterThan(4);
      expect(r.supportIndices.length).toBeGreaterThanOrEqual(2);
      const mid = sampleRail(r, r.length * 0.5);
      expect(Math.hypot(mid.tx, mid.ty, mid.tz)).toBeCloseTo(1, 3);
      expect(mid.y).toBeGreaterThan(0.5);
    }
  });

  it("latches onto a rail from the air and grinds along it", () => {
    const rail = buildRail("test-straight", [
      { x: 0, y: 0.75, z: 2 },
      { x: 0, y: 0.75, z: 14 },
    ]);
    const c = new CharacterController(flatWorld, undefined, undefined, [rail]);
    // Drop onto the rail from just above while moving forward.
    c.teleport(0, 0.95, 3, 0);
    c.grounded = false;
    c.vz = 5;
    c.vy = -1;

    let latched = false;
    for (let i = 0; i < 60; i++) {
      c.step({ ...emptyInput(), moveY: 1, sprint: 1 }, 0, DT);
      if (c.events.grindStarted) latched = true;
    }
    expect(latched).toBe(true);
    expect(c.grinding).toBe(true);
    expect(c.grindSpeed).toBeGreaterThanOrEqual(grind.minSpeed);
    expect(c.z).toBeGreaterThan(5);
    expect(c.combo).toBeGreaterThanOrEqual(1);
  });

  it("performs an on-rail trick, hops above the rail, boosts speed, and lands back on", () => {
    const rail = buildRail("test-long", [
      { x: 0, y: 0.75, z: 0 },
      { x: 0, y: 0.75, z: 30 },
    ]);
    const c = new CharacterController(flatWorld, undefined, undefined, [rail]);
    c.teleport(0, 0.9, 2, 0);
    c.grounded = false;
    c.vz = 6;
    c.vy = -1;
    run(c, { moveY: 1 }, 0.15);
    expect(c.grinding).toBe(true);
    const speedBefore = c.grindSpeed;

    // Trigger an on-rail flip/trick.
    let trickStarted = false;
    let trickLanded = false;
    let maxHop = 0;
    const f = { ...emptyInput(), moveY: 1, trickPressed: true };
    for (let i = 0; i < Math.round((grind.trickDuration + 0.15) / DT); i++) {
      c.step(f, 0, DT);
      f.trickPressed = false;
      if (c.events.trickStarted) trickStarted = true;
      if (c.events.trickLanded) trickLanded = true;
      maxHop = Math.max(maxHop, c.railHopY);
    }
    expect(trickStarted).toBe(true);
    expect(trickLanded).toBe(true);
    expect(maxHop).toBeGreaterThan(0.2);
    expect(c.grinding).toBe(true);
    expect(c.grindSpeed).toBeGreaterThanOrEqual(speedBefore);
    expect(c.combo).toBeGreaterThanOrEqual(2);
  });

  it("jumps cleanly off a rail and can perform a mid-air flip", () => {
    const rail = buildRail("test-jump", [
      { x: 0, y: 0.75, z: 0 },
      { x: 0, y: 0.75, z: 24 },
    ]);
    const c = new CharacterController(flatWorld, undefined, undefined, [rail]);
    c.teleport(0, 0.9, 2, 0);
    c.grounded = false;
    c.vz = 6;
    c.vy = -1;
    run(c, { moveY: 1 }, 0.15);
    expect(c.grinding).toBe(true);

    // Jump off the rail.
    c.step({ ...emptyInput(), moveY: 1, jumpPressed: true, jumpHeld: true }, 0, DT);
    expect(c.grinding).toBe(false);
    expect(c.events.jumped).toBe(true);
    expect(c.vy).toBeGreaterThan(5);

    // Trigger a mid-air backflip.
    run(c, { moveY: -1, jumpHeld: true }, 0.08);
    c.step({ ...emptyInput(), moveY: -1, trickPressed: true }, 0, DT);
    expect(c.trickKind).toBe("backflip");
    expect(c.events.trickStarted).toBe("backflip");
  });

  it("launches cleanly off the end of a rail", () => {
    const rail = buildRail("test-short", [
      { x: 0, y: 0.75, z: 0 },
      { x: 0, y: 0.75, z: 4 },
    ]);
    const c = new CharacterController(flatWorld, undefined, undefined, [rail]);
    c.teleport(0, 0.9, 1, 0);
    c.grounded = false;
    c.vz = 6;
    c.vy = -1;
    run(c, { moveY: 1 }, 0.12);
    expect(c.grinding).toBe(true);
    run(c, { moveY: 1, sprint: 1 }, 0.7);
    expect(c.grinding).toBe(false);
    expect(c.z).toBeGreaterThan(4);
  });

  it("supports a mid-air double jump and triggers a random quick trick when double-jumping off a rail", () => {
    // 1. Standard double jump from the floor reaches higher than a single jump.
    const floor = new CharacterController(flatWorld);
    run(floor, { jumpPressed: true, jumpHeld: true }, 0.28);
    expect(floor.grounded).toBe(false);
    expect(floor.airJumpsLeft).toBe(1);
    floor.step({ ...emptyInput(), jumpPressed: true, jumpHeld: true }, 0, DT);
    expect(floor.events.doubleJumped).toBe(true);
    expect(floor.airJumpsLeft).toBe(0);
    expect(floor.vy).toBeGreaterThan(5);

    // 2. Double-jumping after jumping off a rail automatically starts a random quick trick.
    const rail = buildRail("test-dj-rail", [
      { x: 0, y: 0.75, z: 0 },
      { x: 0, y: 0.75, z: 24 },
    ]);
    const c = new CharacterController(flatWorld, undefined, undefined, [rail]);
    c.teleport(0, 0.9, 2, 0);
    c.grounded = false;
    c.vz = 6;
    c.vy = -1;
    run(c, { moveY: 1 }, 0.15);
    expect(c.grinding).toBe(true);

    // First jump off rail.
    c.step({ ...emptyInput(), moveY: 1, jumpPressed: true, jumpHeld: true }, 0, DT);
    expect(c.grinding).toBe(false);
    expect(c.airJumpsLeft).toBe(1);

    // Second jump in mid-air -> double jump + automatic quick trick!
    run(c, { moveY: 1, jumpHeld: true }, 0.12);
    c.step({ ...emptyInput(), moveY: 1, jumpPressed: true, jumpHeld: true }, 0, DT);
    expect(c.events.doubleJumped).toBe(true);
    expect(c.trickKind).not.toBeNull();
    expect(c.lastTrickLabel.startsWith("QUICK ")).toBe(true);
    expect(c.combo).toBeGreaterThanOrEqual(2);
  });

  it("accumulates combo score on long grinds, holds meter briefly, and banks into bestCombo", () => {
    const rail = buildRail("test-combo-rail", [
      { x: 0, y: 0.75, z: 0 },
      { x: 0, y: 0.75, z: 40 },
    ]);
    const c = new CharacterController(flatWorld, undefined, undefined, [rail]);
    c.teleport(0, 0.9, 2, 0);
    c.grounded = false;
    c.vz = 6;
    c.vy = -1;
    let sawLongGrind = false;
    for (let i = 0; i < Math.round(1.6 / DT); i++) {
      c.step({ ...emptyInput(), moveY: 1, sprint: 1 }, 0, DT);
      if (c.events.longGrind) sawLongGrind = true;
    }
    expect(sawLongGrind).toBe(true);
    expect(c.combo).toBeGreaterThanOrEqual(2);
    expect(c.comboScore).toBeGreaterThan(400);
    expect(c.comboMeter).toBe(1);

    // Jump sideways off the rail so the robot lands on the floor; wait for the meter to drain and bank.
    c.step({ ...emptyInput(), moveX: 1, jumpPressed: true, jumpHeld: false }, 0, DT);
    let banked = 0;
    for (let i = 0; i < Math.round(4.0 / DT); i++) {
      c.step({ ...emptyInput(), moveX: i < 40 ? 1 : 0 }, 0, DT);
      if (c.events.comboBanked > 0) banked = c.events.comboBanked;
    }
    expect(banked).toBeGreaterThan(400);
    expect(c.bestCombo).toBe(banked);
    expect(c.combo).toBe(0);
  });

  it("spins 360 on standard double jump, preserves forward rail launch momentum, and toggles boardMode smoothly", () => {
    // 1. Standard double jump triggers the quick 360° flourish spin.
    const floor = new CharacterController(flatWorld);
    run(floor, { jumpPressed: true, jumpHeld: true }, 0.25);
    floor.step({ ...emptyInput(), jumpPressed: true, jumpHeld: true }, 0, DT);
    expect(floor.events.doubleJumped).toBe(true);
    expect(floor.doubleJumpSpin).toBeGreaterThan(0);

    // 2. Approaching/grinding a rail activates boardMode, jumping off preserves forward momentum,
    //    and landing back on the floor returns to robot mode (boardMode === false).
    const rail = buildRail("test-board-rail", [
      { x: 0, y: 0.75, z: 0 },
      { x: 0, y: 0.75, z: 24 },
    ]);
    const c = new CharacterController(flatWorld, undefined, undefined, [rail]);
    c.teleport(0, 1.2, 2, 0);
    c.grounded = false;
    c.vz = 6;
    c.vy = -1;
    c.step({ ...emptyInput(), moveY: 1 }, 0, DT);
    expect(c.boardMode).toBe(true); // anticipates grind before contact

    run(c, { moveY: 1, sprint: 1 }, 0.25);
    expect(c.grinding).toBe(true);
    expect(c.boardMode).toBe(true);
    const preJumpSpeed = c.grindSpeed;

    // Jump off rail sideways and verify forward momentum is captured & carried.
    c.step({ ...emptyInput(), moveX: 1, jumpPressed: true, jumpHeld: false }, 0, DT);
    expect(c.grinding).toBe(false);
    expect(c.vz).toBeGreaterThanOrEqual(preJumpSpeed);
    expect(c.boardMode).toBe(true);

    // Land back on the floor -> boardMode turns off (back to robot).
    run(c, { moveX: 1 }, 0.3);
    run(c, {}, 1.2);
    expect(c.grounded).toBe(true);
    expect(c.boardMode).toBe(false);
  });

  it("transforms into car mode after sprinting for more than 2 seconds and reverts when slowing down", () => {
    const c = new CharacterController(flatWorld);
    run(c, { moveY: 1, sprint: 1 }, 1.2);
    expect(c.carMode).toBe(false);
    // Sprint past the 2-second threshold -> enters car mode and accelerates past runSpeed!
    run(c, { moveY: 1, sprint: 1 }, 1.5);
    expect(c.carMode).toBe(true);
    expect(c.speed).toBeGreaterThan(7.5);
    // Release sprint and stop -> reverts cleanly back to robot mode.
    run(c, {}, 1.0);
    expect(c.carMode).toBe(false);
  });

  it("uses predictive raycasts to transform into a boat before entering water and back to robot before leaving", () => {
    const zones = getDefaultWaterZones();
    expect(zones.length).toBeGreaterThanOrEqual(2);
    // Spawn is dry.
    expect(waterAt(zones, 0, 0)).toBeNull();
    // Approaching East Cove (cx=18, cz=-4, r=11.5 -> western shore at x=6.5) from dry land at x=5.6 heading +X:
    const c = new CharacterController(flatWorld, undefined, undefined, [], undefined, zones);
    c.teleport(5.6, 0, -4, Math.PI / 2);
    c.vx = 5.5;
    c.step({ ...emptyInput(), moveX: 1, sprint: 1 }, 0, DT);
    // Raycast triggers boatMode BEFORE physically crossing x=6.5!
    expect(c.inWater).toBe(false);
    expect(c.boatMode).toBe(true);

    // Drive into the lagoon -> floats inWater in boatMode.
    run(c, { moveX: 1, sprint: 1 }, 0.8);
    expect(c.inWater).toBe(true);
    expect(c.boatMode).toBe(true);
    expect(c.speed).toBeGreaterThan(6);

    // Raycast leaving water when heading out toward shore.
    const exitRay = raycastWater(zones, 7.1, -4, -5.5, 0, 0.48);
    expect(exitRay.leavingWater).toBe(true);
  });
});
