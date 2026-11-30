/**
 * Assemble the deployable site from the current build.
 *
 *   node scripts/site/assemble.ts [--dist dist] [--out site] [--archive archive]
 *
 * Output:
 *   site/                 latest version (copy of dist)
 *   site/v/NNN/           latest version at its permanent URL
 *   site/v/MMM/           older versions, ONLY if present in --archive (local/full-static mode);
 *                         in production older versions are served from R2 by functions/v/[[path]].ts
 *   site/versions.json    public history manifest (schema 1, append-only)
 *   site/history/         static, no-JS history page
 *   site/_headers, 404.html, robots.txt
 */
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { parseArgs } from "node:util";
import { brand } from "../../src/config/brand.ts";
import { buildManifest, listReleases, pad, readCurrentRelease, ROOT, type VersionsManifest } from "../lib/releases.ts";
import { walk } from "../lib/files.ts";

const { values } = parseArgs({
  options: {
    dist: { type: "string", default: join(ROOT, "dist") },
    out: { type: "string", default: join(ROOT, "site") },
    archive: { type: "string", default: join(ROOT, "archive") },
  },
});
const dist = resolve(values.dist!);
const out = resolve(values.out!);
if (!out.startsWith(ROOT + sep) || out === ROOT) throw new Error(`refusing to write outside the repo: ${out}`);
if (!existsSync(join(dist, "index.html"))) throw new Error(`no build found at ${dist} — run npm run build first`);

const current = readCurrentRelease();
const N = pad(current.version);
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

// Latest at "/" and at its permanent path (excluding site-global pages from per-version snapshots).
cpSync(dist, out, { recursive: true });
cpSync(dist, join(out, "v", N), {
  recursive: true,
  filter: (src) => {
    const rel = src.slice(dist.length).replace(/^[\\/]/, "").replace(/\\/g, "/");
    return rel !== "_redirects" && rel !== "_headers" && !rel.startsWith("compute") && !rel.startsWith("social");
  },
});

// Optional: older versions from a local archive mirror (tests, previews, R2-less hosting).
const archiveV = join(resolve(values.archive!), "v");
let mirrored = 0;
if (existsSync(archiveV)) {
  for (const dir of readdirSync(archiveV)) {
    if (!/^\d{3,}$/.test(dir) || dir === N || !statSync(join(archiveV, dir)).isDirectory()) continue;
    cpSync(join(archiveV, dir), join(out, "v", dir), { recursive: true });
    mirrored++;
  }
}

const manifest = buildManifest(listReleases().filter((r) => r.status === "published" || r.version === current.version));
writeFileSync(join(out, "versions.json"), JSON.stringify(manifest, null, 2));
// Each version directory keeps its own (frozen) versions.json from build time; the root one is authoritative.

writeFileSync(
  join(out, "_headers"),
  `/assets/*
  Cache-Control: public, max-age=31536000, immutable
/v/*/assets/*
  Cache-Control: public, max-age=31536000, immutable
/versions.json
  Cache-Control: public, max-age=60, must-revalidate
  Access-Control-Allow-Origin: *
/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()
  Cross-Origin-Opener-Policy: same-origin
  Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' data: blob:; worker-src 'self' blob:; frame-ancestors 'none'; base-uri 'self'; form-action 'none'
`,
);
writeFileSync(join(out, "robots.txt"), "User-agent: *\nAllow: /\n");
writeFileSync(join(out, "404.html"), page("Lost in time", `<h1>This moment doesn't exist (yet)</h1><p>That version or page isn't here.</p><p><a class="btn" href="/">Play the latest version</a> <a href="/history/">Browse every version</a></p>`));
mkdirSync(join(out, "history"), { recursive: true });
writeFileSync(join(out, "history", "index.html"), historyPage(manifest));

// Cloudflare Pages limits: 20,000 files per deployment, 25 MiB per file.
const files = walk(out);
if (files.length > 20000) throw new Error(`site has ${files.length} files (Pages limit 20,000) — rely on R2 for old versions`);
for (const f of files) if (statSync(join(out, f)).size > 25 * 1024 * 1024) throw new Error(`file exceeds 25 MiB: ${f}`);
console.log(`site assembled → ${out}: latest #${N}, ${mirrored} archived version(s) mirrored statically, ${files.length} files`);

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function page(title: string, body: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · ${esc(brand.name)}</title><link rel="icon" href="/favicon.svg" type="image/svg+xml">
<style>
body{margin:0;font:16px/1.55 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#17181c;background:linear-gradient(#c9d7ea,#efe3d6 40%,#e3d6c8);min-height:100vh}
main{max-width:760px;margin:0 auto;padding:48px 22px 80px}h1{font-size:clamp(28px,5vw,42px);letter-spacing:-.03em;margin:0 0 8px}
a{color:#17181c}.btn{display:inline-block;background:#17181c;color:#f4efe8;padding:9px 16px;border-radius:999px;text-decoration:none;font-weight:700;margin-right:10px}
.v{background:rgba(255,255,255,.6);border:1px solid rgba(255,255,255,.8);border-radius:18px;padding:16px 18px;margin:12px 0}
.v h2{margin:0;font-size:19px;letter-spacing:-.02em}.n{font-variant-numeric:tabular-nums;color:#ff5a24;font-weight:800;margin-right:8px}
.meta{color:rgba(23,24,28,.6);font-size:14px}ul{margin:8px 0;padding-left:20px}.foot{margin-top:40px;text-align:center;color:rgba(23,24,28,.6);font-size:13px}
</style></head><body><main>${body}<p class="foot">${esc(brand.motto)}</p></main></body></html>`;
}

function historyPage(m: VersionsManifest): string {
  const items = m.versions
    .map((v) => {
      const href = v.version === m.latest ? "/" : v.path;
      const winners = v.winners.map((w) => `<li>♥ ${w.likes} — ${esc(w.summary)} (@${esc(w.author)})</li>`).join("");
      const safeTweet = v.tweetUrl && /^https:\/\/(x|twitter)\.com\//i.test(v.tweetUrl) ? v.tweetUrl : null;
      return `<section class="v"><h2><span class="n">#${pad(v.version)}</span>${esc(v.title)}</h2>
<p class="meta">${v.publishedAt ? esc(new Date(v.publishedAt).toUTCString().slice(5, 16)) : "In development"}${safeTweet ? ` · <a href="${esc(safeTweet)}" rel="noopener noreferrer">original post</a>` : ""}</p>
<p>${esc(v.summary)}</p><ul>${v.changes.map((c) => `<li>${esc(c)}</li>`).join("")}${v.fixes.map((c) => `<li>Fixed: ${esc(c)}</li>`).join("")}</ul>
${winners ? `<p class="meta">Winning suggestions</p><ul>${winners}</ul>` : ""}
<p><a class="btn" href="${href}">Play #${pad(v.version)}</a></p></section>`;
    })
    .join("\n");
  return page(
    "Every version",
    `<h1>${esc(brand.name)}: every version, forever playable</h1><p>${esc(brand.tagline)} Each release is a permanent snapshot. Travel back to any of them.</p>${items}`,
  );
}
