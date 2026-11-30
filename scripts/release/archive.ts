/**
 * Permanent version archive in Cloudflare R2. Versions are IMMUTABLE once uploaded.
 *
 *   node scripts/release/archive.ts upload   --version 1 [--dir dist] [--dry-run]
 *   node scripts/release/archive.ts verify   --version 1
 *   node scripts/release/archive.ts list
 *   node scripts/release/archive.ts download --version 1 --out archive/v/001
 *
 * Layout: v/NNN/<build files>, v/NNN/.archive.json (sha256 of every file).
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { parseArgs } from "node:util";
import { R2, contentType } from "../lib/r2.ts";
import { fileManifest, sha256, type FileManifest } from "../lib/files.ts";
import { pad, ROOT } from "../lib/releases.ts";
import { isDryRun } from "../lib/env.ts";
import { execFileSync } from "node:child_process";

const SITE_GLOBAL_PREFIXES = ["compute/", "social/"];
const SITE_GLOBAL_FILES = new Set(["_redirects", "_headers"]);
const isSiteGlobal = (p: string) => SITE_GLOBAL_FILES.has(p) || SITE_GLOBAL_PREFIXES.some((pre) => p.startsWith(pre));

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    version: { type: "string" },
    dir: { type: "string", default: join(ROOT, "dist") },
    out: { type: "string" },
    "dry-run": { type: "boolean", default: false },
    /** Allow replacing an archived version that was never published (retry after a failed release). */
    "replace-unpublished": { type: "boolean", default: false },
  },
});
const cmd = positionals[0];
const dry = isDryRun() || values["dry-run"];
const version = Number(values.version);
const prefix = `v/${pad(version)}/`;
const IMMUTABLE = "public, max-age=31536000, immutable";
const REVALIDATE = "public, max-age=0, must-revalidate";

const requireVersion = () => {
  if (!Number.isInteger(version) || version < 1) throw new Error("--version is required (positive integer)");
};

async function upload(): Promise<void> {
  requireVersion();
  const commit = (() => {
    try {
      return execFileSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim();
    } catch {
      return null;
    }
  })();
  const rawManifest = fileManifest(values.dir!, version, commit);
  const manifest: FileManifest = { ...rawManifest, files: rawManifest.files.filter((f) => !isSiteGlobal(f.path)) };
  console.log(`archive ${prefix}: ${manifest.files.length} files, ${(manifest.files.reduce((a, f) => a + f.bytes, 0) / 1024).toFixed(0)} KB`);
  if (dry) {
    console.log("[dry-run] would upload:", manifest.files.map((f) => f.path).join(", "));
    return;
  }
  const r2 = new R2();
  if (await r2.head(`${prefix}.archive.json`)) {
    let publishedAtHead = true;
    try {
      publishedAtHead = JSON.parse(execFileSync("git", ["show", `HEAD:releases/${pad(version)}.json`], { cwd: ROOT, encoding: "utf8" })).status === "published";
    } catch {
      /* not in git: treat as published to be safe */
    }
    if (!values["replace-unpublished"] || publishedAtHead) {
      throw new Error(`${prefix} already archived. Published versions are immutable; publish a new version instead.`);
    }
    console.warn(`replacing unpublished archive ${prefix} (previous release attempt failed)`);
  }
  for (const f of manifest.files) {
    const body = readFileSync(join(values.dir!, f.path));
    const cache = f.path.endsWith(".html") || f.path.endsWith(".json") ? REVALIDATE : IMMUTABLE;
    await r2.put(prefix + f.path, body, contentType(f.path), cache);
  }
  // The manifest goes last: its presence marks the version as complete.
  await r2.put(`${prefix}.archive.json`, new TextEncoder().encode(JSON.stringify(manifest, null, 2)), "application/json", REVALIDATE);
  console.log(`archived ${prefix}`);
}

async function verify(): Promise<void> {
  requireVersion();
  const r2 = new R2();
  const raw = await r2.get(`${prefix}.archive.json`);
  if (!raw) throw new Error(`${prefix} is not archived`);
  const m = JSON.parse(new TextDecoder().decode(raw)) as FileManifest;
  let bad = 0;
  for (const f of m.files) {
    const b = await r2.get(prefix + f.path);
    if (!b || sha256(b) !== f.sha256) {
      bad++;
      console.error(`MISMATCH ${prefix}${f.path}`);
    }
  }
  if (bad) throw new Error(`${bad} archived files failed verification`);
  console.log(`verified ${prefix}: ${m.files.length} files OK`);
}

async function download(): Promise<void> {
  requireVersion();
  const r2 = new R2();
  const out = resolve(values.out ?? join(ROOT, "archive", "v", pad(version)));
  const raw = await r2.get(`${prefix}.archive.json`);
  if (!raw) throw new Error(`${prefix} is not archived`);
  const m = JSON.parse(new TextDecoder().decode(raw)) as FileManifest;
  for (const f of m.files) {
    const dest = resolve(out, f.path);
    if (!dest.startsWith(out + sep)) throw new Error(`unsafe archive path: ${f.path}`);
    const b = await r2.get(prefix + f.path);
    if (!b || sha256(b) !== f.sha256) throw new Error(`corrupt archive file ${f.path}`);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, b);
  }
  console.log(`downloaded ${prefix} → ${out}`);
}

async function list(): Promise<void> {
  const keys = await new R2().list("v/");
  const versions = [...new Set(keys.filter((k) => k.endsWith("/.archive.json")).map((k) => k.split("/")[1]))].sort();
  console.log(versions.join("\n") || "(empty)");
}

const cmds: Record<string, () => Promise<void>> = { upload, verify, download, list };
if (!cmd || !cmds[cmd]) {
  console.error("usage: archive.ts <upload|verify|download|list> --version N");
  process.exit(2);
}
await cmds[cmd]!();
