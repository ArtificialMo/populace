import type { Game } from "../game/game.ts";
import type { ScriptStep } from "../input/scripted.ts";
import { build } from "../version/buildInfo.ts";

/**
 * Deterministic in-browser benchmark (`?bench`). Plays a fixed input script
 * (walk, run, turn, jump, orbit) and records frame-time percentiles plus
 * render counters. Driven by scripts/bench/run.ts, compared against bench/baseline.json.
 */
export const BENCH_SCRIPT: ScriptStep[] = [
  { t: 1.0 },
  { t: 2.0, moveY: 1 },
  { t: 2.5, moveY: 1, sprint: 1 },
  { t: 1.5, moveX: 1, moveY: 0.6, sprint: 1, lookYaw: 0.8 },
  { t: 0.6, moveY: 1, sprint: 1, jump: true },
  { t: 0.8, moveY: 1, sprint: 1 },
  { t: 0.5, moveY: -1, jump: true },
  { t: 1.5, moveX: -1 },
  { t: 2.0, lookYaw: 1.4 },
  { t: 1.0 },
];

export interface BenchResult {
  version: number;
  commit: string;
  userAgent: string;
  durationS: number;
  frames: number;
  avgFps: number;
  frameMs: { p50: number; p90: number; p99: number; max: number };
  cpuMs: { avg: number; p90: number };
  drawCalls: number;
  activeMeshes: number;
  triangles: number;
  canvas: { width: number; height: number };
  jsHeapMB: number | null;
}

export function runBenchmark(game: Game): Promise<BenchResult> {
  const frames: number[] = [];
  const cpu: number[] = [];
  let last = performance.now();
  let maxDraw = 0;
  let maxMeshes = 0;
  let maxTris = 0;
  const script = game.runScript(BENCH_SCRIPT);
  const start = performance.now();
  return new Promise((resolve) => {
    const onFrame = () => {
      const now = performance.now();
      frames.push(now - last);
      last = now;
      const s = game.stats();
      cpu.push(s.cpuMs);
      maxDraw = Math.max(maxDraw, s.drawCalls);
      maxMeshes = Math.max(maxMeshes, s.activeMeshes);
      maxTris = Math.max(maxTris, s.triangles);
      if (script.done) {
        game.onFrame.splice(game.onFrame.indexOf(onFrame), 1);
        const sorted = frames.slice(5).sort((a, b) => a - b);
        const q = (p: number) => +(sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] ?? 0).toFixed(2);
        const total = (performance.now() - start) / 1000;
        const cs = [...cpu].sort((a, b) => a - b);
        const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
        resolve({
          version: build.version,
          commit: build.commit,
          userAgent: navigator.userAgent,
          durationS: +total.toFixed(2),
          frames: frames.length,
          avgFps: +(frames.length / total).toFixed(1),
          frameMs: { p50: q(0.5), p90: q(0.9), p99: q(0.99), max: +(sorted.at(-1) ?? 0).toFixed(2) },
          cpuMs: { avg: +(cs.reduce((a, b) => a + b, 0) / cs.length).toFixed(3), p90: +(cs[Math.floor(cs.length * 0.9)] ?? 0).toFixed(3) },
          drawCalls: maxDraw,
          activeMeshes: maxMeshes,
          triangles: Math.round(maxTris),
          canvas: { width: game.engine.getRenderWidth(), height: game.engine.getRenderHeight() },
          jsHeapMB: mem ? +(mem.usedJSHeapSize / 1048576).toFixed(1) : null,
        });
      }
    };
    game.onFrame.push(onFrame);
  });
}
