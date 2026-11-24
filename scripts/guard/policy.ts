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
const git = (...args: string[]) => execFileSync("git", args, { cwd: REPO, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
const errors: string[] = [];
const fail = (m: string) => errors.push(m);

const changed = git("diff", "--name-only", `${values.base}...HEAD`).split("\n").filter(Boolean);
const numstat = git("diff", "--numstat", `${values.base}...HEAD`).split("\n").filter(Boolean);
const diffLines = numstat.reduce((a, l) => a + (Number(l.split("\t")[0]) || 0) + (Number(l.split("\t")[1]) || 0), 0);

// 1. Paths
for (const f of changed) {
  if (cfg.safety.protectedPaths.some((p) => f === p || f.startsWith(p))) fail(`protected path modified: ${f}`);
  else if (!cfg.safety.allowedPaths.some((p) => f === p || f.startsWith(p))) fail(`path outside the allowed set: ${f}`);
}
if (changed.length > cfg.safety.maxChangedFiles) fail(`too many changed files: ${changed.length} > ${cfg.safety.maxChangedFiles}`);
if (diffLines > cfg.safety.maxDiffLines) fail(`diff too large: ${diffLines} lines > ${cfg.safety.maxDiffLines}`);

// 2. Published history is immutable
for (const f of changed.filter((f) => /^releases\/\d{3,}\.json$/.test(f))) {
  let before: Release | null = null;
  try {
    before = JSON.parse(git("show", `${values.base}:${f}`)) as Release;
  } catch {
    /* new file */
  }
  if (before && before.status === "published") fail(`published release metadata may not be changed by the cycle: ${f}`);
}

// 3. The new release
const releases = readdirSync(join(REPO, "releases"))
  .filter((f) => /^\d{3,}\.json$/.test(f))
  .map((f) => JSON.parse(readFileSync(join(REPO, "releases", f), "utf8")) as Release)
  .sort((a, b) => a.version - b.version);
const draft = releases.at(-1)!;
const errs = validateRelease(draft);
errs.forEach((e) => fail(`releases/${pad(draft.version)}.json: ${e}`));
const textFields = [draft.title, draft.summary, ...draft.changes, ...draft.fixes, ...draft.winners.map((w) => w.summary)];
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
    proposals: Array<{ primary: { id: string; author: string }; supporters: Array<{ id: string; author: string }> }>;
  };
  const participants = new Map<string, Set<string>>();
  for (const p of triage.proposals)
    for (const x of [p.primary, ...p.supporters]) {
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

// 5. Source code red flags in added lines
const added = git("diff", "-U0", `${values.base}...HEAD`, "--", "src", "public", "index.html")
  .split("\n")
  .filter((l) => l.startsWith("+") && !l.startsWith("+++"));
const ALLOWED_HOSTS = /https:\/\/(x\.com|twitter\.com)\//;
for (const l of added) {
  if (/https?:\/\//.test(l) && !ALLOWED_HOSTS.test(l)) fail(`new external URL in source: ${l.slice(0, 120)}`);
  if (/\beval\s*\(|new\s+Function\s*\(|document\.cookie|sendBeacon|importScripts\s*\(|WebSocket\s*\(|RTCPeerConnection/.test(l)) fail(`forbidden API in source: ${l.slice(0, 120)}`);
}

console.log(`policy: ${changed.length} files, ${diffLines} diff lines, release #${pad(draft.version)}`);
if (errors.length) {
  console.error("POLICY VIOLATIONS:\n" + errors.map((e) => ` - ${e}`).join("\n"));
  process.exit(1);
}
console.log("policy: OK");
