#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile, unlink } from "node:fs/promises";
import { join } from "node:path";

const site = "https://populace.fun/v1/coding/";
const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 512_000, windowsHide: true }).replace(/\r?\n$/, "");
const [action, ...args] = process.argv.slice(2);
const uuid = /^[a-f0-9-]{36}$/;
async function queue(path, method = "GET", data) {
  const response = await fetch(site + path, { method, redirect: "error", signal: AbortSignal.timeout(15_000),
    headers: data && { "Content-Type": "application/json" }, body: data && JSON.stringify(data) });
  if (!response.ok) throw new Error(`Populace queue returned HTTP ${response.status}.`);
  return response.json();
}

async function main() {
  if (action === "queue") {
    const { waiting, busy } = await queue("status");
    console.log(`${waiting} available · ${busy} in progress`);
    return;
  }
  if (!["start", "status", "stop", "submit"].includes(action)) {
    console.log("Populace Contributor · start, status, stop, submit, queue");
    return;
  }
  const origin = git("remote", "get-url", "origin");
  if (!/^(https:\/\/github\.com\/|git@github\.com:)ArtificialMo\/populace(\.git)?$/i.test(origin)) {
    throw new Error("Use a fresh clone of the public Populace repository.");
  }
  const statePath = join(git("rev-parse", "--absolute-git-dir"), "populace-assignment.json");
  const state = await readFile(statePath, "utf8").then(JSON.parse, (error) => {
    if (error.code !== "ENOENT") throw error;
    return null;
  });
  if (action === "status") {
    console.log(state ? `Release #${state.version} · ${state.submitted ? "Patch sent to Populace" : Date.now() >= state.leaseUntil ? "Assignment expired" : "Assignment in progress"}` : "No assignment in this clone.");
    return;
  }
  if (action === "start") {
    if (state && !state.submitted && Date.now() < state.leaseUntil) throw new Error("An assignment is already active. Use status or stop.");
    if (git("status", "--porcelain")) throw new Error("Start in a clean, dedicated checkout.");
    const job = await queue("claim", "POST");
    if (!job.lease) {
      console.log("No coding job is available. Ask to start again later.");
      return;
    }
    if (!uuid.test(job.lease) || !/^[a-f0-9]{40}$/.test(job.base) || typeof job.brief !== "string" ||
        !Number.isInteger(job.version) || job.version < 1 || job.version > 999999 || typeof job.triage !== "string" ||
        !Number.isFinite(job.leaseUntil)) throw new Error("Invalid assignment.");
    const folder = `.cycle/${String(job.version).padStart(3, "0")}`;
    try {
      try {
        git("cat-file", "-e", `${job.base}^{commit}`);
      } catch {
        git("fetch", "--depth", "1", "origin", job.base);
      }
      git("switch", "--detach", job.base);
      const { brief, triage, ...assignment } = job;
      await mkdir(folder, { recursive: true });
      await writeFile(join(folder, "PLAN_INPUT.md"), brief);
      await writeFile(join(folder, "triage.json"), triage);
      await writeFile(statePath, JSON.stringify(assignment), { mode: 0o600 });
    } catch (error) {
      await queue(`release/${job.lease}`, "POST").catch(() => {});
      throw error;
    }
    console.log(`Assignment for release #${job.version}\nExpires ${new Date(job.leaseUntil).toISOString()}\nRead AGENTS.md, then ${folder}/PLAN_INPUT.md and ${folder}/triage.json.`);
    return;
  }
  if (action === "stop") {
    if (!state || state.submitted) {
      console.log("No active assignment to release.");
      return;
    }
    await queue(`release/${state.lease}`, "POST");
    await unlink(statePath);
    console.log("Assignment released. Local changes are still in this clone.");
    return;
  }
  if (!state || state.submitted) throw new Error("No active assignment in this clone.");
  const note = args[0]?.trim();
  if (!note || note.length > 500) throw new Error('Use submit "A short summary of the change".');
  if (git("rev-parse", "HEAD") !== state.base) throw new Error("Keep HEAD at the assigned commit and stage your changes without committing.");
  let patch;
  try {
    patch = git("diff", "--cached", "--no-ext-diff", "--no-textconv", "--full-index", "--no-renames", "--binary", "HEAD");
  } catch (error) {
    if (error?.code === "ENOBUFS") throw new Error("Stage a patch of up to 200 KB.");
    throw error;
  }
  const payload = patch + "\n";
  if (!patch.startsWith("diff --git ") || Buffer.byteLength(payload) > 200_000) throw new Error("Stage a patch of up to 200 KB.");
  await queue(`submit/${state.lease}`, "POST", { patch: payload, note });
  await writeFile(statePath, JSON.stringify({ ...state, submitted: true }), { mode: 0o600 });
  console.log("Patch sent to Populace for CI validation.");
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
