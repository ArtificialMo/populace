/**
 * Compose release announcements as an X thread. Pure and unit tested.
 * Length uses X's weighting: URLs count 23, most Latin/Cyrillic etc. count 1,
 * CJK/emoji count 2; limit 280.
 */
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
 * Thread layout:
 *  1. Headline + summary (with gameplay video attached by the release runner)
 *  2. Bio links, compute contribution, community call to action
 *  3+. What changed / fixes
 *  n. Credits (split across tweets if needed)
 */
export function composeThread(r: Release, o: ComposeOptions): string[] {
  const head = [
    `Post ${num(r.version)}: ${r.title}`,
    "",
    r.summary,
    "",
    "Gameplay clip ↓",
  ].join("\n");
  const tweets: string[] = [fit(head), fit(
    `Try the latest build from the bio. Help it grow with spare compute: contributor link in bio. Comment ideas or bugs; the bot uses them to shape updates. Likes vote. New build in ~${Math.round(o.votingHours)}h.`,
  )];

  const lines = [...r.changes.map((c) => `• ${c}`), ...r.fixes.map((f) => `• Fixed: ${f}`)];
  pack(tweets, "What changed:", lines);

  const handles = [...new Set(r.credits.map((c) => c.handle))].map((h) => `@${h}`);
  if (handles.length) pack(tweets, "Built from your ideas. Thank you", handles, " ");
  tweets.push(fit("Every version stays playable. Find past versions from the game link in our bio."));
  return tweets;
}

function fit(t: string): string {
  if (tweetLength(t) <= TWEET_LIMIT) return t;
  const chars = [...t];
  while (chars.length > 0 && tweetLength(chars.join("") + "…") > TWEET_LIMIT) chars.pop();
  return chars.join("") + "…";
}

function pack(tweets: string[], title: string, items: string[], sep = "\n"): void {
  if (!items.length) return;
  let cur = title + (sep === "\n" ? "\n" : " ");
  let first = true;
  for (const item of items) {
    const candidate = cur + (first ? "" : sep) + item;
    if (!first && tweetLength(candidate) > TWEET_LIMIT) {
      tweets.push(fit(cur));
      cur = item;
    } else cur = candidate;
    first = false;
  }
  tweets.push(fit(cur));
}
