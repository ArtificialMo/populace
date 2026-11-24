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
  const quality = (params.get("quality") as "low" | "medium" | "high" | null) ?? (mobile ? "medium" : "high");
  const bench = params.has("bench");
  const fixed = params.get("scale");
  const { Game } = await import("./game/game.ts");
  const canvas = document.getElementById("game") as HTMLCanvasElement;
  const ssrParam = params.get("ssr");
  const reflections = ssrParam === null ? undefined : !(ssrParam === "0" || ssrParam === "false");
  const game = await Game.create({ canvas, mobile, quality, reflections, fixedResolution: bench ? Number(fixed ?? 1) : fixed ? Number(fixed) : undefined });
  (window as unknown as { __game: unknown }).__game = game;
  game.start();
  await game.whenReady();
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
