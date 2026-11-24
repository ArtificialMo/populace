/** WebGPU capability detection. Kept tiny: runs before the engine chunk is downloaded. */
export type CompatResult = { ok: true; adapter: GPUAdapter } | { ok: false; reason: string };

/**
 * Keep the probe adapter alive for the page lifetime. Some Dawn backends
 * (e.g. SwiftShader) lose every device if the first adapter's instance is collected.
 */
let probeAdapter: GPUAdapter | null = null;

export async function detectWebGPU(): Promise<CompatResult> {
  if (!window.isSecureContext) return { ok: false, reason: "WebGPU needs a secure (https) connection." };
  const gpu = (navigator as Navigator & { gpu?: GPU }).gpu;
  if (!gpu) return { ok: false, reason: "This browser doesn't support WebGPU yet." };
  try {
    const adapter = await gpu.requestAdapter({ powerPreference: "high-performance" });
    if (!adapter) return { ok: false, reason: "WebGPU is available, but no compatible graphics adapter was found." };
    probeAdapter = adapter;
    (globalThis as { __probeAdapter?: GPUAdapter }).__probeAdapter = probeAdapter;
    return { ok: true, adapter };
  } catch {
    return { ok: false, reason: "WebGPU failed to initialise on this device." };
  }
}

export function isMobileDevice(): boolean {
  const coarse = matchMedia("(pointer: coarse)").matches;
  const ua = navigator.userAgent;
  return coarse || /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

export function showCompatScreen(reason: string): void {
  const el = document.getElementById("compat");
  if (!el) return;
  const r = el.querySelector("[data-reason]");
  if (r) r.textContent = reason;
  el.hidden = false;
  document.getElementById("loader")?.remove();
}
