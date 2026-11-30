/**
 * Time-travel server: /v/NNN/* → Cloudflare R2 (permanent archive).
 *
 * Static assets are tried first (the latest version is deployed statically);
 * anything not in the deployment is served from the R2 bucket bound as ARCHIVE.
 * This keeps every deploy small no matter how many versions exist.
 */
interface Env {
  ARCHIVE: R2Bucket;
}

const MIME: Record<string, string> = {
  html: "text/html; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  css: "text/css; charset=utf-8",
  json: "application/json; charset=utf-8",
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  avif: "image/avif",
  glb: "model/gltf-binary",
  gltf: "model/gltf+json",
  ktx2: "image/ktx2",
  wasm: "application/wasm",
  mp3: "audio/mpeg",
  ogg: "audio/ogg",
  txt: "text/plain; charset=utf-8",
  webmanifest: "application/manifest+json",
};

const CSP =
  "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'";

export const onRequest: PagesFunction<Env> = async (ctx) => {
  const { request, env } = ctx;
  if (request.method !== "GET" && request.method !== "HEAD") return new Response("Method not allowed", { status: 405 });
  const url = new URL(request.url);

  // /v/7, /v/007 → /v/007/
  const bare = url.pathname.match(/^\/v\/(\d{1,6})\/?$/);
  if (bare && (!url.pathname.endsWith("/") || bare[1]!.length < 3)) {
    return Response.redirect(`${url.origin}/v/${bare[1]!.padStart(3, "0")}/${url.search}`, 301);
  }

  const staticRes = await ctx.next();
  if (staticRes.status !== 404) return staticRes;

  const m = url.pathname.match(/^\/v\/(\d{3,6})\/(.*)$/);
  if (!m || !env.ARCHIVE) return staticRes;
  let rest: string;
  try {
    rest = decodeURIComponent(m[2]!);
  } catch {
    return new Response("Bad request", { status: 400 });
  }
  if (rest === "" || rest.endsWith("/")) rest += "index.html";
  if (rest.split("/").some((seg) => seg.startsWith(".") || seg === "..")) return staticRes;

  const key = `v/${m[1]}/${rest}`;
  const obj = await env.ARCHIVE.get(key, { onlyIf: request.headers });
  if (!obj) return staticRes;

  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  // Module scripts are rejected without a JS MIME type: infer it if the object lacks metadata.
  const ext = (rest.split(".").pop() ?? "").toLowerCase();
  if (!headers.get("content-type")) headers.set("content-type", MIME[ext] ?? "application/octet-stream");
  headers.set("etag", obj.httpEtag);
  headers.set("x-content-type-options", "nosniff");
  headers.set("referrer-policy", "strict-origin-when-cross-origin");
  headers.set("permissions-policy", "camera=(), microphone=(), geolocation=()");
  headers.set("cross-origin-opener-policy", "same-origin");
  if (ext === "html") headers.set("content-security-policy", CSP);
  if (!headers.has("cache-control")) {
    headers.set("cache-control", rest.startsWith("assets/") ? "public, max-age=31536000, immutable" : "public, max-age=300");
  }
  const hasBody = "body" in obj && obj.body;
  if (!hasBody) {
    const failedPrecondition = request.headers.has("if-match") || request.headers.has("if-unmodified-since");
    return new Response(null, { status: failedPrecondition ? 412 : 304, headers });
  }
  if (request.method === "HEAD") {
    await (obj as R2ObjectBody).body.cancel();
    return new Response(null, { headers });
  }
  return new Response((obj as R2ObjectBody).body, { headers });
};
