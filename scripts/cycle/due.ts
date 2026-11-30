/**
 * Is a new release due? Prints `due=true|false` (also to $GITHUB_OUTPUT) plus the reason.
 * Due when the latest published release's voting window has closed and the minimum
 * gap between releases has elapsed. No secrets required.
 */
import { appendFileSync } from "node:fs";
import { brand } from "../../src/config/brand.ts";
import { loadConfig } from "../lib/config.ts";
import { latestPublished, listReleases, pad } from "../lib/releases.ts";

const cfg = loadConfig();
const force = process.argv.includes("--force");
const latest = latestPublished();
const drafts = listReleases().filter((r) => r.status === "draft" && (!latest || r.version > latest.version));
let due = false;
let reason: string;
if (!latest) reason = "no published release yet: publish #001 manually first";
else if (!latest.tweet.id) reason = `#${pad(latest.version)} has no announcement post to collect replies from`;
else {
  const ageH = (Date.now() - Date.parse(latest.publishedAt!)) / 3_600_000;
  const need = Math.max(cfg.votingPeriodHours, cfg.minHoursBetweenReleases);
  due = force || ageH >= need;
  reason = due ? `voting for #${pad(latest.version)} closed (${ageH.toFixed(1)}h ≥ ${need}h)${force ? " [forced]" : ""}` : `voting open: ${(need - ageH).toFixed(1)}h remaining`;
  if (due && !force) {
    try {
      const res = await fetch(`${brand.siteUrl.replace(/\/$/, "")}/v1/coding/status`, { signal: AbortSignal.timeout(8_000) });
      if (res.ok) {
        const q = (await res.json()) as { waiting?: number; busy?: number };
        if ((q.waiting ?? 0) > 0 || (q.busy ?? 0) > 0) {
          due = false;
          reason = `coding assignment already active (${q.waiting ?? 0} waiting, ${q.busy ?? 0} in progress)`;
        }
      }
    } catch {
      /* proceed if status check is temporarily unreachable */
    }
  }
  if (due && drafts.length) reason += `; note: existing draft #${pad(drafts[0]!.version)} will be replaced`;
}
const next = (latest?.version ?? 0) + 1;
console.log(`due=${due}\nnext=${pad(next)}\nreason=${reason}`);
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `due=${due}\nnext=${next}\nnext_padded=${pad(next)}\n`);
