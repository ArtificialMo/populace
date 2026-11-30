import { defineConfig, type Plugin } from "vite";
import { execSync } from "node:child_process";
import { buildManifest, listReleases, readCurrentRelease, pad } from "./scripts/lib/releases.ts";

/**
 * Every build is self-contained and uses a RELATIVE base ("./"), so the exact
 * same output works at "/" (latest) and at "/v/NNN/" (time-travel archive).
 * Never introduce absolute asset URLs or runtime CDN dependencies.
 */
const release = readCurrentRelease();
const commit = (() => {
  try {
    return execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    return "dev";
  }
})();

// Brand values are read from the TS source so there is exactly one place to rename the game.
async function brandValues() {
  const { brand } = await import("./src/config/brand.ts");
  return brand;
}

function releasePlugin(): Plugin {
  return {
    name: "release-metadata",
    async transformIndexHtml(html) {
      const b = await brandValues();
      const vars: Record<string, string> = {
        GAME_NAME: b.name,
        GAME_TAGLINE: b.tagline,
        GAME_TITLE: release.title,
        GAME_SUMMARY: release.summary,
        GAME_VERSION_LABEL: `#${pad(release.version)}`,
        SITE_URL: (process.env.SITE_URL ?? b.siteUrl).replace(/\/$/, ""),
        X_HANDLE: b.xHandle,
      };
      const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
      return html.replace(/%([A-Z_]+)%/g, (m, k: string) => (k in vars ? esc(vars[k]!) : m));
    },
    // The build ships its own copy of the version history (fallback for offline/archived use).
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "versions.json", source: JSON.stringify(buildManifest(listReleases()), null, 2) });
    },
    configureServer(server) {
      server.middlewares.use("/versions.json", (_req, res) => {
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify(buildManifest(listReleases())));
      });
    },
  };
}

export default defineConfig({
  base: "./",
  plugins: [releasePlugin()],
  define: {
    __BUILD_INFO__: JSON.stringify({ version: release.version, title: release.title, commit, builtAt: new Date().toISOString() }),
  },
  build: {
    target: "es2022",
    outDir: "dist",
    assetsDir: "assets",
    sourcemap: false,
    reportCompressedSize: false,
    chunkSizeWarningLimit: 1500,
    modulePreload: { polyfill: false },
    rollupOptions: {
      output: {
        manualChunks(id) {
          const norm = id.replace(/\\/g, "/");
          if (norm.includes("@babylonjs/core/ShadersWGSL/")) return "babylon-wgsl";
          if (norm.includes("@babylonjs/core/Shaders/")) return "babylon-glsl";
          return undefined;
        },
      },
    },
  },
  server: { host: true, port: 5173 },
  preview: { host: true },
});
