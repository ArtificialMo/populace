import { defineConfig, chromium } from "@playwright/test";
import { existsSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { WEBGPU_ARGS } from "./scripts/lib/browser.ts";

// Same WebGPU/SwiftShader setup as scripts/lib/browser.ts (see comments there).
const fallback = "/opt/pw-browsers/chromium";
const executablePath = process.env.CHROMIUM_PATH || (existsSync(fallback) ? fallback : undefined);
if (process.platform === "linux" && !process.env.VK_ICD_FILENAMES) {
  // Use Chromium's bundled SwiftShader ICD (preinstalled build or Playwright's own download,
  // e.g. on GitHub's ubuntu runners). Without it the GPU process crash-loops and WebGPU never starts.
  try {
    const exe = executablePath ?? chromium.executablePath();
    const icd = join(dirname(realpathSync(exe)), "vk_swiftshader_icd.json");
    if (existsSync(icd)) process.env.VK_ICD_FILENAMES = icd;
  } catch {
    /* fall back to the system Vulkan loader */
  }
}
const PORT = Number(process.env.E2E_PORT ?? 4174);

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 180_000,
  expect: { timeout: 60_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: process.env.E2E_BASE_URL ?? `http://localhost:${PORT}/`,
    launchOptions: { args: WEBGPU_ARGS, executablePath },
    channel: executablePath ? undefined : "chromium",
    viewport: { width: 640, height: 360 },
    trace: "off",
  },
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : { command: `npx vite preview --port ${PORT} --strictPort`, port: PORT, reuseExistingServer: !process.env.CI, timeout: 60_000 },
});
