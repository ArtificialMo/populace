/**
 * Shared Playwright launcher. In CI/containers without a GPU, Chromium renders
 * WebGPU through SwiftShader (correct output, slow — never trust its FPS).
 */
import { existsSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { chromium, type Browser, type BrowserContextOptions } from "playwright";

/** Linux (CI containers, no GPU): force WebGPU through SwiftShader on Vulkan. */
export const IS_LINUX = process.platform === "linux";
/**
 * Elsewhere (Windows/macOS dev machines) use the real GPU: the SwiftShader/Vulkan
 * flags break adapter creation there ("No available adapters").
 */
export const WEBGPU_ARGS = IS_LINUX
  ? [
      "--enable-unsafe-webgpu",
      "--enable-features=Vulkan",
      "--use-angle=vulkan",
      "--use-vulkan=swiftshader",
      "--enable-unsafe-swiftshader",
      "--ignore-gpu-blocklist",
    ]
  : ["--enable-unsafe-webgpu", "--ignore-gpu-blocklist"];

const SAFE_ENV_KEYS = new Set([
  "PATH",
  "HOME",
  "USERPROFILE",
  "LOCALAPPDATA",
  "APPDATA",
  "TEMP",
  "TMP",
  "TMPDIR",
  "SYSTEMROOT",
  "COMSPEC",
  "DISPLAY",
  "WAYLAND_DISPLAY",
  "LANG",
  "LC_ALL",
  "VK_ICD_FILENAMES",
  "DBUS_SESSION_BUS_ADDRESS",
]);

function sanitizedBrowserEnv(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v === undefined) continue;
    if (SAFE_ENV_KEYS.has(k) || SAFE_ENV_KEYS.has(k.toUpperCase()) || k.startsWith("XDG_")) out[k] = v;
  }
  return out;
}

export async function launch(headless = true): Promise<Browser> {
  // CHROMIUM_PATH overrides; otherwise use a preinstalled Chromium when present (sandboxed dev containers).
  const fallback = "/opt/pw-browsers/chromium";
  const executablePath = process.env.CHROMIUM_PATH || (existsSync(fallback) ? fallback : undefined);
  // Point the Vulkan loader at Chromium's bundled SwiftShader ICD. Without this the system
  // loader may pick a driver lacking VK_KHR_surface, ANGLE-on-Vulkan fails, the GPU process
  // restarts in a loop and every WebGPU canvas loses its device.
  // Use an explicit allowlist so production secrets in CI never leak into the Chromium process.
  const env = sanitizedBrowserEnv();
  const exe = executablePath ?? chromium.executablePath();
  if (IS_LINUX) try {
    const icd = join(dirname(realpathSync(exe)), "vk_swiftshader_icd.json");
    if (!env.VK_ICD_FILENAMES && existsSync(icd)) env.VK_ICD_FILENAMES = icd;
  } catch {
    /* use system Vulkan */
  }
  // Full Chromium (new headless) rather than headless-shell: WebGPU canvas presentation needs it.
  return chromium.launch({ headless, args: WEBGPU_ARGS, executablePath, env, channel: executablePath ? undefined : "chromium" });
}

export const desktop: BrowserContextOptions = { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 };
export const phone: BrowserContextOptions = {
  viewport: { width: 844, height: 390 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  userAgent:
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
};
