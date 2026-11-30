import { execFileSync } from "node:child_process";
import { writeFileSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

const [version, planPath, output] = process.argv.slice(2);
const key = process.env.QUEUE_REQUEST_KEY;
if (!/^[a-f0-9]{64}$/.test(key ?? "")) throw new Error("Configure the QUEUE_REQUEST_KEY Actions secret.");
if (!/^\d{1,6}$/.test(version ?? "") || !planPath || !output) throw new Error("Expected version, brief path, and output patch path.");
const base = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
const brief = readFileSync(planPath, "utf8").trim();
const { stats, selection } = JSON.parse(readFileSync(join(dirname(planPath), "triage.json"), "utf8"));
const proposals = [...selection.features, ...selection.balance, ...selection.fixes].map(
  ({ rank, kind, likes, primary, supporters }) => ({ rank, kind, likes, primary, supporters }),
);
const triage = JSON.stringify({ version: Number(version), stats, proposals });
async function request(path, body) {
  const response = await fetch("https://populace.fun/v1/coding/" + path, {
    method: body ? "POST" : "GET", signal: AbortSignal.timeout(15_000), redirect: "error",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`Contributor queue returned HTTP ${response.status}.`);
  return response.json();
}
const { id } = await request("jobs", { version: Number(version), base, brief, triage });
if (typeof id !== "string" || !/^[0-9a-f-]{16,64}$/i.test(id)) throw new Error("Contributor queue returned an invalid assignment id.");
console.log(`Queued coding assignment ${id}`);
const deadline = Date.now() + 100 * 60_000;
let consecutiveErrors = 0;
while (Date.now() < deadline) {
  try {
    const result = await request(`jobs/${encodeURIComponent(id)}`);
    consecutiveErrors = 0;
    if (typeof result.patch === "string" && result.patch.length > 0 && result.base === base) {
      if (Buffer.byteLength(result.patch) > 256_000) throw new Error("Volunteer patch exceeded maximum allowed size.");
      writeFileSync(output, result.patch);
      console.log("Received a volunteer coding patch.");
      process.exit(0);
    }
  } catch (err) {
    consecutiveErrors++;
    console.warn(`Polling error (${consecutiveErrors}/5): ${err instanceof Error ? err.message : String(err)}`);
    if (consecutiveErrors >= 5) throw err;
  }
  await wait(60_000);
}
throw new Error("No volunteer patch arrived within the assignment window.");
