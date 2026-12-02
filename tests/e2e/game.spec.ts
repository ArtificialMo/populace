import { expect, test } from "@playwright/test";
import type { Game } from "../../src/game/game.ts";
import { openGame, state } from "./helpers.ts";

test("boots on WebGPU without errors or external requests", async ({ page }) => {
  const w = await openGame(page);
  await page.waitForTimeout(1000);
  const s = await page.evaluate(() => (window as any).__game.stats());
  expect(s.frames).toBeGreaterThan(2);
  expect(s.drawCalls).toBeGreaterThan(5);
  expect(w.errors).toEqual([]);
  expect(w.external, "builds must be self-contained (no CDN)").toEqual([]);
  await expect(page.locator(".brand__chip")).toHaveText(/Post #\d{3}/);
});

test("keyboard: WASD moves, Shift runs, Space jumps", async ({ page }) => {
  await openGame(page);
  await page.locator("#game").focus();
  const g = (fn: string) => page.evaluate(fn);
  await g("window.__game.paused = true");
  const before = await state(page);
  await page.keyboard.down("KeyW");
  await g("window.__game.simulate(1)");
  const walked = await state(page);
  expect(walked.speed).toBeGreaterThan(1.5);
  await page.keyboard.down("ShiftLeft");
  await g("window.__game.simulate(1)");
  const ran = await state(page);
  expect(ran.speed).toBeGreaterThan(walked.speed + 1);
  await page.keyboard.up("ShiftLeft");
  await page.keyboard.up("KeyW");
  // Camera looks along +Z at yaw 0, so W moves +Z.
  expect(ran.z - before.z).toBeGreaterThan(2);
  await page.keyboard.down("Space");
  await g("window.__game.simulate(0.2)");
  expect((await state(page)).y).toBeGreaterThan(0.3);
  await page.keyboard.up("Space");
  await g("window.__game.simulate(1.5)");
  expect((await state(page)).grounded).toBe(true);
});

test("touch: left stick moves, right stick looks, jump button jumps — simultaneously", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 640, height: 360 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  await openGame(page);
  await expect(page.locator(".touch-ui")).toBeVisible();
  await page.evaluate("window.__game.paused = true");
  const cdp = await ctx.newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", points: Array<{ x: number; y: number; id: number }>) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points.map((p) => ({ x: p.x, y: p.y, id: p.id, radiusX: 4, radiusY: 4, force: 1 })) });
  const before = await state(page);
  // Finger 1 on the left half, finger 2 on the right half.
  await touch("touchStart", [{ x: 120, y: 280, id: 1 }]);
  await touch("touchStart", [{ x: 120, y: 280, id: 1 }, { x: 520, y: 280, id: 2 }]);
  await touch("touchMove", [{ x: 120, y: 200, id: 1 }, { x: 580, y: 280, id: 2 }]); // full up + right
  await page.evaluate("window.__game.simulate(1)");
  const moving = await state(page);
  expect(moving.speed).toBeGreaterThan(3); // full deflection reaches the run zone
  expect(moving.camYaw).toBeGreaterThan(before.camYaw + 0.5);
  // Third finger taps jump while both sticks are held.
  const jump = await page.locator(".jump-btn").boundingBox();
  const jp = { x: jump!.x + jump!.width / 2, y: jump!.y + jump!.height / 2, id: 3 };
  await touch("touchStart", [{ x: 120, y: 200, id: 1 }, { x: 580, y: 280, id: 2 }, jp]);
  await page.evaluate("window.__game.simulate(0.15)");
  expect((await state(page)).y).toBeGreaterThan(0.2);
  await touch("touchEnd", []);
  await ctx.close();
});

