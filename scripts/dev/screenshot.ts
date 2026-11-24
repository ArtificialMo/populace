/**
 * Visual inspection tool for agents and humans.
 *   node scripts/dev/screenshot.ts --url http://localhost:4173/ --out shots --script walk --at 1,3,5
 * Saves PNGs, prints console errors and any request that leaves the page's origin
 * (builds must be self-contained: no CDN fetches).
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { launch, desktop, phone } from "../lib/browser.ts";

const { values } = parseArgs({
  options: {
    url: { type: "string", default: "http://localhost:4173/" },
    out: { type: "string", default: "shots" },
    script: { type: "string", default: "idle" },
    at: { type: "string", default: "1.5" },
    device: { type: "string", default: "desktop" },
    width: { type: "string" },
    height: { type: "string" },
    scale: { type: "string", default: "1" },
    prefix: { type: "string", default: "shot" },
    /** Deterministic: pause real time and simulate exactly to each --at (game seconds). */
    sim: { type: "boolean", default: true },
    yaw: { type: "string" },
    distance: { type: "string" },
    noFollow: { type: "boolean", default: false },
    /** CSS selector to click once the game is ready (e.g. ".brand" opens time travel). */
    click: { type: "string" },
  },
});

const SCRIPTS: Record<string, unknown[]> = {
  idle: [{ t: 60 }],
  walk: [{ t: 0.3 }, { t: 60, moveY: 1 }],
  run: [{ t: 0.3 }, { t: 60, moveY: 1, sprint: 1 }],
  turn: [{ t: 0.3 }, { t: 1.2, moveY: 1, sprint: 1 }, { t: 60, moveX: 1, moveY: 0.3, sprint: 1 }],
  jump: [{ t: 0.3 }, { t: 0.5, moveY: 1, sprint: 1 }, { t: 0.5, moveY: 1, sprint: 1, jump: true }, { t: 60, moveY: 1, sprint: 1 }],
  side: [{ t: 0.3 }, { t: 60, moveX: 1 }],
  toward: [{ t: 0.3 }, { t: 60, moveY: -1 }],
  orbit: [{ t: 0.3 }, { t: 60, lookYaw: 0.9 }],
  siderun: [{ t: 0.3 }, { t: 60, moveX: 1, sprint: 1 }],
  sidejump: [{ t: 0.3 }, { t: 0.7, moveX: 1, sprint: 1 }, { t: 0.45, moveX: 1, sprint: 1, jump: true }, { t: 60, moveX: 1, sprint: 1 }],
  stop: [{ t: 0.3 }, { t: 1.2, moveX: 1, sprint: 1 }, { t: 60 }],
};

mkdirSync(values.out!, { recursive: true });
const browser = await launch();
const base = values.device === "phone" ? phone : desktop;
const ctx = await browser.newContext({
  ...base,
  viewport: values.width ? { width: Number(values.width), height: Number(values.height ?? 720) } : base.viewport,
  deviceScaleFactor: Number(values.scale) || base.deviceScaleFactor,
});
const page = await ctx.newPage();
const origin = new URL(values.url!).origin;
const errors: string[] = [];
const external: string[] = [];
page.on("console", (m) => {
  if (m.type() === "error" || m.type() === "warning") errors.push(`[${m.type()}] ${m.text()}`);
});
page.on("pageerror", (e) => errors.push(`[pageerror] ${e.message}`));
page.on("request", (r) => {
  const u = r.url();
  if (!u.startsWith(origin) && !u.startsWith("data:") && !u.startsWith("blob:")) external.push(u);
});
await page.goto(values.url!, { waitUntil: "load" });
try {
  await page.waitForFunction(() => document.documentElement.dataset.ready === "1", null, { timeout: Number(process.env.READY_TIMEOUT ?? 120_000) });
} catch (e) {
  await page.screenshot({ path: join(values.out!, `${values.prefix}-FAILED.png`) });
  console.log("Game did not become ready.\nCONSOLE:\n" + errors.join("\n") + "\nEXTERNAL:\n" + external.join("\n"));
  await browser.close();
  process.exit(1);
}
const steps = SCRIPTS[values.script!] ?? SCRIPTS.idle;
await page.evaluate(
  ([s, sim, yaw, dist, noFollow]) => {
    const g = (window as any).__game;
    g.paused = sim;
    if (yaw !== null) g.camera.yaw = yaw;
    if (dist !== null) g.camera.distance = dist;
    if (noFollow) g.camera.autoFollow = false;
    g.runScript(s);
  },
  [steps, values.sim, values.yaw !== undefined ? Number(values.yaw) : null, values.distance !== undefined ? Number(values.distance) : null, values.noFollow] as const,
);
if (values.click) {
  await page.click(values.click);
  await page.waitForTimeout(800);
}
const t0 = Date.now();
let simulated = 0;
const nextFrames = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
for (const at of values.at!.split(",").map(Number)) {
  if (values.sim) {
    await page.evaluate((d) => (window as any).__game.simulate(d), at - simulated);
    simulated = at;
    await nextFrames();
  } else {
    const wait = at * 1000 - (Date.now() - t0);
    if (wait > 0) await page.waitForTimeout(wait);
  }
  const file = join(values.out!, `${values.prefix}-${values.script}-${at}s.png`);
  await page.screenshot({ path: file });
  const stats = await page.evaluate(() => (window as any).__game.stats());
  console.log(`saved ${file}  stats=${JSON.stringify(stats)}`);
}
if (errors.length) console.log("CONSOLE:\n" + errors.join("\n"));
if (external.length) console.log("EXTERNAL REQUESTS (must be none):\n" + external.join("\n"));
await browser.close();
