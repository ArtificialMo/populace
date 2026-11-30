/** Capture a silent gameplay clip from the built release for X. */
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import type { Browser } from "playwright";
import { IS_LINUX, launch } from "../lib/browser.ts";
import { servePreview } from "../lib/serve.ts";
import type { ScriptStep } from "../../src/input/scripted.ts";

const WIDTH = 1280;
const HEIGHT = 720;
// On CPU SwiftShader (Linux CI), capturing a 640x360 viewport with SSR off and upscaling in FFmpeg
// keeps groundFx dust puffs, footprints, shadows, and clouds while finishing in ~2-4 min instead of >30 min.
const CAPTURE_WIDTH = IS_LINUX ? 640 : WIDTH;
const CAPTURE_HEIGHT = IS_LINUX ? 360 : HEIGHT;
const FPS = IS_LINUX ? 24 : 60;
const SECONDS = IS_LINUX ? 8 : 12;

const fallbackSteps: ScriptStep[] = [
  { t: 1.4, moveY: 1 },
  { t: 1.2, moveY: 1, sprint: 1, lookYaw: 0.25 },
  { t: 0.9, moveY: 1, sprint: 1, jump: true },
  { t: 0.7, moveY: 1, sprint: 1, lookYaw: -0.35 },
  { t: 0.9, moveY: 1, sprint: 1, jump: true },
  { t: 1.1, moveY: 1, sprint: 1, lookYaw: 0.55 },
  { t: 0.9, moveY: 1, sprint: 1, jump: true },
  { t: 1.0, moveY: 1, lookYaw: -0.45 },
  { t: 0.9, moveY: 1, sprint: 1, jump: true },
  { t: 1.2, moveY: 1, sprint: 1, lookYaw: 0.4 },
  { t: 0.9, moveY: 1, sprint: 1, jump: true },
  { t: 1.4, moveY: 1, lookYaw: 0.3 },
];

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { out: { type: "string" }, announcement: { type: "boolean" } } });
  if (!values.out) throw new Error("usage: node scripts/release/gameplay-video.ts --out <mp4-path> [--announcement]");
  const clip = await createGameplayVideo(values.announcement);
  try {
    const outputPath = resolve(values.out);
    mkdirSync(dirname(outputPath), { recursive: true });
    copyFileSync(clip.path, outputPath);
    console.log(`wrote gameplay video to ${outputPath}`);
  } finally {
    clip.cleanup();
  }
}