test("time travel panel lists versions with the current one highlighted", async ({ page }) => {
  await openGame(page);
  await page.locator(".brand").click();
  await expect(page.locator(".tt__item").first()).toBeVisible();
  await expect(page.locator(".tt__item.is-current .tt__num")).toHaveText(/#\d{3}/);
  await page.keyboard.press("Escape");
  await expect(page.locator(".tt")).toBeHidden();
});

test("shows a graceful compatibility screen without WebGPU", async ({ page }) => {
  await page.goto("./?nowebgpu");
  await expect(page.locator("#compat")).toBeVisible();
  await expect(page.locator("#compat h1")).toContainText("needs WebGPU");
});

test("screen-space reflections run cleanly and can be shed at runtime", async ({ page }) => {
  const w = await openGame(page, "quality=low&scale=0.5&ssr=1");
  expect(await page.evaluate("!!window.__game.ssr")).toBe(true);
  await page.waitForTimeout(1500);
  const before = (await page.evaluate("window.__game.stats().frames")) as number;
  // Simulate a device that stays too slow at minimum resolution. Shedding is staged:
  // motion blur (if any) first, then cheaper reflections, then reflections off.
  await page.evaluate("window.__game.resolution.onStruggling()");
  expect(await page.evaluate("window.__game.ssr ? window.__game.ssr.ssrDownsample : -1")).toBe(2);
  await page.evaluate("window.__game.resolution.onStruggling()");
  expect(await page.evaluate("window.__game.ssr === null")).toBe(true);
  await page.waitForTimeout(1500);
  expect(await page.evaluate("window.__game.stats().frames")).toBeGreaterThan(before);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test("?ssr=0 disables reflections", async ({ page }) => {
  await openGame(page, "quality=high&scale=0.5&ssr=0");
  expect(await page.evaluate("window.__game.ssr")).toBeNull();
});

test("the dust mesh renders only while puffs are alive", async ({ page }) => {
  await openGame(page, "quality=high&scale=0.5");
  const samples = await page.evaluate(async () => {
    const game = (window as unknown as { __game: Game }).__game;
    const dust = game.groundFx!;
    game.paused = true;
    const sample = async () => {
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      return {
        instances: dust.dustMesh.thinInstanceCount,
        active: game.scene.getActiveMeshes().indexOf(dust.dustMesh) !== -1,
      };
    };
    const idle = await sample();
    dust.land(10);
    game.simulate(0.2);
    const landing = await sample();
    game.simulate(2);
    const expired = await sample();
    return { idle, landing, expired };
  });
  expect(samples.idle).toEqual({ instances: 0, active: false });
  expect(samples.landing.instances).toBeGreaterThan(0);
  expect(samples.landing.active).toBe(true);
  expect(samples.expired).toEqual({ instances: 0, active: false });
});

test("high-quality gameplay stays within 50 draw calls per frame", async ({ page }) => {
  const w = await openGame(page, "quality=high&scale=0.5&bench");
  await page.waitForFunction(() => document.documentElement.dataset.bench === "done", null, { timeout: 120_000 });
  const drawCalls = await page.evaluate(() => (window as unknown as { __bench: { drawCalls: number } }).__bench.drawCalls);
  expect(drawCalls).toBeGreaterThan(5);
  expect(drawCalls).toBeLessThanOrEqual(50);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test("grinding a rail emits flashy sparks and supports on-rail tricks", async ({ page }) => {
  const w = await openGame(page, "quality=high&scale=0.5");
  const result = await page.evaluate(async () => {
    const game = (window as unknown as { __game: Game }).__game;
    game.paused = true;
    const idleSparks = game.sparkFx.mesh.thinInstanceCount;
    // Drop onto the starter rail (x = 2.5, y = 0.72, z = 3.5..16.5) moving +Z.
    game.controller.teleport(2.5, 0.95, 4.5, 0);
    game.controller.grounded = false;
    game.controller.vz = 6;
    game.controller.vy = -1;
    game.runScript([
      { t: 0.35, moveY: 1, sprint: 1 },
      { t: 0.4, moveY: 1, sprint: 1, trick: true },
    ]);
    game.simulate(0.3);
    const grinding = game.controller.grinding;
    const grindSparks = game.sparkFx.mesh.thinInstanceCount;
    game.simulate(0.25);
    const combo = game.controller.combo;
    const trickActive = game.controller.trickKind !== null || combo >= 2;
    return { idleSparks, grinding, grindSparks, combo, trickActive, railCount: game.rails.length };
  });
  expect(result.railCount).toBeGreaterThanOrEqual(8);
  expect(result.idleSparks).toBe(0);
  expect(result.grinding).toBe(true);
  expect(result.grindSparks).toBeGreaterThan(15);
  expect(result.trickActive).toBe(true);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test("double jump off a rail triggers a random quick trick and updates the combo meter", async ({ page }) => {
  const w = await openGame(page, "quality=high&scale=0.5");
  const result = await page.evaluate(async () => {
    const game = (window as unknown as { __game: Game }).__game;
    game.paused = true;
    // Drop onto starter launch rail, grind briefly, jump off, then double jump mid-air.
    game.controller.teleport(2.5, 0.92, 5.0, 0);
    game.controller.grounded = false;
    game.controller.vz = 6.5;
    game.controller.vy = -1;
    game.runScript([
      { t: 0.25, moveY: 1, sprint: 1 },
      { t: 0.18, moveY: 1, sprint: 1, jump: true },
      { t: 0.25, moveY: 1, sprint: 1, jump: true },
    ]);
    game.simulate(0.5);
    return {
      combo: game.controller.combo,
      comboScore: game.controller.comboScore,
      comboMeter: game.controller.comboMeter,
      label: game.controller.lastTrickLabel,
      hudVisible: document.querySelector(".trick-hud")?.classList.contains("is-visible") ?? false,
    };
  });
  expect(result.combo).toBeGreaterThanOrEqual(2);
  expect(result.comboScore).toBeGreaterThan(300);
  expect(result.comboMeter).toBeGreaterThan(0.5);
  expect(result.label.startsWith("QUICK ")).toBe(true);
  expect(result.hudVisible).toBe(true);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test("robot smoothly transforms into a skateboard to grind and back into a robot on landing", async ({ page }) => {
  const w = await openGame(page, "quality=high&scale=0.5");
  const result = await page.evaluate(async () => {
    const game = (window as unknown as { __game: Game }).__game;
    game.paused = true;
    const initialBoardVisible = game.skateboard.mesh.isVisible;
    // Drop onto starter launch rail -> morphs into skateboard!
    game.controller.teleport(2.5, 0.95, 5.0, 0);
    game.controller.grounded = false;
    game.controller.vz = 7;
    game.controller.vy = -1;
    game.runScript([{ t: 0.8, moveY: 1, sprint: 1 }]);
    game.simulate(0.6);
    const grindingBoardVisible = game.skateboard.mesh.isVisible;
    const grindingMorph = game.animator.boardMorph;
    // Jump off sideways onto the floor -> smoothly morphs back into robot!
    game.runScript([
      { t: 0.35, moveX: 1, jump: true },
      { t: 1.8 },
    ]);
    game.simulate(1.8);
    return {
      initialBoardVisible,
      grindingBoardVisible,
      grindingMorph,
      landedGrounded: game.controller.grounded,
      landedBoardVisible: game.skateboard.mesh.isVisible,
      landedMorph: game.animator.boardMorph,
    };
  });
  expect(result.initialBoardVisible).toBe(false);
  expect(result.grindingBoardVisible).toBe(true);
  expect(result.grindingMorph).toBeGreaterThan(0.8);
  expect(result.landedGrounded).toBe(true);
  expect(result.landedBoardVisible).toBe(false);
  expect(result.landedMorph).toBeLessThan(0.1);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test("sprinting over 2 seconds transforms the robot into a car and stopping reverts to robot", async ({ page }) => {
  const w = await openGame(page, "quality=high&scale=0.5");
  const result = await page.evaluate(async () => {
    const game = (window as unknown as { __game: Game }).__game;
    game.paused = true;
    const beforeCar = game.car.mesh.isVisible;
    game.runScript([{ t: 3.0, moveY: 1, sprint: 1 }]);
    game.simulate(2.7);
    const duringCarMode = game.controller.carMode;
    const duringCarVisible = game.car.mesh.isVisible;
    const duringSpeed = game.controller.speed;
    game.runScript([{ t: 1.5 }]);
    game.simulate(1.2);
    return {
      beforeCar,
      duringCarMode,
      duringCarVisible,
      duringSpeed,
      afterCarMode: game.controller.carMode,
      afterCarVisible: game.car.mesh.isVisible,
    };
  });
  expect(result.beforeCar).toBe(false);
  expect(result.duringCarMode).toBe(true);
  expect(result.duringCarVisible).toBe(true);
  expect(result.duringSpeed).toBeGreaterThan(7);
  expect(result.afterCarMode).toBe(false);
  expect(result.afterCarVisible).toBe(false);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test("raycast transforms the robot into a boat entering water and back to robot leaving water", async ({ page }) => {
  const w = await openGame(page, "quality=high&scale=0.5");
  const result = await page.evaluate(async () => {
    const game = (window as unknown as { __game: Game }).__game;
    game.paused = true;
    const beforeBoat = game.boat.mesh.isVisible;
    // Run into East Cove water lagoon (cx=18, cz=-4, r=11.5 -> western shore at x=6.5).
    game.controller.teleport(4.5, 0, -4, Math.PI / 2);
    game.runScript([{ t: 1.5, moveX: 1, sprint: 1 }]);
    game.simulate(1.1);
    const inWater = game.controller.inWater;
    const boatMode = game.controller.boatMode;
    const boatVisible = game.boat.mesh.isVisible;
    const boatMorph = game.animator.boatMorph;
    // Drive straight back west (-X) onto dry shore -> raycast exits boat mode and unfolds robot!
    game.camera.yaw = 0;
    game.runScript([
      { t: 1.8, moveX: -1, sprint: 1 },
      { t: 0.9 },
    ]);
    game.simulate(2.6);
    return {
      beforeBoat,
      inWater,
      boatMode,
      boatVisible,
      boatMorph,
      afterInWater: game.controller.inWater,
      afterBoatVisible: game.boat.mesh.isVisible,
    };
  });
  expect(result.beforeBoat).toBe(false);
  expect(result.inWater).toBe(true);
  expect(result.boatMode).toBe(true);
  expect(result.boatVisible).toBe(true);
  expect(result.boatMorph).toBeGreaterThan(0.8);
  expect(result.afterInWater).toBe(false);
  expect(result.afterBoatVisible).toBe(false);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});
