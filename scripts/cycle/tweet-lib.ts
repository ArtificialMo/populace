/**
 * Compose a release announcement as a single punchy X post. Pure and unit tested.
 * Length uses X's weighting: URLs count 23, most Latin/Cyrillic etc. count 1,
 * CJK/emoji count 2; limit 280.
 */
import { brand } from "../../src/config/brand.ts";
import type { Release } from "../lib/releases.ts";

export const TWEET_LIMIT = 280;
const URL_RE = /https?:\/\/\S+/g;

/** Approximation of twitter-text weighted length. */
export function tweetLength(text: string): number {
  let len = 0;
  const withoutUrls = text.replace(URL_RE, () => {
    len += 23;
    return "";
  });
  for (const ch of withoutUrls) {
    const cp = ch.codePointAt(0)!;
    const light = (cp >= 0 && cp <= 4351) || (cp >= 8192 && cp <= 8205) || (cp >= 8208 && cp <= 8223) || (cp >= 8242 && cp <= 8247);
    len += light ? 1 : 2;
  }
  return len;
}

const num = (n: number) => `#${String(n).padStart(3, "0")}`;

export interface ComposeOptions {
  votingHours: number;
}

/**
 * Single-tweet release format (with gameplay video attached by the release runner):
 *   Update #NNN: <title>
 *   <summary> (shoutout @user)
 *   Comment a feature. Most liked gets built next (~Nh).
 *
 *   play https://populace.fun/
 *   help build https://populace.fun/compute/
 *
 *   this tweet was automated by AI.
 */
export function composeThread(r: Release, o: ComposeOptions): string[] {
  const siteUrl = `${brand.siteUrl.replace(/\/$/, "")}/`;
  const footer = [
    `Comment a feature. Most liked gets built next (~${Math.round(o.votingHours)}h).`,
    "",
    `play ${siteUrl}`,
    `help build ${brand.computeUrl}`,
    "",
    "this tweet was automated by AI.",
  ].join("\n");

  const handles = [...new Set(r.credits.map((c) => c.handle))].slice(0, 3).map((h) => `@${h}`);
  const creditSuffix = handles.length ? ` (${handles.join(" ")})` : "";
  const header = `Update ${num(r.version)}: ${r.title}${creditSuffix}`;
  const full = `${header}\n${r.summary}\n\n${footer}`;
  if (tweetLength(full) <= TWEET_LIMIT) return [full];

  // Trim summary first so header + links + AI tagline always fit cleanly in 1 tweet.
  const shellLen = tweetLength(`${header}\n\n\n${footer}`);
  const budget = TWEET_LIMIT - shellLen;
  if (budget > 12) {
    return [`${header}\n${trimTo(r.summary, budget)}\n\n${footer}`];
  }
  // If header itself is huge, fall back to trimming header + footer.
  const minShell = tweetLength(`\n\n${footer}`);
  return [`${trimTo(header, Math.max(10, TWEET_LIMIT - minShell))}\n\n${footer}`];
}

function trimTo(text: string, maxWeighted: number): string {
  if (tweetLength(text) <= maxWeighted) return text;
  const chars = [...text];
  while (chars.length > 0 && tweetLength(chars.join("") + "…") > maxWeighted) chars.pop();
  return chars.join("") + "…";
}
