/**
 * Release registry helpers. `releases/NNN.json` is the single source of truth
 * for version metadata (changelog, winners, credits, tweet). Runs in Node only.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const RELEASES_DIR = join(ROOT, "releases");

export type ReleaseStatus = "draft" | "published" | "withdrawn";

export interface Contributor {
  /** X username without "@". */
  handle: string;
  /** Why they are credited, e.g. "suggested double jump". */
  reason: string;
  /** Source post id on X. */
  postId?: string;
}

export interface Winner {
  postId: string;
  author: string;
  /** Sanitised summary of the suggestion (never the raw text verbatim if it was unsafe). */
  summary: string;
  likes: number;
  kind: "feature" | "bug" | "balance";
}

export interface Release {
  version: number;
  title: string;
  summary: string;
  status: ReleaseStatus;
  publishedAt: string | null;
  tweet: { id: string | null; url: string | null };
  votingWindow: { from: string; to: string } | null;
  changes: string[];
  fixes: string[];
  winners: Winner[];
  credits: Contributor[];
  stats: { commentsConsidered: number; totalLikes: number };
  commit: string | null;
}

export const pad = (n: number): string => String(n).padStart(3, "0");
export const releasePath = (n: number): string => join(RELEASES_DIR, `${pad(n)}.json`);
export const versionPath = (n: number): string => `/v/${pad(n)}/`;

export function listReleases(): Release[] {
  return readdirSync(RELEASES_DIR)
    .filter((f) => /^\d{3,}\.json$/.test(f))
    .map((f) => JSON.parse(readFileSync(join(RELEASES_DIR, f), "utf8")) as Release)
    .sort((a, b) => a.version - b.version);
}

/** The release being built: GAME_VERSION env override, else the highest number. */
export function readCurrentRelease(): Release {
  const all = listReleases();
  const forced = process.env.GAME_VERSION ? Number(process.env.GAME_VERSION) : undefined;
  if (forced !== undefined && (!Number.isInteger(forced) || forced < 1)) {
    throw new Error(`Invalid GAME_VERSION: ${process.env.GAME_VERSION}`);
  }
  const found = forced !== undefined ? all.find((r) => r.version === forced) : all.at(-1);
  if (!found) throw new Error(`No release metadata found${forced !== undefined ? ` for ${forced}` : ""} in releases/`);
  return found;
}

export function latestPublished(): Release | undefined {
  return listReleases().filter((r) => r.status === "published").at(-1);
}

export function writeRelease(r: Release): void {
  writeFileSync(releasePath(r.version), JSON.stringify(r, null, 2) + "\n");
}

export function validateRelease(r: Release): string[] {
  const errors: string[] = [];
  if (!Number.isInteger(r.version) || r.version < 1) errors.push("version must be a positive integer");
  if (!r.title || r.title.length > 60) errors.push("title required (<= 60 chars)");
  if (!r.summary || r.summary.length > 140) errors.push("summary required (<= 140 chars)");
  if (!Array.isArray(r.changes) || r.changes.length === 0) errors.push("at least one change required");
  for (const c of r.credits ?? []) {
    if (!/^[A-Za-z0-9_]{1,15}$/.test(c.handle)) errors.push(`invalid credit handle: ${c.handle}`);
  }
  if (r.status === "published" && !r.publishedAt) errors.push("published releases need publishedAt");
  return errors;
}

/** Public, stable manifest consumed by every historical build's time-travel UI. Schema is append-only. */
export interface VersionsManifest {
  schema: 1;
  generatedAt: string;
  latest: number;
  versions: Array<
    Pick<Release, "version" | "title" | "summary" | "publishedAt" | "changes" | "fixes" | "winners" | "credits" | "stats"> & {
      path: string;
      tweetUrl: string | null;
    }
  >;
}

export function buildManifest(releases: Release[]): VersionsManifest {
  const live = releases.filter((r) => r.status !== "withdrawn");
  return {
    schema: 1,
    generatedAt: new Date().toISOString(),
    latest: live.at(-1)?.version ?? 0,
    versions: live
      .map((r) => ({
        version: r.version,
        title: r.title,
        summary: r.summary,
        publishedAt: r.publishedAt,
        changes: r.changes,
        fixes: r.fixes,
        winners: r.winners,
        credits: r.credits,
        stats: r.stats,
        path: versionPath(r.version),
        tweetUrl: r.tweet.url,
      }))
      .reverse(),
  };
}
