/**
 * Minimal X API v2 client.
 *  - Reading replies: app-only bearer token (X_BEARER_TOKEN).
 *  - Posting: OAuth 1.0a user context (X_API_KEY, X_API_SECRET, X_ACCESS_TOKEN, X_ACCESS_SECRET)
 *    for the game's own account.
 */
import { createHmac, randomBytes } from "node:crypto";
import { requireEnv } from "./env.ts";

const API = "https://api.x.com/2";

export interface XReply {
  id: string;
  text: string;
  authorId: string;
  username: string;
  createdAt: string;
  likes: number;
  replies: number;
  lang?: string;
  authorCreatedAt?: string;
  authorFollowers?: number;
  inReplyToId?: string;
}

interface SearchResponse {
  data?: Array<{
    id: string;
    text: string;
    author_id: string;
    created_at: string;
    lang?: string;
    public_metrics?: { like_count: number; reply_count: number };
    referenced_tweets?: Array<{ type: string; id: string }>;
  }>;
  includes?: { users?: Array<{ id: string; username: string; created_at?: string; public_metrics?: { followers_count: number } }> };
  meta?: { next_token?: string; result_count: number };
}

/** All replies in a conversation (recent search: last 7 days). Handles pagination and rate limits. */
export async function fetchReplies(conversationId: string, max = 3000): Promise<XReply[]> {
  const { X_BEARER_TOKEN } = requireEnv("X_BEARER_TOKEN");
  const out: XReply[] = [];
  let next: string | undefined;
  do {
    const q = new URLSearchParams({
      query: `conversation_id:${conversationId} is:reply -is:retweet`,
      max_results: "100",
      "tweet.fields": "author_id,created_at,lang,public_metrics,referenced_tweets",
      expansions: "author_id",
      "user.fields": "username,created_at,public_metrics",
    });
    if (next) q.set("next_token", next);
    const res = await fetchWithRetry(`${API}/tweets/search/recent?${q}`, { headers: { authorization: `Bearer ${X_BEARER_TOKEN}` } });
    const body = (await res.json()) as SearchResponse;
    const users = new Map((body.includes?.users ?? []).map((u) => [u.id, u]));
    for (const t of body.data ?? []) {
      const u = users.get(t.author_id);
      out.push({
        id: t.id,
        text: t.text,
        authorId: t.author_id,
        username: u?.username ?? "unknown",
        createdAt: t.created_at,
        likes: t.public_metrics?.like_count ?? 0,
        replies: t.public_metrics?.reply_count ?? 0,
        lang: t.lang,
        authorCreatedAt: u?.created_at,
        authorFollowers: u?.public_metrics?.followers_count,
        inReplyToId: t.referenced_tweets?.find((r) => r.type === "replied_to")?.id,
      });
    }
    next = body.meta?.next_token;
  } while (next && out.length < max);
  return out;
}

/** Post a tweet (optionally as a reply). Returns the new tweet id. */
export async function postTweet(text: string, replyTo?: string): Promise<string> {
  const body: Record<string, unknown> = { text };
  if (replyTo) body.reply = { in_reply_to_tweet_id: replyTo };
  const url = `${API}/tweets`;
  const res = await fetchWithRetry(url, {
    method: "POST",
    headers: { authorization: oauth1Header("POST", url), "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = (await res.json()) as { data?: { id: string } };
  if (!json.data?.id) throw new Error(`X post failed: ${JSON.stringify(json).slice(0, 300)}`);
  return json.data.id;
}

async function fetchWithRetry(url: string, init: RequestInit, attempts = 4): Promise<Response> {
  for (let i = 0; ; i++) {
    const res = await fetch(url, init);
    if (res.ok) return res;
    if ((res.status === 429 || res.status >= 500) && i < attempts - 1) {
      const reset = Number(res.headers.get("x-rate-limit-reset"));
      const wait = res.status === 429 && reset ? Math.min(15 * 60_000, Math.max(1000, reset * 1000 - Date.now())) : 2000 * 2 ** i;
      console.warn(`X API ${res.status}; retrying in ${Math.round(wait / 1000)}s`);
      await new Promise((r) => setTimeout(r, wait));
      continue;
    }
    throw new Error(`X API ${res.status}: ${(await res.text()).slice(0, 300)}`);
  }
}

/** RFC 5849 percent-encoding. */
const pct = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

export function oauth1Header(method: string, url: string, extra: Record<string, string> = {}, nonce?: string, timestamp?: string): string {
  const e = requireEnv("X_API_KEY", "X_API_SECRET", "X_ACCESS_TOKEN", "X_ACCESS_SECRET");
  const oauth: Record<string, string> = {
    oauth_consumer_key: e.X_API_KEY!,
    oauth_nonce: nonce ?? randomBytes(16).toString("hex"),
    oauth_signature_method: "HMAC-SHA1",
    oauth_timestamp: timestamp ?? String(Math.floor(Date.now() / 1000)),
    oauth_token: e.X_ACCESS_TOKEN!,
    oauth_version: "1.0",
  };
  const u = new URL(url);
  const params: Array<[string, string]> = [...Object.entries(oauth), ...Object.entries(extra), ...u.searchParams.entries()];
  const paramStr = params
    .map(([k, v]) => [pct(k), pct(v)] as const)
    .sort((a, b) => (a[0] === b[0] ? (a[1] < b[1] ? -1 : 1) : a[0] < b[0] ? -1 : 1))
    .map(([k, v]) => `${k}=${v}`)
    .join("&");
  const base = `${method.toUpperCase()}&${pct(u.origin + u.pathname)}&${pct(paramStr)}`;
  const key = `${pct(e.X_API_SECRET!)}&${pct(e.X_ACCESS_SECRET!)}`;
  oauth.oauth_signature = createHmac("sha1", key).update(base).digest("base64");
  return "OAuth " + Object.entries(oauth).map(([k, v]) => `${pct(k)}="${pct(v)}"`).join(", ");
}
