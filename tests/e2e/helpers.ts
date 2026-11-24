import { expect, type Page } from "@playwright/test";

export interface Watch {
  errors: string[];
  external: string[];
}

/** Open the game (low quality, half resolution for software renderers) and wait until ready. */
export async function openGame(page: Page, query = "quality=low&scale=0.5"): Promise<Watch> {
  const w: Watch = { errors: [], external: [] };
  const origin = new URL(process.env.E2E_BASE_URL ?? `http://localhost:${process.env.E2E_PORT ?? 4174}/`).origin;
  page.on("console", (m) => m.type() === "error" && w.errors.push(m.text()));
  page.on("pageerror", (e) => w.errors.push(e.message));
  page.on("request", (r) => {
    const u = r.url();
    if (!u.startsWith("data:") && !u.startsWith("blob:") && !u.startsWith(origin)) w.external.push(u);
  });
  await page.goto(`./?${query}`);
  await expect(page.locator("html")).toHaveAttribute("data-ready", "1", { timeout: 150_000 });
  return w;
}

export const state = (page: Page) =>
  page.evaluate(() => {
    const g = (window as any).__game;
    const c = g.controller;
    return { x: c.x, y: c.y, z: c.z, speed: c.speed, grounded: c.grounded, camYaw: g.camera.yaw, frames: g.stats().frames };
  });
