/** Print the largest modules per chunk: `node scripts/dev/analyze-bundle.ts` (builds with ANALYZE=1). */
import { build } from "vite";
const sizes = new Map<string, number>();
await build({
  logLevel: "warn",
  build: { write: false },
  plugins: [
    {
      name: "analyze",
      generateBundle(_o, bundle) {
        for (const c of Object.values(bundle)) {
          if (c.type !== "chunk") continue;
          for (const [id, m] of Object.entries(c.modules)) {
            const key = id.replace(/.*node_modules\//, "").replace(/\/[^/]+$/, "/");
            sizes.set(key, (sizes.get(key) ?? 0) + (m as { renderedLength: number }).renderedLength);
          }
        }
      },
    },
  ],
});
const rows = [...sizes.entries()].sort((a, b) => b[1] - a[1]).slice(0, Number(process.argv[2] ?? 30));
for (const [k, v] of rows) console.log(`${(v / 1024).toFixed(1).padStart(8)} KB  ${k}`);
