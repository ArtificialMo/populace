/**
 * Stage 1+2: collect replies to the latest release post and triage them.
 *
 *   node scripts/cycle/collect.ts [--dry-run] [--fixture fixtures/x/replies.sample.json]
 *
 * Writes .cycle/NNN/{replies.json, triage.json, PLAN_INPUT.md} where NNN is the NEXT version.
 * Dry-run (or no X credentials) reads the fixture instead of calling the X API.
 */
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { loadConfig } from "../lib/config.ts";
import { isDryRun } from "../lib/env.ts";
import { latestPublished, pad, ROOT } from "../lib/releases.ts";
import { fetchReplies, type XReply } from "../lib/x.ts";
import { planInput, rank, screen, select } from "./triage-lib.ts";
import { recentSearchWindow } from "./window.ts";

const { values } = parseArgs({
  options: { fixture: { type: "string" }, "dry-run": { type: "boolean", default: false }, live: { type: "boolean", default: false }, version: { type: "string" } },
});
const cfg = loadConfig();
const dry = isDryRun() || values["dry-run"] || (!values.live && cfg.dryRun);
if (values.live && (dry || values.fixture || !process.env.X_BEARER_TOKEN)) {
  throw new Error("Live collection requires an X read token and no dry-run or fixture override.");
}
const latest = latestPublished();
const next = Number(values.version ?? (latest?.version ?? 0) + 1);
if (!Number.isInteger(next) || next < 1) throw new Error(`Invalid --version: ${values.version}`);
const dir = join(ROOT, ".cycle", pad(next));
function finish(eligible: boolean, reason: string) {
  console.log(reason);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `eligible=${eligible}\n`);
}

let replies: XReply[];
const fixture = values.fixture ?? (dry || !process.env.X_BEARER_TOKEN ? join(ROOT, "fixtures/x/replies.sample.json") : undefined);
if (fixture) {
  console.log(`[${dry ? "dry-run" : "fixture"}] reading replies from ${fixture}`);
  replies = JSON.parse(readFileSync(fixture, "utf8")) as XReply[];
} else {
  if (!latest?.tweet.id) throw new Error("latest published release has no tweet id");
  // Prefer replies made during the voting window; if none arrived before it closed, accept replies up to now
  // so a quiet window never stalls the next release indefinitely.
  const now = Date.now();
  const { closes, status } = recentSearchWindow(latest.publishedAt!, cfg.votingPeriodHours, now);
  if (status !== "available") {
    finish(false, `Voting window is ${status} in X recent search; historical votes cannot be fully recovered. No coding job was queued.`);
    process.exit(0);
  }
  const pastClose = closes < now - 15_000;
  const endTime = pastClose ? new Date(closes).toISOString() : undefined;
  replies = await fetchReplies(latest.tweet.id, cfg.x.maxRepliesToFetch, endTime);
  replies = replies.filter((r) => Date.parse(r.createdAt) <= closes);
  const windowScreen = screen(replies, { selfAccount: cfg.x.account, blockedUsers: cfg.safety.blockedUsers });
  if (pastClose && !windowScreen.some((c) => c.weight > 0)) {
    replies = await fetchReplies(latest.tweet.id, cfg.x.maxRepliesToFetch);
  }
}
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, "replies.json"), JSON.stringify(replies, null, 2));

const comments = screen(replies, { selfAccount: cfg.x.account, blockedUsers: cfg.safety.blockedUsers });
const proposals = rank(comments);
const sel = select(proposals, cfg.maxFeaturesPerRelease, cfg.maxFixesPerRelease, cfg.minLikesForFeature);
const quarantined = comments.filter((c) => c.weight === 0);
const stats = { considered: comments.length, quarantined: quarantined.length, totalLikes: comments.reduce((a, c) => a + (c.weight > 0 ? c.likes : 0), 0) };
writeFileSync(
  join(dir, "triage.json"),
  JSON.stringify({ version: next, stats, selection: sel, proposals, quarantined: quarantined.map((c) => ({ id: c.id, author: c.author, flags: c.flags })) }, null, 2),
);
writeFileSync(join(dir, "PLAN_INPUT.md"), planInput(next, sel, stats));
const eligible = sel.features.length + sel.balance.length + sel.fixes.length > 0;
finish(eligible, eligible ? "Eligible community suggestions found." : "No eligible community suggestions. No coding job was queued.");
console.log(`triaged ${stats.considered} replies → ${sel.features.length} features, ${sel.balance.length} balance, ${sel.fixes.length} bugs; ${stats.quarantined} quarantined`);
for (const q of quarantined) console.log(`  quarantined ${q.id} @${q.author}: ${q.flags.join(", ")}`);
console.log(`→ ${join(dir, "PLAN_INPUT.md")}`);
