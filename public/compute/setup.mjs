import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";

const repo = "https://github.com/ArtificialMo/populace.git";
const localEnv = { ...process.env, GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "Never" };
const run = (command, args, env = localEnv) => spawnSync(command, args, {
  env, encoding: "utf8", windowsHide: true, timeout: 90_000,
});
const canRead = (args, env) => run("git", [...args, "ls-remote", "--exit-code", repo, "HEAD"], env).status === 0;

function githubAccess() {
  if (canRead([], localEnv)) return { args: [], env: localEnv };
  const { GH_TOKEN, GITHUB_TOKEN, ...savedLoginEnv } = localEnv;
  const accounts = run("gh", ["auth", "status", "--hostname", "github.com", "--json", "hosts",
    "--jq", '.hosts["github.com"][].login'], savedLoginEnv);
  if (!accounts.stdout) return null;
  const args = ["-c", "credential.helper=", "-c", "credential.helper=!gh auth git-credential"];
  for (const login of new Set(accounts.stdout.trim().split(/\r?\n/))) {
    if (!/^[a-z0-9-]{1,39}$/i.test(login)) continue;
    const token = run("gh", ["auth", "token", "--hostname", "github.com", "--user", login], savedLoginEnv);
    if (token.status !== 0 || !token.stdout.trim()) continue;
    const env = { ...savedLoginEnv, GH_TOKEN: token.stdout.trim() };
    if (canRead(args, env)) return { args, env };
  }
  return null;
}

function main() {
  if (run("git", ["--version"]).status !== 0) throw new Error("Install Git, then try the Populace setup again.");
  const access = githubAccess();
  if (!access) {
    throw new Error("Populace is private. Sign into GitHub with an account that has repo access, or ask the project owner for access. If you use multiple accounts, sign the right one into GitHub CLI (gh).");
  }

  let folder = "populace-contributor";
  for (let number = 2; existsSync(folder); number++) folder = `populace-contributor-${number}`;
  const clone = run("git", [...access.args, "clone", repo, folder], access.env);
  if (clone.status !== 0) throw new Error("GitHub access worked, but the clone failed. Check your connection and try again.");
  console.log(`Populace is ready in ${folder}. Run node public/compute/contribute.mjs standby from that folder.`);
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
