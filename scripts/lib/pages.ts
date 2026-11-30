/**
 * Cloudflare Pages deploys (via wrangler) and rollbacks (via REST API).
 * Env: CLOUDFLARE_API_TOKEN (Pages:Edit), CLOUDFLARE_ACCOUNT_ID.
 */
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { requireEnv, redact } from "./env.ts";
import { ROOT } from "./releases.ts";

export interface Deployment {
  id: string;
  url: string;
  environment: string;
  created_on: string;
  latest_stage?: { status?: string };
  deployment_trigger?: { metadata?: { commit_hash?: string; commit_message?: string; branch?: string } };
}

export function deploy(project: string, branch: string, commit: string, message: string): string {
  requireEnv("CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID");
  const wranglerBin = join(ROOT, "node_modules", "wrangler", "bin", "wrangler.js");
  const out = execFileSync(
    process.execPath,
    [wranglerBin, "pages", "deploy", join(ROOT, "site"), "--project-name", project, "--branch", branch, "--commit-hash", commit, "--commit-message", message.slice(0, 300), "--commit-dirty=true"],
    { cwd: ROOT, encoding: "utf8", env: { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "1" } },
  );
  console.log(redact(out));
  const url = out.match(/https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.pages\.dev/i)?.[0];
  if (!url) throw new Error("could not find deployment URL in wrangler output");
  return url;
}

async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const e = requireEnv("CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID");
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${e.CLOUDFLARE_ACCOUNT_ID}${path}`, {
    signal: AbortSignal.timeout(30_000),
    ...init,
    headers: { authorization: `Bearer ${e.CLOUDFLARE_API_TOKEN}`, "content-type": "application/json", ...(init.headers ?? {}) },
  });
  const body = (await res.json()) as { success: boolean; result: T; errors?: unknown };
  if (!res.ok || !body.success) throw new Error(`Cloudflare API ${path}: ${res.status} ${JSON.stringify(body.errors)}`);
  return body.result;
}

export const listProductionDeployments = (project: string) =>
  api<Deployment[]>(`/pages/projects/${project}/deployments?env=production`);

export const rollbackTo = (project: string, deploymentId: string) =>
  api<Deployment>(`/pages/projects/${project}/deployments/${deploymentId}/rollback`, { method: "POST" });
