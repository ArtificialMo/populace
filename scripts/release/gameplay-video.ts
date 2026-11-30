/** Capture a short, silent gameplay clip from the built release for X. */
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { launch } from "../lib/browser.ts";
import type { Browser, BrowserContext } from "playwright";
import { servePreview } from "../lib/serve.ts";

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { out: { type: "string" } } });
  if (!values.out) throw new Error("usage: node scripts/release/gameplay-video.ts --out <mp4-path>");
  const clip = await createGameplayVideo();
  try {
    const outputPath = resolve(values.out);
    mkdirSync(dirname(outputPath), { recursive: true });
    copyFileSync(clip.path, outputPath);
    console.log(`wrote gameplay video to ${outputPath}`);
  } finally {
    clip.cleanup();
  }
}

export async function createGameplayVideo(): Promise<{ path: string; cleanup: () => void }> {
  const tempDir = mkdtempSync(join(tmpdir(), "populace-release-video-"));
  const mp4Path = join(tempDir, "gameplay.mp4");
  let server: Awaited<ReturnType<typeof servePreview>> | undefined;
  let browser: Browser | undefined;
  let context: BrowserContext | undefined;
  try {
    server = await servePreview(4179);
    browser = await launch();
    context = await browser.newContext({
      viewport: { width: 640, height: 360 },
      deviceScaleFactor: 1,
      recordVideo: { dir: tempDir, size: { width: 640, height: 360 } },
    });
    const page = await context.newPage();
    await page.goto(`${server.url}?quality=high&scale=0.5`);
    await page.waitForFunction(() => document.documentElement.dataset.ready === "1", null, { timeout: 180_000 });
    await page.evaluate(() => {
      const game = (window as any).__game;
      game.camera.autoFollow = false;
      game.camera.distance = 3.3;
      game.camera.yaw = -0.45;
      game.camera.pitch = 0.12;
      document.querySelector(".hud")?.remove();
      document.querySelector(".touch-ui")?.remove();
    });
    await page.locator("#game").focus();
    await page.waitForTimeout(700);
    await page.keyboard.down("KeyW");
    await page.waitForTimeout(900);
    await page.keyboard.down("Space");
    await page.waitForTimeout(160);
    await page.keyboard.up("Space");
    await page.keyboard.up("KeyW");
    await page.waitForTimeout(2_200);
    const recording = page.video();
    await context.close();
    context = undefined;
    await browser.close();
    browser = undefined;
    if (!recording) throw new Error("Playwright did not create a gameplay recording");
    const webmPath = await recording.path();
    // Browser and encoder clocks can differ. Select the gameplay at the end of the
    // recording using its packet times so the seek stays inside the actual video.
    const timestamps = execFileSync("ffprobe", [
      "-v", "error", "-select_streams", "v:0", "-show_entries", "packet=pts_time", "-of", "csv=p=0", webmPath,
    ], { encoding: "utf8" });
    const lastFrame = timestamps.trim().split(/\r?\n/).reduce((last, line) => {
      const time = Number.parseFloat(line);
      return Number.isFinite(time) ? Math.max(last, time) : last;
    }, 0);
    if (lastFrame < 2) throw new Error("Gameplay recording contains less than two seconds of video");
    const clipOffset = Math.max(0, lastFrame - 5.4);
    execFileSync("ffmpeg", [
      "-hide_banner", "-loglevel", "error", "-y", "-i", webmPath, "-ss", clipOffset.toFixed(3), "-t", "5.5",
      "-an", "-c:v", "libx264", "-profile:v", "high", "-pix_fmt", "yuv420p",
      "-r", "30", "-movflags", "+faststart", mp4Path,
    ], { stdio: "inherit" });
    const duration = Number(execFileSync("ffprobe", [
      "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=duration",
      "-of", "default=noprint_wrappers=1:nokey=1", mp4Path,
    ], { encoding: "utf8" }).trim());
    if (!Number.isFinite(duration) || duration < 2) throw new Error("Encoded gameplay clip contains less than two seconds of video");
    rmSync(webmPath, { force: true });
    console.log(`captured gameplay clip (${Math.round(statSync(mp4Path).size / 1024)} KB)`);
    return { path: mp4Path, cleanup: () => rmSync(tempDir, { recursive: true, force: true }) };
  } catch (error) {
    if (context) await context.close().catch(() => undefined);
    if (browser) await browser.close().catch(() => undefined);
    rmSync(tempDir, { recursive: true, force: true });
    throw error;
  } finally {
    server?.stop();
  }
}
