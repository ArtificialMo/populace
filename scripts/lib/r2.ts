/**
 * Minimal Cloudflare R2 client over the S3-compatible API (aws4fetch SigV4).
 * Env: CLOUDFLARE_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET.
 */
import { AwsClient } from "aws4fetch";
import { requireEnv } from "./env.ts";

export class R2 {
  private client: AwsClient;
  private base: string;

  constructor() {
    const e = requireEnv("CLOUDFLARE_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET");
    this.client = new AwsClient({ accessKeyId: e.R2_ACCESS_KEY_ID!, secretAccessKey: e.R2_SECRET_ACCESS_KEY!, service: "s3", region: "auto" });
    this.base = `https://${e.CLOUDFLARE_ACCOUNT_ID}.r2.cloudflarestorage.com/${e.R2_BUCKET}`;
  }

  private url(key: string, query = ""): string {
    return `${this.base}/${key.split("/").map(encodeURIComponent).join("/")}${query}`;
  }

  private async request(url: string, init?: RequestInit, attempts = 3): Promise<Response> {
    for (let i = 0; ; i++) {
      try {
        const res = await this.client.fetch(url, { signal: AbortSignal.timeout(30_000), ...init });
        if ((res.status === 429 || res.status >= 500) && i < attempts - 1) {
          await new Promise((r) => setTimeout(r, 1000 * 2 ** i));
          continue;
        }
        return res;
      } catch (err) {
        if (i >= attempts - 1) throw err;
        await new Promise((r) => setTimeout(r, 1000 * 2 ** i));
      }
    }
  }

  async head(key: string): Promise<boolean> {
    const r = await this.request(this.url(key), { method: "HEAD" });
    if (r.status === 404) return false;
    if (!r.ok) throw new Error(`R2 HEAD ${key}: ${r.status}`);
    return true;
  }

  async put(key: string, body: Uint8Array, contentType: string, cacheControl: string): Promise<void> {
    const r = await this.request(this.url(key), {
      method: "PUT",
      body: body as unknown as BodyInit,
      headers: { "content-type": contentType, "cache-control": cacheControl },
    });
    if (!r.ok) throw new Error(`R2 PUT ${key}: ${r.status} ${await r.text()}`);
  }

  async get(key: string): Promise<Uint8Array | null> {
    const r = await this.request(this.url(key));
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`R2 GET ${key}: ${r.status}`);
    return new Uint8Array(await r.arrayBuffer());
  }

  async list(prefix: string): Promise<string[]> {
    const keys: string[] = [];
    let token: string | undefined;
    do {
      const q = new URLSearchParams({ "list-type": "2", prefix, "max-keys": "1000" });
      if (token) q.set("continuation-token", token);
      const r = await this.request(`${this.base}?${q}`);
      if (!r.ok) throw new Error(`R2 LIST ${prefix}: ${r.status}`);
      const xml = await r.text();
      for (const m of xml.matchAll(/<Key>([^<]+)<\/Key>/g)) keys.push(decodeXml(m[1]!));
      token = /<IsTruncated>true<\/IsTruncated>/.test(xml) ? decodeXml(xml.match(/<NextContinuationToken>([^<]+)</)?.[1] ?? "") : undefined;
    } while (token);
    return keys;
  }
}

const decodeXml = (s: string) => s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'");

const TYPES: Record<string, string> = {
  html: "text/html; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  css: "text/css; charset=utf-8",
  json: "application/json; charset=utf-8",
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  webp: "image/webp",
  avif: "image/avif",
  glb: "model/gltf-binary",
  gltf: "model/gltf+json",
  ktx2: "image/ktx2",
  wasm: "application/wasm",
  webmanifest: "application/manifest+json",
  mp3: "audio/mpeg",
  ogg: "audio/ogg",
  txt: "text/plain; charset=utf-8",
};
export const contentType = (path: string): string => TYPES[path.split(".").pop()?.toLowerCase() ?? ""] ?? "application/octet-stream";
