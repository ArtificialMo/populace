import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { join } from "node:path";
import { ROOT } from "./releases.ts";

function terminate(proc: ChildProcess): void {
  if (proc.pid && process.platform === "win32") {
    try {
      execFileSync("taskkill", ["/T", "/F", "/PID", String(proc.pid)], { stdio: "ignore" });
      return;
    } catch {
      /* fall through */
    }
  }
  proc.kill();
}

/** Start `vite preview` for dist/ on a port and wait until it answers. */
export async function servePreview(port: number): Promise<{ url: string; stop: () => void }> {
  const viteBin = join(ROOT, "node_modules", "vite", "bin", "vite.js");
  const proc: ChildProcess = spawn(process.execPath, [viteBin, "preview", "--port", String(port), "--strictPort"], {
    cwd: ROOT,
    stdio: "ignore",
  });
  const url = `http://localhost:${port}/`;
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(url, { signal: AbortSignal.timeout(2_000) })).ok) return { url, stop: () => terminate(proc) };
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  terminate(proc);
  throw new Error(`preview server did not start on ${port}`);
}
