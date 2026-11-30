import "./ui/styles.css";
import { detectWebGPU, isMobileDevice, showCompatScreen } from "./boot/compat.ts";
import { build } from "./version/buildInfo.ts";
import { mountHud } from "./ui/hud.ts";

/**
 * Boot: detect WebGPU first (cheap), then lazily import the engine chunk.
 * Browsers without WebGPU never download Babylon.js.
 */
async function boot(): Promise<void> {
  const params = new URLSearchParams(location.search);
  const hud = mountHud();
  const compat = params.has("nowebgpu") ? { ok: false as const, reason: "WebGPU disabled by ?nowebgpu." } : await detectWebGPU();
  if (!compat.ok) {
    showCompatScreen(compat.reason);
    return;
  }
  const mobile = isMobileDevice();
  const qParam = params.get("quality");
  const quality: "low" | "medium" | "high" =
    qParam === "low" || qParam === "medium" || qParam === "high" ? qParam : mobile ? "medium" : "high";
  const bench = params.has("bench");
  const fixedParam = params.get("scale");
  const parsedScale = fixedParam !== null ? Number(fixedParam) : NaN;
  const fixedResolution = Number.isFinite(parsedScale) && parsedScale > 0 ? parsedScale : bench ? 1 : undefined;
  const { Game } = await import("./game/game.ts");
  const canvas = document.getElementById("game") as HTMLCanvasElement;
  const ssrParam = params.get("ssr");
  const reflections = ssrParam === null ? undefined : !(ssrParam === "0" || ssrParam === "false");
  const game = await Game.create({ canvas, mobile, quality, reflections, fixedResolution });
  (window as unknown as { __game: unknown }).__game = game;
  game.start();
  try {
    await game.whenReady();
  } catch (err) {
    game.dispose();
    throw err;
  }
  hud.ready(game);
  document.documentElement.dataset.ready = "1";
  if (bench) {
    const { runBenchmark } = await import("./debug/benchmark.ts");
    const result = await runBenchmark(game);
    (window as unknown as { __bench: unknown }).__bench = result;
    document.documentElement.dataset.bench = "done";
  }
  console.info(`[game] version ${build.version} (${build.commit}) ready`);
}

boot().catch((err: unknown) => {
  console.error(err);
  showCompatScreen("Something went wrong starting the game. Try reloading, or a recent Chrome, Edge or Safari.");
});
