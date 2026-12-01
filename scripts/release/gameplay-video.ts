/** Capture a silent gameplay clip from the built release for X. */
import { execFileSync, spawn } from "node:child_process";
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
// On CPU SwiftShader (Linux CI), stopping the background rAF loop, rendering on-demand at 640x360
// with quality=low&ssr=0&scale=0.75, piping JPEGs directly into FFmpeg, and Lanczos-upscaling to 720p
// cuts capture time from >30 min down to ~2-3 min.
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

function writeFrame(stream: NodeJS.WritableStream, buf: Buffer): Promise<void> {
  if (stream.write(buf)) return Promise.resolve();
  return new Promise((resolveWrite, rejectWrite) => {
    const onError = (err: Error) => {
      stream.off("drain", onDrain);
      rejectWrite(err);
    };
    const onDrain = () => {
      stream.off("error", onError);
      resolveWrite();
    };
    stream.once("error", onError);
    stream.once("drain", onDrain);
  });
}

export async function createGameplayVideo(announcement = false): Promise<{ path: string; cleanup: () => void }> {
  const introSeconds = announcement ? 3 : 0;
  const seconds = SECONDS + introSeconds;
  const totalFrames = FPS * seconds;
  const tempDir = mkdtempSync(join(tmpdir(), "populace-release-video-"));
  const mp4Path = join(tempDir, "gameplay.mp4");
  let server: Awaited<ReturnType<typeof servePreview>> | undefined;
  let browser: Browser | undefined;
  let ffmpeg: ReturnType<typeof spawn> | undefined;
  try {
    server = await servePreview(4179);
    browser = await launch();
    const page = await browser.newPage({ viewport: { width: CAPTURE_WIDTH, height: CAPTURE_HEIGHT }, deviceScaleFactor: 1 });
    // On Linux CI (CPU SwiftShader), low quality + SSR disabled + 0.75 render scale cuts cloud raymarching
    // in half and skips SSR ray-marching while keeping crisp robot shading, rim light, shadows, and sky.
    const qs = IS_LINUX ? "quality=low&ssr=0&scale=0.75" : "quality=high&scale=1";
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
    // Flush two render frames so initial WebGPU pipelines finish compiling before stopping the loop.
    await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
    // Stop the continuous rAF render loop so CPU SwiftShader never wastes cycles rendering duplicate uncaptured frames.
    await page.evaluate(() => {
      (window as any).__game.engine.stopRenderLoop();
    });

    const ffmpegArgs = [
      "-hide_banner", "-loglevel", "error", "-y",
      "-framerate", String(FPS),
      "-f", "image2pipe", "-vcodec", "mjpeg", "-i", "-",
      "-an",
      ...(CAPTURE_WIDTH !== WIDTH || CAPTURE_HEIGHT !== HEIGHT ? ["-vf", `scale=${WIDTH}:${HEIGHT}:flags=lanczos`] : []),
      "-c:v", "libx264", "-crf", "18",
      "-profile:v", "high", "-pix_fmt", "yuv420p", "-movflags", "+faststart", mp4Path,
    ];
    ffmpeg = spawn("ffmpeg", ffmpegArgs, { stdio: ["pipe", "inherit", "inherit"] });
    const ffmpegExit = new Promise<void>((resolveExit, rejectExit) => {
      ffmpeg!.once("error", rejectExit);
      ffmpeg!.once("close", (code) => {
        if (code === 0) resolveExit();
        else rejectExit(new Error(`ffmpeg exited with code ${code}`));
      });
    });

    // Advance a fixed amount of game time and render exactly once per captured frame.
    const waveFrame = Math.round(FPS * 1.1);
    for (let frame = 0; frame < totalFrames; frame++) {
      const triggerWave = announcement && frame === waveFrame;
      const startRun = announcement && frame === FPS * introSeconds;
      await page.evaluate(
        ({ fps, triggerWave, startRun, sequence }) => {
          const game = (window as any).__game;
          if (triggerWave) game.animator.wave?.();
          if (startRun) {
            const activeSteps = Array.isArray(game.showcaseSteps) && game.showcaseSteps.length ? game.showcaseSteps : sequence;
            game.camera.yaw = -0.45;
            game.camera.pitch = 0.12;
            game.camera.distance = 3.3;
            game.runScript(activeSteps);
          }
          game.simulate(1 / fps, fps);
          game.glint?.update();
          game.engine.beginFrame();
          game.scene.render();
          game.engine.endFrame();
        },
        { fps: FPS, triggerWave, startRun, sequence: fallbackSteps },
      );

      const jpeg = await page.screenshot({ type: "jpeg", quality: 92, timeout: 120_000 });
      await writeFrame(ffmpeg.stdin!, jpeg);
      if ((frame + 1) % (FPS * 3) === 0) console.log(`captured ${(frame + 1) / FPS}s of gameplay`);
    }

    ffmpeg.stdin!.end();
    await ffmpegExit;
    ffmpeg = undefined;
    await browser.close();
    browser = undefined;

    const { streams: [video] } = JSON.parse(execFileSync("ffprobe", [
      "-v", "error", "-select_streams", "v:0", "-show_entries",
      "stream=width,height,avg_frame_rate,duration,nb_frames", "-of", "json", mp4Path,
    ], { encoding: "utf8" }));
    const sizeBytes = statSync(mp4Path).size;
    if (video?.width !== WIDTH || video?.height !== HEIGHT || video?.avg_frame_rate !== `${FPS}/1` ||
        Number(video.duration) !== seconds || Number(video.nb_frames) !== totalFrames || sizeBytes < 200_000) {
      throw new Error(`Gameplay video did not meet requirements (${video?.width}x${video?.height}, ${video?.avg_frame_rate}, ${video?.duration}s, ${Math.round(sizeBytes / 1024)} KB)`);
    }
    console.log(`captured ${WIDTH}x${HEIGHT}, ${FPS} fps, ${seconds}s (${Math.round(sizeBytes / 1024)} KB)`);
    return { path: mp4Path, cleanup: () => rmSync(tempDir, { recursive: true, force: true }) };
  } catch (error) {
    if (ffmpeg) ffmpeg.kill("SIGKILL");
    if (browser) await browser.close().catch(() => undefined);
    rmSync(tempDir, { recursive: true, force: true });
    throw error;
  } finally {
    server?.stop();
  }
}
