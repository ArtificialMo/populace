/**
 * Performance benchmark + regression gate.
 *
 *   node scripts/bench/run.ts [--url http://localhost:4173/] [--update-baseline] [--strict-timing]
 *
 * Deterministic metrics (draw calls, triangles, active meshes, download size)
 * are always enforced against bench/baseline.json. Frame-time metrics are only
 * enforced with --strict-timing on a stable real-GPU machine (software
 * renderers in CI produce meaningless FPS).
 */
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { parseArgs } from "node:util";
import { execFileSync } from "node:child_process";
import { launch } from "../lib/browser.ts";
import { ROOT } from "../lib/releases.ts";
import { join } from "node:path";
import { servePreview } from "../lib/serve.ts";

const { values } = parseArgs({
  options: {
    url: { type: "string", default: "http://localhost:4173/" },
    "update-baseline": { type: "boolean", default: false },
    "strict-timing": { type: "boolean", default: false },
    width: { type: "string", default: "1280" },
    height: { type: "string", default: "720" },
    /** Start a preview server for dist/ instead of using --url. */
    serve: { type: "boolean", default: false },
  },
});

const BASELINE = join(ROOT, "bench", "baseline.json");

/** Budgets are absolute ceilings; baseline comparisons catch relative regressions. */
const BUDGETS = {
  brotliBytes: 480 * 1024,
  drawCalls: 140,
  triangles: 150_000,
  // Real-GPU timing budgets (desktop target 120 FPS → 8.3 ms).
  p90FrameMs: 8.6,
  cpuMsAvg: 2.0,
};
const TOLERANCE = { drawCalls: 1.1, triangles: 1.1, activeMeshes: 1.15, brotliBytes: 1.05 };

const server = values.serve ? await servePreview(4178) : null;
if (server) values.url = server.url;
const browser = await launch();
const ctx = await browser.newContext({ viewport: { width: Number(values.width), height: Number(values.height) }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
await page.goto(new URL("?bench&scale=1", values.url).href);
await page.waitForFunction(() => document.documentElement.dataset.bench === "done", null, { timeout: 900_000 });
const result = (await page.evaluate(() => (window as any).__bench)) as Record<string, any>;
await browser.close();

const payload = JSON.parse(execFileSync(process.execPath, [join(ROOT, "scripts/bench/payload.ts"), values.url!], { encoding: "utf8" }));
result.download = { files: payload.files, rawBytes: payload.rawBytes, gzipBytes: payload.gzipBytes, brotliBytes: payload.brotliBytes };

server?.stop();
mkdirSync(join(ROOT, "bench", "results"), { recursive: true });
const out = join(ROOT, "bench", "results", `v${String(result.version).padStart(3, "0")}-${Date.now()}.json`);
writeFileSync(out, JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));

const failures: string[] = [];
const check = (name: string, value: number, limit: number) => {
  const ok = value <= limit;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name.padEnd(28)} ${value} (limit ${Math.round(limit * 100) / 100})`);
  if (!ok) failures.push(name);
};
check("budget.download.brotliBytes", result.download.brotliBytes, BUDGETS.brotliBytes);
check("budget.drawCalls", result.drawCalls, BUDGETS.drawCalls);
check("budget.triangles", result.triangles, BUDGETS.triangles);
if (values["strict-timing"]) {
  check("budget.frameMs.p90", result.frameMs.p90, BUDGETS.p90FrameMs);
  check("budget.cpuMs.avg", result.cpuMs.avg, BUDGETS.cpuMsAvg);
}
if (existsSync(BASELINE) && !values["update-baseline"]) {
  const base = JSON.parse(readFileSync(BASELINE, "utf8"));
  check("regression.drawCalls", result.drawCalls, base.drawCalls * TOLERANCE.drawCalls);
  check("regression.triangles", result.triangles, base.triangles * TOLERANCE.triangles);
  check("regression.activeMeshes", result.activeMeshes, base.activeMeshes * TOLERANCE.activeMeshes);
  check("regression.brotliBytes", result.download.brotliBytes, base.download.brotliBytes * TOLERANCE.brotliBytes);
}
if (values["update-baseline"]) {
  writeFileSync(BASELINE, JSON.stringify({ ...result, note: "Deterministic metrics are enforced; timings are informational unless measured on reference hardware." }, null, 2) + "\n");
  console.log(`baseline updated → ${BASELINE}`);
}
if (failures.length) {
  console.error(`\nPerformance gate failed: ${failures.join(", ")}`);
  process.exit(1);
}
