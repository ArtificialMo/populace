import { camera } from "../config/tuning.ts";
import type { InputFrame, InputSource } from "./types.ts";

const FORWARD = ["KeyW", "ArrowUp"];
const BACK = ["KeyS", "ArrowDown"];
const LEFT = ["KeyA", "ArrowLeft"];
const RIGHT = ["KeyD", "ArrowRight"];
const SPRINT = ["ShiftLeft", "ShiftRight"];
const JUMP = ["Space"];
const TRICK = ["KeyE", "KeyF", "KeyQ"];

const HANDLED = new Set([...FORWARD, ...BACK, ...LEFT, ...RIGHT, ...SPRINT, ...JUMP, ...TRICK]);

/** Keyboard (physical key codes, so WASD works on AZERTY too) + mouse look with pointer lock. */
export class KeyboardMouseSource implements InputSource {
  private keys = new Set<string>();
  private jumpEdge = false;
  private trickEdge = false;
  private dx = 0;
  private dy = 0;
  private wheel = 0;
  private dragging = false;
  private lastUse = -Infinity;
  private readonly ac = new AbortController();

  private readonly canvas: HTMLCanvasElement;
  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const o = { signal: this.ac.signal };
    window.addEventListener("keydown", (e) => this.onKey(e, true), o);
    window.addEventListener("keyup", (e) => this.onKey(e, false), o);
    window.addEventListener(
      "blur",
      () => {
        this.keys.clear();
        this.dragging = false;
      },
      o,
    );
    canvas.addEventListener(
      "pointerdown",
      (e) => {
        if (e.pointerType !== "mouse") return;
        this.dragging = true;
        // Pointer lock gives unlimited mouse look; drag-to-look still works if it is refused.
        if (document.pointerLockElement !== canvas) canvas.requestPointerLock?.()?.catch?.(() => {});
      },
      o,
    );
    window.addEventListener("pointerup", () => (this.dragging = false), o);
    window.addEventListener(
      "pointermove",
      (e) => {
        if (e.pointerType !== "mouse") return;
        if (document.pointerLockElement === canvas || this.dragging) {
          this.dx += e.movementX;
          this.dy += e.movementY;
          this.lastUse = performance.now();
        }
      },
      o,
    );
    canvas.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        this.wheel += Math.sign(e.deltaY);
      },
      { ...o, passive: false },
    );
    canvas.addEventListener("contextmenu", (e) => e.preventDefault(), o);
  }

  get active(): boolean {
    return performance.now() - this.lastUse < 4000;
  }

  private onKey(e: KeyboardEvent, down: boolean): void {
    if (
      e.target instanceof HTMLInputElement ||
      e.target instanceof HTMLTextAreaElement ||
      e.target instanceof HTMLSelectElement ||
      (e.target instanceof HTMLElement && e.target.isContentEditable)
    )
      return;
    const code = e.code;
    if (!HANDLED.has(code)) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault();
    if (down) {
      if (JUMP.includes(code) && !this.keys.has(code)) this.jumpEdge = true;
      if (TRICK.includes(code) && !this.keys.has(code)) this.trickEdge = true;
      this.keys.add(code);
      this.lastUse = performance.now();
    } else this.keys.delete(code);
  }

  private any(codes: string[]): boolean {
    return codes.some((c) => this.keys.has(c));
  }

  poll(out: InputFrame): void {
    const x = (this.any(RIGHT) ? 1 : 0) - (this.any(LEFT) ? 1 : 0);
    const y = (this.any(FORWARD) ? 1 : 0) - (this.any(BACK) ? 1 : 0);
    if (x || y) {
      const inv = 1 / Math.hypot(x, y);
      out.moveX += x * inv;
      out.moveY += y * inv;
      if (this.any(SPRINT)) out.sprint = Math.max(out.sprint, 1);
    }
    if (this.jumpEdge) out.jumpPressed = true;
    if (this.any(JUMP)) out.jumpHeld = true;
    if (this.trickEdge) out.trickPressed = true;
    this.jumpEdge = false;
    this.trickEdge = false;

    out.lookYaw += this.dx * camera.mouseSensitivity;
    out.lookPitch += this.dy * camera.mouseSensitivity * (camera.invertY ? -1 : 1);
    out.zoom += this.wheel * camera.zoomStep;
    this.dx = this.dy = this.wheel = 0;
  }

  dispose(): void {
    this.ac.abort();
  }
}
