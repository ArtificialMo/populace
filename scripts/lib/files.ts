import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

/** Recursively list files (POSIX-style relative paths), sorted for determinism. */
export function walk(dir: string): string[] {
  const out: string[] = [];
  const rec = (d: string) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) rec(p);
      else out.push(relative(dir, p).split(sep).join("/"));
    }
  };
  rec(dir);
  return out.sort();
}

export const sha256 = (buf: Uint8Array): string => createHash("sha256").update(buf).digest("hex");

export interface FileManifest {
  version: number;
  createdAt: string;
  commit: string | null;
  files: Array<{ path: string; bytes: number; sha256: string }>;
}

export function fileManifest(dir: string, version: number, commit: string | null): FileManifest {
  return {
    version,
    createdAt: new Date().toISOString(),
    commit,
    files: walk(dir).map((p) => {
      const b = readFileSync(join(dir, p));
      return { path: p, bytes: b.length, sha256: sha256(b) };
    }),
  };
}
