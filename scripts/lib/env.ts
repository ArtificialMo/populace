/**
 * Credential access. Secrets come ONLY from environment variables (GitHub
 * Actions secrets in CI, a git-ignored .env locally). Never log values.
 */
export function requireEnv(...names: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  const missing: string[] = [];
  for (const n of names) {
    const v = process.env[n];
    if (!v) missing.push(n);
    else out[n] = v;
  }
  if (missing.length) throw new Error(`Missing required environment variables: ${missing.join(", ")} (see docs/CREDENTIALS.md)`);
  return out;
}

export const isDryRun = (argv: string[] = process.argv): boolean => argv.includes("--dry-run") || process.env.DRY_RUN === "1";

/** Redact anything that looks like a secret before printing. */
export function redact(s: string): string {
  let out = s;
  for (const [k, v] of Object.entries(process.env)) {
    if (v && v.length >= 8 && /TOKEN|SECRET|KEY|PASSWORD/i.test(k)) out = out.split(v).join(`<${k}>`);
  }
  return out;
}
