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
  webp: "image/webp",
  glb: "model/gltf-binary",
  ktx2: "image/ktx2",
  wasm: "application/wasm",
  webmanifest: "application/manifest+json",
};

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
  let rest = decodeURIComponent(m[2]!);
  if (rest === "" || rest.endsWith("/")) rest += "index.html";
  if (rest.split("/").some((seg) => seg.startsWith(".") || seg === "..")) return staticRes;

  const key = `v/${m[1]}/${rest}`;
  const obj = await env.ARCHIVE.get(key, { onlyIf: request.headers });
  if (!obj) return staticRes;

  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  // Module scripts are rejected without a JS MIME type: infer it if the object lacks metadata.
  if (!headers.get("content-type")) headers.set("content-type", MIME[rest.split(".").pop() ?? ""] ?? "application/octet-stream");
  headers.set("etag", obj.httpEtag);
  headers.set("x-content-type-options", "nosniff");
  if (!headers.has("cache-control")) {
    headers.set("cache-control", rest.startsWith("assets/") ? "public, max-age=31536000, immutable" : "public, max-age=300");
  }
  const hasBody = "body" in obj && obj.body;
  if (!hasBody) return new Response(null, { status: 304, headers });
  return new Response(request.method === "HEAD" ? null : (obj as R2ObjectBody).body, { headers });
};
