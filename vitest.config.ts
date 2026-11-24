import { defineConfig } from "vitest/config";

export default defineConfig({
  define: { __BUILD_INFO__: JSON.stringify({ version: 0, title: "test", commit: "test", builtAt: "" }) },
  test: { include: ["tests/unit/**/*.test.ts"], environment: "node" },
});
