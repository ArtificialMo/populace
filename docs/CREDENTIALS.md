# External accounts, credentials and activation checklist

Nothing below is stored in the repository. Secrets live in **GitHub Actions
environments** (`production`, `x-read`) or a local, git-ignored `.env`.
Every script reads them from environment variables only (`scripts/lib/env.ts`)
and redacts them in logs.

## 1. Accounts to create or claim (human)

| What | Why | Notes |
|---|---|---|
| Domain (e.g. `everybot.gg`, `playeverybot.com`, `everybot.game`) | Canonical URL | Availability could not be checked from the build sandbox. Run `docs/NAME_RESEARCH.md` §4 |
| X account `@playeverybot` (or alternative) | Release posts, collecting replies | Must own the developer app below |
| X developer account + project/app | API access | Pay-per-use credits (see §3) |
| Cloudflare account | Pages hosting + R2 archive | Free plan is sufficient to start |
| GitHub repository | Code, Actions | Add branch protection on `main` |
| Anthropic API key (or Codex/OpenAI equivalent) | Autonomous development job | Put a spend limit on the workspace |

## 2. Cloudflare setup

1. **R2 bucket**: create `everybot-archive` (name configurable via `R2_BUCKET` and `wrangler.toml`).
   Do not enable public access: versions are served through the Pages Function.
2. **R2 API token** (Object Read & Write, scoped to that bucket) → gives
   `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY`.
3. **Pages project**: `npx wrangler pages project create everybot --production-branch main`
   (name must match `wrangler.toml` and `cycle.config.json` → `site.pagesProject`).
4. **Bind R2 to Pages**: Pages project → Settings → Bindings → R2 bucket,
   variable name `ARCHIVE` → `everybot-archive` (production *and* preview).
5. **API token** for deploys/rollbacks: permissions *Account → Cloudflare Pages → Edit*
   → `CLOUDFLARE_API_TOKEN`. Also note `CLOUDFLARE_ACCOUNT_ID`.
6. **Custom domain** (optional): Pages project → Custom domains. Then update
   `src/config/brand.ts` → `siteUrl`.

Cloudflare Pages limits: 20,000 files per deployment and 25 MiB per file. The
design deploys only the latest version statically and serves history from R2,
so deploy size stays constant as versions accumulate.

## 3. X API

- Since February 2026, X's API is pay-per-use: you buy credits in the
  Developer Console. Third-party summaries report roughly $0.005 per post read
  and $0.015 per post created, with posts containing a URL reportedly costing
  much more (~$0.20). Verify on the official pricing page before relying on these.
- Estimated cost per release: reading ~1,000 replies plus 3–4 posts is likely
  a few dollars. Set a credit limit.
- **Read** (collect replies): app-only Bearer token → `X_BEARER_TOKEN`
  (GitHub environment `x-read`). Uses `GET /2/tweets/search/recent` with
  `conversation_id:`, which covers the last 7 days, so `votingPeriodHours` must be ≤ 168.
- **Write** (post releases): OAuth 1.0a user-context keys for the game account,
  with Read+Write app permissions → `X_API_KEY`, `X_API_SECRET`,
  `X_ACCESS_TOKEN`, `X_ACCESS_SECRET` (environment `production`).

## 4. GitHub setup

1. Push this repository; enable Actions.
2. Environments:
   - `x-read`: secret `X_BEARER_TOKEN`
   - `production`: secrets `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`,
     `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `X_API_KEY`, `X_API_SECRET`,
     `X_ACCESS_TOKEN`, `X_ACCESS_SECRET`; variable `R2_BUCKET`.
     Optional: **required reviewers** for a human approval gate on each release.
     Restrict to the `main` branch.
3. Repository secret: `ANTHROPIC_API_KEY` (used only by the `develop` job).
4. Branch protection on `main`: require the CI workflow; restrict who can push
   (allow the GitHub Actions bot for release commits).
5. Settings → Actions → Workflow permissions: read-only by default (jobs elevate explicitly).

## 5. Activation sequence

```bash
# 1. Local sanity
npm ci && npm run check && npm run release:dry

# 2. Publish Post #001 (manual workflow): Actions → "Release (manual)"
#    first with dry_run=true, then dry_run=false, skip_tweet=true to verify the site,
#    then post the launch thread yourself (README) or rerun with skip_tweet=false.
#    If you post manually, put the post id/url into releases/001.json → "tweet".

# 3. Turn on autonomy: set "dryRun": false in cycle.config.json (human-only file).
#    The hourly "Release cycle" workflow then runs whenever a voting window closes.
```

## 6. Local `.env` (optional, never committed)

See `.env.example`. Load with `set -a; source .env; set +a` before running
scripts locally.
