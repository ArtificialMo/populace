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
  siteUrl: string;
  votingHours: number;
}

/**
 * Thread layout:
 *  1. Headline + summary + play link + call to action
 *  2+. What changed / fixes
 *  n. Credits (split across tweets if needed)
 */
export function composeThread(r: Release, o: ComposeOptions): string[] {
  const site = o.siteUrl.replace(/\/$/, "");
  const head = [
    `Post ${num(r.version)}: ${r.title}`,
    "",
    r.summary,
    "",
    `Play: ${site}/`,
    "",
    `Reply with features and bugs. Likes are votes. Next version in ~${Math.round(o.votingHours)}h.`,
  ].join("\n");
  const tweets: string[] = [fit(head)];

  const lines = [...r.changes.map((c) => `• ${c}`), ...r.fixes.map((f) => `• Fixed: ${f}`)];
  pack(tweets, "What changed:", lines);

  const handles = [...new Set(r.credits.map((c) => c.handle))].map((h) => `@${h}`);
  if (handles.length) pack(tweets, "Built from your ideas. Thank you", handles, " ");
  tweets.push(fit(`Every version stays playable. Travel back in time: ${site}/history/`));
  return tweets;
}

function fit(t: string): string {
  if (tweetLength(t) <= TWEET_LIMIT) return t;
  let s = t;
  while (tweetLength(s + "…") > TWEET_LIMIT) s = s.slice(0, -1);
  return s + "…";
}

function pack(tweets: string[], title: string, items: string[], sep = "\n"): void {
  if (!items.length) return;
  let cur = title + (sep === "\n" ? "\n" : " ");
  let first = true;
  for (const item of items) {
    const candidate = cur + (first ? "" : sep) + item;
    if (tweetLength(candidate) > TWEET_LIMIT) {
      tweets.push(fit(cur));
      cur = item;
    } else cur = candidate;
    first = false;
  }
  tweets.push(fit(cur));
}