export async function createGameplayVideo(announcement = false): Promise<{ path: string; cleanup: () => void }> {
  const introSeconds = announcement ? 3 : 0;
  const seconds = SECONDS + introSeconds;
  const tempDir = mkdtempSync(join(tmpdir(), "populace-release-video-"));
  const mp4Path = join(tempDir, "gameplay.mp4");
  let server: Awaited<ReturnType<typeof servePreview>> | undefined;
  let browser: Browser | undefined;
  try {
    server = await servePreview(4179);
    browser = await launch();
    const page = await browser.newPage({ viewport: { width: CAPTURE_WIDTH, height: CAPTURE_HEIGHT }, deviceScaleFactor: 1 });
    // On Linux CI (CPU SwiftShader), medium quality with SSR disabled + 0.75 render scale on a 640x360 viewport
    // keeps landing dust puffs, footprints, shadows, and clouds without CPU ray-marching bottlenecks.
    const qs = IS_LINUX ? "quality=medium&ssr=0&scale=0.75" : "quality=high&scale=1";
    await page.goto(`${server.url}?${qs}`);
    await page.waitForFunction(() => document.documentElement.dataset.ready === "1", null, { timeout: 180_000 });
    await page.evaluate(({ sequence, announcement }) => {
      const game = (window as any).__game;
      const activeSteps = Array.isArray(game.showcaseSteps) && game.showcaseSteps.length ? game.showcaseSteps : sequence;
      game.paused = true;
      game.camera.autoFollow = false;
      game.camera.distance = announcement ? 2.7 : 3.3;
      game.camera.yaw = announcement ? game.controller.yaw + Math.PI + 0.16 : -0.45;
      game.camera.pitch = announcement ? 0.14 : 0.12;
      if (announcement) {
        // Drop in from above so the clip opens with a lively landing + dust ring before waving.
        game.controller.teleport(0, 2.1, 0, game.controller.yaw);
        game.controller.grounded = false;
      } else {
        game.runScript(activeSteps);
      }
      document.querySelector(".hud")?.remove();
      document.querySelector(".touch-ui")?.remove();
    }, { sequence: fallbackSteps, announcement });
    // Flush one render frame so initial WebGPU pipelines finish compiling before the screenshot timer starts.
    await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));

    // Advance a fixed amount of game time per captured image, independent of the runner's render speed.
    const waveFrame = Math.round(FPS * 1.1);
    for (let frame = 0; frame < FPS * seconds; frame++) {
      if (announcement && frame === waveFrame) {
        await page.evaluate(() => {
          (window as any).__game.animator.wave?.();
        });
      }
      if (announcement && frame === FPS * introSeconds) {
        await page.evaluate((sequence) => {
          const game = (window as any).__game;
          const activeSteps = Array.isArray(game.showcaseSteps) && game.showcaseSteps.length ? game.showcaseSteps : sequence;
          game.camera.yaw = -0.45;
          game.camera.pitch = 0.12;
          game.camera.distance = 3.3;
          game.runScript(activeSteps);
        }, fallbackSteps);
      }
      await page.evaluate((fps) => {
        (window as any).__game.simulate(1 / fps, fps);
      }, FPS);
      await page.screenshot({ path: join(tempDir, `frame-${String(frame).padStart(4, "0")}.jpg`), type: "jpeg", quality: 94, timeout: 120_000 });
      if ((frame + 1) % (FPS * 3) === 0) console.log(`captured ${(frame + 1) / FPS}s of gameplay`);
    }
    await browser.close();
    browser = undefined;

    const ffmpegArgs = [
      "-hide_banner", "-loglevel", "error", "-y", "-framerate", String(FPS),
      "-i", join(tempDir, "frame-%04d.jpg"), "-an",
      ...(CAPTURE_WIDTH !== WIDTH || CAPTURE_HEIGHT !== HEIGHT ? ["-vf", `scale=${WIDTH}:${HEIGHT}:flags=lanczos`] : []),
      "-c:v", "libx264", "-crf", "18",
      "-profile:v", "high", "-pix_fmt", "yuv420p", "-movflags", "+faststart", mp4Path,
    ];
    execFileSync("ffmpeg", ffmpegArgs, { stdio: "inherit" });
    const { streams: [video] } = JSON.parse(execFileSync("ffprobe", [
      "-v", "error", "-select_streams", "v:0", "-show_entries",
      "stream=width,height,avg_frame_rate,duration,nb_frames", "-of", "json", mp4Path,
    ], { encoding: "utf8" }));
    if (video?.width !== WIDTH || video?.height !== HEIGHT || video?.avg_frame_rate !== `${FPS}/1` ||
        Number(video.duration) !== seconds || Number(video.nb_frames) !== FPS * seconds) {
      throw new Error("Gameplay video did not meet the resolution, frame rate, or duration requirements");
    }
    console.log(`captured ${WIDTH}x${HEIGHT}, ${FPS} fps, ${seconds}s (${Math.round(statSync(mp4Path).size / 1024)} KB)`);
    return { path: mp4Path, cleanup: () => rmSync(tempDir, { recursive: true, force: true }) };
  } catch (error) {
    if (browser) await browser.close().catch(() => undefined);
    rmSync(tempDir, { recursive: true, force: true });
    throw error;
  } finally {
    server?.stop();
  }
}
