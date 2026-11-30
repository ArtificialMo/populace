/**
 * Release policy guard: the hard security boundary of the autonomous cycle.
 * Runs in CI on every autonomous branch BEFORE anything with credentials.
 *
 *   node scripts/guard/policy.ts --base origin/main [--triage .cycle/NNN/triage.json]
 *
 * Fails (exit 1) when an autonomous change:
 *  - touches a protected path or anything outside the allowed paths
 *  - exceeds size limits
 *  - rewrites the metadata of an already-published release (history is immutable)
 *  - credits/announces people who did not take part in the vote
 *  - smuggles URLs or mentions into release text, or adds external endpoints / dynamic code to src/
 */
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { loadConfig } from "../lib/config.ts";
import { pad, ROOT, validateRelease, type Release } from "../lib/releases.ts";

const { values } = parseArgs({
  options: {
    base: { type: "string", default: "origin/main" },
    triage: { type: "string" },
    /** Repository to inspect. Run the guard from a TRUSTED checkout of main and point --repo at the candidate. */
    repo: { type: "string", default: ROOT },
  },
});
const REPO = values.repo!;
// Limits come from the trusted checkout running this script, never from the candidate.
const cfg = loadConfig();
const git = (...args: string[]) =>
  execFileSync("git", ["-c", "core.quotepath=false", ...args], { cwd: REPO, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
const errors: string[] = [];
const fail = (m: string) => errors.push(m);

const matchPath = (f: string, rule: string) => (rule.endsWith("/") ? f.startsWith(rule) : f === rule);

// Parse raw diff with NUL delimiters to inspect file modes (reject symlinks/submodules) and exact paths.
const rawTokens = git("diff", "--raw", "--no-renames", "-z", `${values.base}...HEAD`).split("\0").filter(Boolean);
const changed: string[] = [];
for (let i = 0; i < rawTokens.length; i += 2) {
  const meta = rawTokens[i]!;
  const file = rawTokens[i + 1];
  if (!file) continue;
  changed.push(file);
  const parts = meta.replace(/^:/, "").split(" ");
  const newMode = parts[1] ?? "";
  if (newMode === "120000") fail(`symlink not allowed: ${file}`);
  else if (newMode === "160000") fail(`gitlink/submodule not allowed: ${file}`);
}

const numstat = git("diff", "--numstat", "--no-renames", `${values.base}...HEAD`).split("\n").filter(Boolean);
const ALLOWED_BINARY_EXT = /\.(png|jpg|jpeg|webp|avif|svg|glb|gltf|ktx2|ogg|mp3|wav|woff2)$/i;
let diffLines = 0;
for (const l of numstat) {
  const [ins, del, file = ""] = l.split("\t");
  if (ins === "-" && del === "-") {
    if (!ALLOWED_BINARY_EXT.test(file)) fail(`disallowed binary file modified/added: ${file}`);
  } else {
    diffLines += (Number(ins) || 0) + (Number(del) || 0);
  }
}

// 1. Paths
for (const f of changed) {
  if (cfg.safety.protectedPaths.some((p) => matchPath(f, p))) fail(`protected path modified: ${f}`);
  else if (!cfg.safety.allowedPaths.some((p) => matchPath(f, p))) fail(`path outside the allowed set: ${f}`);
}
if (changed.length > cfg.safety.maxChangedFiles) fail(`too many changed files: ${changed.length} > ${cfg.safety.maxChangedFiles}`);
if (diffLines > cfg.safety.maxDiffLines) fail(`diff too large: ${diffLines} lines > ${cfg.safety.maxDiffLines}`);

// 2. Published history is immutable, and at most one new draft release may be changed
const changedReleases = changed.filter((f) => /^releases\/\d{3,}\.json$/.test(f));
for (const f of changedReleases) {
  let before: Release | null = null;
  try {
    before = JSON.parse(git("show", `${values.base}:${f}`)) as Release;
  } catch {
    /* new file */
  }
  if (before && before.status === "published") fail(`published release metadata may not be changed by the cycle: ${f}`);
}
if (changedReleases.length > 1) fail(`at most one release file may be modified per cycle, got: ${changedReleases.join(", ")}`);

// 3. The new release
const releaseFiles = readdirSync(join(REPO, "releases"))
  .filter((f) => /^\d{3,}\.json$/.test(f))
  .map((f) => ({ file: `releases/${f}`, data: JSON.parse(readFileSync(join(REPO, "releases", f), "utf8")) as Release }))
  .sort((a, b) => a.data.version - b.data.version);
const draftEntry = releaseFiles.at(-1)!;
const draft = draftEntry.data;
const latestPub = releaseFiles.filter((r) => r.data.status === "published").at(-1)?.data;
if (draftEntry.file !== `releases/${pad(draft.version)}.json`) {
  fail(`release filename mismatch: ${draftEntry.file} has version ${draft.version}`);
}
if (latestPub && draft.version !== latestPub.version + 1) {
  fail(`new release #${pad(draft.version)} must immediately follow published #${pad(latestPub.version)}`);
}
const errs = validateRelease(draft);
errs.forEach((e) => fail(`releases/${pad(draft.version)}.json: ${e}`));
const textFields = [
  draft.title,
  draft.summary,
  ...draft.changes,
  ...draft.fixes,
  ...draft.winners.map((w) => w.summary),
  ...draft.credits.map((c) => c.reason),
];
for (const t of textFields) {
  if (/https?:\/\/|www\.|\[link\]/i.test(t)) fail(`release text may not contain links: "${t.slice(0, 60)}"`);
  if (/@\w/.test(t)) fail(`release text may not contain @mentions (use credits): "${t.slice(0, 60)}"`);
  if (t.length > 160) fail(`release text line too long (>160): "${t.slice(0, 60)}…"`);
}
if (draft.status !== "draft") fail(`new release must be status "draft" (release job publishes it), got "${draft.status}"`);

// 4. Credits must come from the vote
const triagePath = values.triage ?? join(REPO, ".cycle", pad(draft.version), "triage.json");
if (existsSync(triagePath)) {
  const triage = JSON.parse(readFileSync(triagePath, "utf8")) as {
    proposals?: Array<{ primary: { id: string; author: string }; supporters: Array<{ id: string; author: string }> }>;
  };
  const participants = new Map<string, Set<string>>();
  for (const p of triage.proposals ?? [])
    for (const x of [p.primary, ...(p.supporters ?? [])]) {
      const k = x.author.toLowerCase();
      if (!participants.has(k)) participants.set(k, new Set());
      participants.get(k)!.add(x.id);
    }
  for (const c of draft.credits) if (!participants.has(c.handle.toLowerCase())) fail(`credited @${c.handle} did not take part in this vote`);
  for (const w of draft.winners) {
    const ids = participants.get(w.author.toLowerCase());
    if (!ids || !ids.has(w.postId)) fail(`winner ${w.postId} by @${w.author} is not an eligible proposal from the vote`);
  }
} else if (draft.credits.length || draft.winners.length) {
  fail(`credits/winners present but no triage file at ${triagePath}`);
}

// 5. Source code red flags in added lines (including tests/)
const added = git("diff", "-U0", `${values.base}...HEAD`, "--", "src", "public", "index.html", "tests")
  .split("\n")
  .filter((l) => l.startsWith("+") && !l.startsWith("+++"));
const ALLOWED_URL = /^https:\/\/(x\.com|twitter\.com|populace\.fun)(\/|$)/i;
for (const l of added) {
  for (const m of l.matchAll(/(?:https?|wss?):\/\/[^\s"'`<>)}\]]+/gi)) {
    if (!ALLOWED_URL.test(m[0])) fail(`new external URL in source: ${m[0].slice(0, 120)}`);
  }
  if (
    /\beval\s*\(|new\s+Function\s*\(|\[["'`]eval["'`]\]|document\.cookie|sendBeacon|importScripts\s*\(|WebSocket\s*\(|EventSource\s*\(|RTCPeerConnection|XMLHttpRequest\b|createElement\s*\(\s*["'`]script["'`]/i.test(
      l,
    )
  ) {
    fail(`forbidden API in source: ${l.slice(0, 120)}`);
  }
}

console.log(`policy: ${changed.length} files, ${diffLines} diff lines, release #${pad(draft.version)}`);
if (errors.length) {
  console.error("POLICY VIOLATIONS:\n" + errors.map((e) => ` - ${e}`).join("\n"));
  process.exit(1);
}
console.log("policy: OK");
