/**
 * Publish the current draft release end to end.
 *
 *   node scripts/release/release.ts [--dry-run] [--skip-tweet] [--browser-verify] [--video release.mp4]
 *
 * Order (each step must succeed before the next):
 *   1. preflight   draft is next in sequence and valid; working tree clean
 *   2. stamp       status=published, publishedAt, commit
 *   3. build       vite build (version baked in) + OG image
 *   4. archive     upload dist → R2 v/NNN/ (immutable; refuses to overwrite)
 *   5. assemble    site/ (latest + /v/NNN/ + versions.json + history)
 *   6. preview     deploy to the preview branch, verify it
 *   7. production  deploy to production, verify it — on failure: automatic rollback
 *   8. announce    post the thread on X; store tweet id/url in releases/NNN.json
 *   9. finalize    re-assemble (versions.json now links the post) and redeploy
 * The caller (CI) commits releases/NNN.json afterwards.
 */
import { execFileSync, execSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { brand } from "../../src/config/brand.ts";
import { loadConfig } from "../lib/config.ts";
import { isDryRun } from "../lib/env.ts";
import { deploy, listProductionDeployments, rollbackTo } from "../lib/pages.ts";
import { latestPublished, listReleases, pad, ROOT, validateRelease, writeRelease, type Release } from "../lib/releases.ts";
import { postTweet } from "../lib/x.ts";
import { composeThread } from "../cycle/tweet-lib.ts";

const { values } = parseArgs({
  options: {
    "dry-run": { type: "boolean", default: false },
    "skip-tweet": { type: "boolean", default: false },
    "browser-verify": { type: "boolean", default: false },
    "allow-dirty": { type: "boolean", default: false },
    video: { type: "string" },
    /** Use an existing dist/ built by an unprivileged CI job (never build untrusted code with secrets). */
    prebuilt: { type: "boolean", default: false },
  },
});
const cfg = loadConfig();
const dry = isDryRun() || values["dry-run"] || cfg.dryRun;
const node = (script: string, ...args: string[]) =>
  execFileSync(process.execPath, [join(ROOT, script), ...args], { cwd: ROOT, stdio: "inherit", env: process.env });
const sh = (cmd: string) => execSync(cmd, { cwd: ROOT, stdio: "inherit", env: process.env });
const step = (n: number, name: string) => console.log(`\n━━ ${n}. ${name}${dry ? "  [dry-run]" : ""}`);

// 1. preflight
step(1, "preflight");
const releases = listReleases();
const draft = releases.at(-1)!;
const prev = latestPublished();
if (draft.status !== "draft") throw new Error(`#${pad(draft.version)} is ${draft.status}; nothing to release`);
if (draft.version !== (prev?.version ?? 0) + 1) throw new Error(`draft #${pad(draft.version)} does not follow published #${pad(prev?.version ?? 0)}`);
const errs = validateRelease(draft);
if (errs.length) throw new Error(`invalid release: ${errs.join("; ")}`);
const dirty = execSync("git status --porcelain", { cwd: ROOT, encoding: "utf8" }).trim();
if (dirty && !values["allow-dirty"] && !dry) throw new Error(`working tree not clean:\n${dirty}`);
const commit = execSync("git rev-parse HEAD", { cwd: ROOT, encoding: "utf8" }).trim();
const N = pad(draft.version);
if (!dry && !values["skip-tweet"] && !values.video) throw new Error("a gameplay video is required for a live release (--video <mp4-path>)");
if (!dry && !values["skip-tweet"] && !existsSync(values.video!)) throw new Error(`gameplay video not found: ${values.video}`);
console.log(`releasing #${N} "${draft.title}" from ${commit.slice(0, 7)}`);

// 2. stamp
step(2, "stamp metadata");
const original: Release = structuredClone(draft);
const release: Release = { ...draft, status: "published", publishedAt: new Date().toISOString(), commit };
writeRelease(release);

let productionDeployed = false;
const restore = () => {
  writeRelease(original);
  console.error(`restored releases/${N}.json to draft`);
};

try {
  // 3. build
  step(3, values.prebuilt ? "use prebuilt dist/" : "build");
  if (values.prebuilt) {
    const html = existsSync(join(ROOT, "dist/index.html")) ? readFileSync(join(ROOT, "dist/index.html"), "utf8") : "";
    if (!html.includes(`Post #${N}`)) throw new Error(`dist/ is not a build of #${N}`);
  } else sh("npx vite build");
  if (!values.prebuilt && existsSync(join(ROOT, "scripts/release/og-image.ts"))) {
    try {
      node("scripts/release/og-image.ts");
    } catch {
      console.warn("OG image generation failed; continuing without a new social card");
    }
  }

  // 4. archive
  step(4, `archive v/${N}/ to R2`);
  node("scripts/release/archive.ts", "upload", "--version", String(draft.version), "--replace-unpublished", ...(dry ? ["--dry-run"] : []));

  // 5. assemble
  step(5, "assemble site");
  node("scripts/site/assemble.ts");

  if (dry) {
    step(6, "preview deploy (skipped)");
    step(7, "production deploy (skipped)");
  } else {
    // 6. preview
    step(6, "preview deploy + verify");
    const previewUrl = deploy(cfg.site.pagesProject, cfg.site.previewBranch, commit, `Release candidate #${N}`);
    node("scripts/release/verify.ts", "--url", previewUrl, "--version", String(draft.version), ...(values["browser-verify"] ? ["--browser"] : []));

    // 7. production
    step(7, "production deploy + verify");
    deploy(cfg.site.pagesProject, cfg.site.productionBranch, commit, `Release #${N}: ${draft.title}`);
    productionDeployed = true;
    await new Promise((r) => setTimeout(r, 10_000)); // let the edge pick up the new deployment
    node("scripts/release/verify.ts", "--url", brand.siteUrl, "--version", String(draft.version));
  }

  // 8. announce
  step(8, "announce on X");
  const thread = composeThread(release, { votingHours: cfg.votingPeriodHours });
  thread.forEach((t, i) => console.log(`--- tweet ${i + 1}/${thread.length}\n${t}`));
  if (!dry && !values["skip-tweet"]) {
    let replyTo: string | undefined;
    for (const [i, t] of thread.entries()) {
      const id = await postTweet(t, replyTo, i === 0 ? values.video : undefined);
      if (!replyTo) {
        release.tweet = { id, url: `https://x.com/${brand.xHandle}/status/${id}` };
        writeRelease(release); // persist immediately: the cycle collects replies to this post
      }
      replyTo = id;
    }
    console.log(`announced: ${release.tweet.url}`);
  }

  // 9. finalize
  step(9, "finalize (versions.json with post link)");
  node("scripts/site/assemble.ts");
  if (!dry) deploy(cfg.site.pagesProject, cfg.site.productionBranch, commit, `Release #${N} metadata`);
  writeFileSync(join(ROOT, ".release-summary.md"), `Released #${N}: ${release.title}\n\n${release.tweet.url ?? "(not announced)"}\n`);
  if (dry) {
    restore();
    console.log("\ndry-run complete: nothing was uploaded, deployed or posted.");
  } else console.log(`\nreleased #${N} ✔`);
} catch (err) {
  console.error(`\nrelease failed: ${(err as Error).message}`);
  if (productionDeployed) {
    console.error("rolling production back to the previous deployment…");
    try {
      const ds = (await listProductionDeployments(cfg.site.pagesProject)).sort((a, b) => b.created_on.localeCompare(a.created_on));
      if (ds[1]) await rollbackTo(cfg.site.pagesProject, ds[1].id);
      console.error("rollback complete");
    } catch (e) {
      console.error(`ROLLBACK FAILED — run scripts/release/rollback.ts manually: ${(e as Error).message}`);
    }
  }
  if (!release.tweet.id) restore();
  process.exit(1);
}
