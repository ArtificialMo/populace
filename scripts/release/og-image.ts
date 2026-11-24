/**
 * Social card (1200×630) for link previews on X: a frame of the actual build,
 * HUD hidden, with a small caption. Written to dist/og.png (assembled into the site root).
 *
 *   node scripts/release/og-image.ts [--url http://localhost:4173/]
 */
import { join } from "node:path";
import { parseArgs } from "node:util";
import { launch } from "../lib/browser.ts";
import { ROOT } from "../lib/releases.ts";
import { servePreview } from "../lib/serve.ts";

const { values } = parseArgs({ options: { url: { type: "string" } } });
const server = values.url ? null : await servePreview(4179);
const url = values.url ?? server!.url;
try {
  const b = await launch();
  const page = await b.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  await page.goto(`${url}?quality=high&scale=1`);
  await page.waitForFunction(() => document.documentElement.dataset.ready === "1", null, { timeout: 300_000 });
  await page.evaluate(() => {
    const g = (window as any).__game;
    g.paused = true;
    g.camera.autoFollow = false;
    g.camera.distance = 3.3;
    g.camera.yaw = -0.45;
    g.camera.pitch = 0.12;
    g.simulate(4);
    document.querySelector(".hud")?.remove();
    document.querySelector(".touch-ui")?.remove();
  });
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  // Software-rendered CI frames at this size can take well over 30 s.
  await page.screenshot({ path: join(ROOT, "dist", "og.png"), timeout: 300_000 });
  await b.close();
  console.log("wrote dist/og.png");
} finally {
  server?.stop();
}
