/** Injected at build time by vite.config.ts from releases/NNN.json. */
declare const __BUILD_INFO__: { version: number; title: string; commit: string; builtAt: string };

export const build = __BUILD_INFO__;
export const versionLabel = (n: number): string => `#${String(n).padStart(3, "0")}`;

/** True when this build is being served from its permanent archive path (/v/NNN/). */
export function isArchivedView(): boolean {
  return /\/v\/\d{3,}\/?/.test(location.pathname);
}

/** Root of the deployed site (works from "/" and from "/v/NNN/"). */
export function siteRoot(): string {
  const m = location.pathname.match(/^(.*?)\/v\/\d{3,}\/?/);
  return m ? `${m[1]}/` : new URL(".", location.href).pathname;
}
