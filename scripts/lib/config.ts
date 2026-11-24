import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./releases.ts";

export interface CycleConfig {
  votingPeriodHours: number;
  minHoursBetweenReleases: number;
  maxFeaturesPerRelease: number;
  maxFixesPerRelease: number;
  minLikesForFeature: number;
  dryRun: boolean;
  x: { account: string; maxRepliesToFetch: number; minAccountAgeDays: number };
  site: { pagesProject: string; productionBranch: string; previewBranch: string };
  safety: { blockedUsers: string[]; allowedPaths: string[]; protectedPaths: string[]; maxChangedFiles: number; maxDiffLines: number };
}

export function loadConfig(): CycleConfig {
  const c = JSON.parse(readFileSync(join(ROOT, "cycle.config.json"), "utf8")) as CycleConfig;
  // X recent search only reaches back 7 days; a longer window would silently lose votes.
  if (c.votingPeriodHours < 1 || c.votingPeriodHours > 24 * 7) throw new Error("votingPeriodHours must be between 1 and 168");
  if (c.maxFeaturesPerRelease < 1 || c.maxFeaturesPerRelease > 10) throw new Error("maxFeaturesPerRelease must be 1..10");
  return c;
}
