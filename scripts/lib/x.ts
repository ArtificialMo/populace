/**
 * Minimal X API v2 client.
 *  - Reading replies: app-only bearer token (X_BEARER_TOKEN).
 *  - Posting: OAuth 1.0a user context (X_API_KEY, X_API_SECRET, X_ACCESS_TOKEN, X_ACCESS_SECRET)
 *    for the game's own account.
 */
import { createHmac, randomBytes } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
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
export async function fetchReplies(conversationId: string, max = 3000, endTime?: string): Promise<XReply[]> {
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
    if (endTime) q.set("end_time", endTime);
    if (next) q.set("next_token", next);
    const res = await fetchWithRetry(`${API}/tweets/search/recent?${q}`, () => ({ headers: { authorization: `Bearer ${X_BEARER_TOKEN}` } }));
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

/** Post a tweet (optionally as a reply and/or with one video). Returns the new tweet id. */
export async function postTweet(text: string, replyTo?: string, videoPath?: string): Promise<string> {
  const body: Record<string, unknown> = { text };
  if (replyTo) body.reply = { in_reply_to_tweet_id: replyTo };
  if (videoPath) body.media = { media_ids: [await uploadVideo(videoPath)] };
  const url = `${API}/tweets`;
  const payload = JSON.stringify(body);
  const res = await fetchWithRetry(url, () => ({
    method: "POST",
    headers: { authorization: oauth1Header("POST", url), "content-type": "application/json" },
    body: payload,
  }));
  const json = (await res.json()) as { data?: { id: string } };
  if (!json.data?.id) throw new Error(`X post failed: ${JSON.stringify(json).slice(0, 300)}`);
  return json.data.id;
}

/** Delete a post owned by the authenticated account. Used to clean up temporary X smoke tests. */
export async function deleteTweet(id: string): Promise<void> {
  const url = `${API}/tweets/${encodeURIComponent(id)}`;
  const res = await fetchWithRetry(url, () => ({
    method: "DELETE",
    headers: { authorization: oauth1Header("DELETE", url) },
  }));
  const json = (await res.json()) as { data?: { deleted?: boolean } };
  if (json.data?.deleted !== true) throw new Error(`X did not confirm deletion of post ${id}`);
}

/** Upload a video with X's chunked media API and wait for processing. */
export async function uploadVideo(path: string): Promise<string> {
  const bytes = statSync(path).size;
  if (!bytes) throw new Error("Cannot upload an empty video");
  const initUrl = `${API}/media/upload/initialize`;
  const initBody = JSON.stringify({ media_type: "video/mp4", total_bytes: bytes, media_category: "tweet_video" });
  const init = await fetchWithRetry(initUrl, () => ({
    method: "POST",
    headers: { authorization: oauth1Header("POST", initUrl), "content-type": "application/json" },
    body: initBody,
  }));
  const initialized = (await init.json()) as { data?: { id?: string; media_id_string?: string } };
  const mediaId = initialized.data?.media_id_string ?? initialized.data?.id;
  if (!mediaId) throw new Error("X did not return a media id for the video upload");

  const chunkSize = 4 * 1024 * 1024;
  const video = readFileSync(path);
  let segmentIndex = 0;
  for (let offset = 0; offset < bytes; offset += chunkSize) {
    const chunk = video.subarray(offset, Math.min(offset + chunkSize, bytes));
    const seg = segmentIndex;
    const appendUrl = `${API}/media/upload/${encodeURIComponent(mediaId)}/append`;
    await fetchWithRetry(appendUrl, () => {
      const form = new FormData();
      form.set("segment_index", String(seg));
      form.set("media", new Blob([Uint8Array.from(chunk).buffer], { type: "video/mp4" }), "gameplay.mp4");
      return {
        method: "POST",
        headers: { authorization: oauth1Header("POST", appendUrl) },
        body: form,
      };
    });
    segmentIndex++;
  }

  const finalizeUrl = `${API}/media/upload/${encodeURIComponent(mediaId)}/finalize`;
  const finalized = await fetchWithRetry(finalizeUrl, () => ({
    method: "POST",
    headers: { authorization: oauth1Header("POST", finalizeUrl) },
  }));
  const finalBody = (await finalized.json()) as { data?: { processing_info?: { state?: string; check_after_secs?: number; error?: { message?: string } } } };
  let info = finalBody.data?.processing_info;
  const deadline = Date.now() + 5 * 60_000;
  while (info && info.state !== "succeeded") {
    if (info.state === "failed") throw new Error(`X video processing failed: ${info.error?.message ?? "unknown processing error"}`);
    if (Date.now() >= deadline) throw new Error("Timed out waiting for X to process the gameplay video");
    const checkAfterSeconds = info.check_after_secs ?? 1;
    await new Promise((resolve) => setTimeout(resolve, Math.max(1, checkAfterSeconds) * 1000));
    const statusUrl = `${API}/media/upload?command=STATUS&media_id=${encodeURIComponent(mediaId)}`;
    const status = await fetchWithRetry(statusUrl, () => ({ headers: { authorization: oauth1Header("GET", statusUrl) } }));
    info = ((await status.json()) as typeof finalBody).data?.processing_info;
  }
  return mediaId;
}

async function fetchWithRetry(url: string, makeInit: () => RequestInit, attempts = 4): Promise<Response> {
  for (let i = 0; ; i++) {
    const res = await fetch(url, { signal: AbortSignal.timeout(30_000), ...makeInit() });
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
    .sort((a, b) => (a[0] === b[0] ? (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0) : a[0] < b[0] ? -1 : 1))
    .map(([k, v]) => `${k}=${v}`)
    .join("&");
  const base = `${method.toUpperCase()}&${pct(u.origin + u.pathname)}&${pct(paramStr)}`;
  const key = `${pct(e.X_API_SECRET!)}&${pct(e.X_ACCESS_SECRET!)}`;
  oauth.oauth_signature = createHmac("sha1", key).update(base).digest("base64");
  return "OAuth " + Object.entries(oauth).map(([k, v]) => `${pct(k)}="${pct(v)}"`).join(", ");
}
