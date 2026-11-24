/**
 * Measures what a WebGPU client actually downloads (lazy GLSL chunks are never fetched).
 *   node scripts/bench/payload.ts [url]   → prints JSON { files, rawBytes, gzipBytes, brotliBytes }
 */
import { readFileSync, existsSync } from "node:fs";
import { gzipSync, brotliCompressSync } from "node:zlib";
import { join } from "node:path";
import { launch, desktop } from "../lib/browser.ts";

const url = process.argv[2] ?? "http://localhost:4173/";
const dist = process.env.DIST_DIR ?? "dist";
const browser = await launch();
const page = await (await browser.newContext(desktop)).newPage();
const paths = new Set<string>();
page.on("request", (r) => {
  const u = new URL(r.url());
  if (u.origin === new URL(url).origin) paths.add(u.pathname);
});
await page.goto(url);
await page.waitForFunction(() => document.documentElement.dataset.ready === "1", null, { timeout: 180_000 });
await browser.close();
let raw = 0, gz = 0, br = 0;
const files: Array<{ path: string; raw: number; brotli: number }> = [];
for (const p of paths) {
  const f = join(dist, p.endsWith("/") ? p + "index.html" : p);
  if (!existsSync(f)) continue;
  const b = readFileSync(f);
  const g = gzipSync(b, { level: 9 }).length;
  const r = brotliCompressSync(b).length;
  raw += b.length; gz += g; br += r;
  files.push({ path: p, raw: b.length, brotli: r });
}
files.sort((a, b) => b.raw - a.raw);
console.log(JSON.stringify({ files: files.length, rawBytes: raw, gzipBytes: gz, brotliBytes: br, largest: files.slice(0, 8) }, null, 2));
