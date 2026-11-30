/**
 * Roll production back to the previous (or a specific) Cloudflare Pages deployment.
 * Instant: Pages re-points production to an existing immutable deployment.
 *
 *   node scripts/release/rollback.ts [--deployment <id>] [--dry-run]
 *
 * The R2 archive is never touched by a rollback: every archived version stays playable.
 * To also hide a bad release from the history, set its status to "withdrawn" in releases/NNN.json.
 */
import { parseArgs } from "node:util";
import { loadConfig } from "../lib/config.ts";
import { isDryRun } from "../lib/env.ts";
import { listProductionDeployments, rollbackTo } from "../lib/pages.ts";

const { values } = parseArgs({ options: { deployment: { type: "string" }, "dry-run": { type: "boolean", default: false } } });
if (values.deployment && !/^[0-9a-f-]{36}$/i.test(values.deployment)) {
  throw new Error(`invalid deployment id: ${values.deployment}`);
}
const project = loadConfig().site.pagesProject;
const deployments = (await listProductionDeployments(project))
  .filter((d) => !d.latest_stage?.status || d.latest_stage.status === "success")
  .sort((a, b) => b.created_on.localeCompare(a.created_on));
const target = values.deployment ? deployments.find((d) => d.id === values.deployment) : deployments[1];
if (!target) throw new Error("no previous production deployment found");
const meta = target.deployment_trigger?.metadata;
console.log(`rollback target: ${target.id} (${target.created_on}) ${meta?.commit_hash?.slice(0, 7) ?? ""} ${meta?.commit_message ?? ""}`);
if (isDryRun() || values["dry-run"]) {
  console.log("[dry-run] not rolling back");
} else {
  await rollbackTo(project, target.id);
  console.log("rolled back production");
}
