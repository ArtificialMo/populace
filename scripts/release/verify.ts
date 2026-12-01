/**
 * Verify a deployed site (preview or production).
 *
 *   node scripts/release/verify.ts --url https://populace.fun --version 2 [--browser]
 *
 * HTTP checks: latest page, permanent version path, version manifest, a hashed
 * asset (served with a JS MIME type), the oldest version (time travel), 404s.
 * --browser additionally boots the game in Chromium (WebGPU) and requires a clean start.
 */
import { parseArgs } from "node:util";
import { pad } from "../lib/releases.ts";

const { values } = parseArgs({ options: { url: { type: "string" }, version: { type: "string" }, browser: { type: "boolean", default: false } } });
const base = values.url!.replace(/\/$/, "");
const N = Number(values.version);
const failures: string[] = [];
const ok = (cond: boolean, msg: string) => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${msg}`);
  if (!cond) failures.push(msg);
};
const get = async (path: string, init?: RequestInit, expect404 = false) => {
  for (let i = 0; i < 5; i++) {
    try {
      const res = await fetch(base + path, { redirect: "manual", signal: AbortSignal.timeout(20_000), ...init });
      const retryable = res.status >= 500 || (!expect404 && res.status === 404);
      if (!retryable || i === 4) return res;
    } catch (e) {
      if (i === 4) throw e;
    }
    await new Promise((r) => setTimeout(r, 3000 * (i + 1)));
  }
  throw new Error("unreachable");
};

let root!: Response;
let html = "";
for (let i = 0; i < 6; i++) {
  root = await get(`/?_=${Date.now()}`);
  html = await root.text();
  if (root.status === 200 && html.includes(`Post #${pad(N)}`)) break;
  if (i < 5) await new Promise((r) => setTimeout(r, 5000));
}
ok(root.status === 200, `GET / → ${root.status}`);
ok(html.includes(`Post #${pad(N)}`), `/ serves Post #${pad(N)}`);
const perm = await get(`/v/${pad(N)}/`);
ok(perm.status === 200 && (await perm.text()).includes(`Post #${pad(N)}`), `/v/${pad(N)}/ serves the same version`);
let mRes!: Response;
let m: { latest: number; versions: Array<{ version: number }> } | null = null;
for (let i = 0; i < 6; i++) {
  mRes = await get(`/versions.json?_=${Date.now()}`);
  m = mRes.ok ? ((await mRes.json()) as { latest: number; versions: Array<{ version: number }> }) : null;
  if (mRes.ok && m?.latest === N) break;
  if (i < 5) await new Promise((r) => setTimeout(r, 5000));
}
ok(mRes.ok && m?.latest === N, `versions.json latest = ${m?.latest ?? mRes.status}`);
const asset = html.match(/assets\/[^"']+\.js/)?.[0];
if (asset) {
  const a = await get(`/${asset}`);
  ok(a.status === 200 && /javascript/.test(a.headers.get("content-type") ?? ""), `asset ${asset} → ${a.status} ${a.headers.get("content-type")}`);
  ok(/immutable/.test(a.headers.get("cache-control") ?? ""), `asset is cached immutably`);
}
ok(/default-src 'self'/.test(root.headers.get("content-security-policy") ?? ""), "CSP header present");
if (N > 1) {
  const oldest = await get("/v/001/");
  ok(oldest.status === 200 && (await oldest.text()).includes("Post #001"), "time travel: /v/001/ is still playable");
}
ok((await get("/v/99999/", undefined, true)).status === 404, "unknown version → 404");

if (values.browser) {
  const { launch } = await import("../lib/browser.ts");
  const b = await launch();
  try {
    const page = await b.newPage({ viewport: { width: 640, height: 360 } });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (msg) => msg.type() === "error" && errors.push(msg.text()));
    await page.goto(`${base}/?quality=low&scale=0.5`);
    const ready = await page
      .waitForFunction(() => document.documentElement.dataset.ready === "1", null, { timeout: 180_000 })
      .then(() => true)
      .catch(() => false);
    ok(ready, "game boots in a WebGPU browser");
    ok(errors.length === 0, `no console errors${errors.length ? `: ${errors.slice(0, 3).join(" | ")}` : ""}`);
  } finally {
    await b.close();
  }
}

if (failures.length) {
  console.error(`verification failed (${failures.length})`);
  process.exit(1);
}
console.log("verification passed");
