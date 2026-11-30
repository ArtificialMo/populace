/**
 * Post the Post #001 launch thread (Launch tweet + First reply) with the 15s announcement clip,
 * update releases/001.json with the live tweet ID and timestamp, and refresh versions.json on Pages.
 *
 *   node scripts/release/launch-tweet.ts --video release-media/announcement.mp4
 */
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { brand } from "../../src/config/brand.ts";
import { loadConfig } from "../lib/config.ts";
import { deploy } from "../lib/pages.ts";
import { listReleases, ROOT, writeRelease } from "../lib/releases.ts";
import { postTweet } from "../lib/x.ts";

const LAUNCH_TWEET = `this may be a mistake, but i put the replies in charge of a game!!!

comment a feature. likes are votes. AI builds the winner.

what should this little robot do next???

play https://populace.fun/
help build https://populace.fun/compute/

this tweet was also written by AI.`;

const FIRST_REPLY = `the robot has an entire game studio now. no, he has no idea what he’s doing!!!

every version stays playable, so you can go back and see what the replies did to him.

want to help build? copy the setup prompt into Codex, Claude Code, or Antigravity. https://populace.fun/compute/`;

const { values } = parseArgs({ options: { video: { type: "string" } } });
if (!values.video || !existsSync(values.video)) {
  throw new Error("usage: node scripts/release/launch-tweet.ts --video <mp4-path>");
}

const r1 = listReleases().find((r) => r.version === 1);
if (!r1) throw new Error("releases/001.json not found");

const rootId = await postTweet(LAUNCH_TWEET, undefined, values.video);
const rootUrl = `https://x.com/${brand.xHandle}/status/${rootId}`;
console.log(`posted launch tweet: ${rootUrl}`);

r1.status = "published";
r1.publishedAt = new Date().toISOString();
r1.tweet = { id: rootId, url: rootUrl };
writeRelease(r1);

try {
  const replyId = await postTweet(FIRST_REPLY, rootId);
  console.log(`posted first reply: https://x.com/${brand.xHandle}/status/${replyId}`);
} catch (err) {
  console.error(`warning: first reply failed after launch tweet posted: ${(err as Error).message}`);
}

const commit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim();
execFileSync(process.execPath, [join(ROOT, "scripts/site/assemble.ts")], { cwd: ROOT, stdio: "inherit" });
const cfg = loadConfig();
deploy(cfg.site.pagesProject, cfg.site.productionBranch, commit, "Launch tweet #001 metadata");
console.log(`launch complete: ${rootUrl}`);
