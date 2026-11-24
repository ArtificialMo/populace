import { spawn, type ChildProcess } from "node:child_process";
import { ROOT } from "./releases.ts";

/** Start `vite preview` for dist/ on a port and wait until it answers. */
export async function servePreview(port: number): Promise<{ url: string; stop: () => void }> {
  const proc: ChildProcess = spawn("npx", ["vite", "preview", "--port", String(port), "--strictPort"], { cwd: ROOT, stdio: "ignore", shell: process.platform === "win32" });
  const url = `http://localhost:${port}/`;
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(url)).ok) return { url, stop: () => proc.kill() };
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  proc.kill();
  throw new Error(`preview server did not start on ${port}`);
}
