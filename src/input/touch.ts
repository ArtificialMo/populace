import { camera, movement } from "../config/tuning.ts";
import { shapeStick } from "../core/math.ts";
import { applyAnalogMove } from "./analog.ts";
import type { InputFrame, InputSource } from "./types.ts";

/**
 * Mobile controls: floating left stick (move, variable walk→run), floating
 * right stick (camera rate), and a jump button. Each pointer is tracked by
 * pointerId, so moving, looking and jumping all work simultaneously.
 */

interface Stick {
  el: HTMLElement;
  knob: HTMLElement;
  pointerId: number | null;
  cx: number;
  cy: number;
  x: number;
  y: number;
  homeX: number;
  homeY: number;
}

const STICK_RADIUS = 56; // px of knob travel

export class TouchSource implements InputSource {
  readonly root: HTMLElement;
  private left: Stick;
  private right: Stick;
  private jumpBtn: HTMLElement;
  private jumpPointer: number | null = null;
  private jumpEdge = false;
  private trickBtn: HTMLElement;
  private trickPointer: number | null = null;
  private trickEdge = false;
  private lastUse = -Infinity;
  private visible = false;
  private readonly ac = new AbortController();

  constructor(surface: HTMLElement) {
    this.root = document.createElement("div");
    this.root.className = "touch-ui";
    this.root.setAttribute("aria-hidden", "true");
    this.left = this.makeStick("stick stick--move");
    this.right = this.makeStick("stick stick--look");
    this.jumpBtn = document.createElement("div");
    this.jumpBtn.className = "jump-btn";
    this.jumpBtn.innerHTML = `<svg viewBox="0 0 24 24" width="30" height="30"><path d="M12 5l-7 7h4.5v6h5v-6H19z" fill="currentColor"/></svg>`;
    this.trickBtn = document.createElement("div");
    this.trickBtn.className = "trick-btn";
    this.trickBtn.innerHTML = `<svg viewBox="0 0 24 24" width="24" height="24"><path d="M12 2l2.6 6.4L21 9.5l-4.8 4.4 1.3 6.6L12 17.3 6.5 20.5l1.3-6.6L3 9.5l6.4-1.1z" fill="currentColor"/></svg>`;
    this.root.append(this.left.el, this.right.el, this.jumpBtn, this.trickBtn);
    document.body.append(this.root);
    this.layout();

    const o = { signal: this.ac.signal };
    const opts = { ...o, passive: false } as AddEventListenerOptions;
    surface.addEventListener("pointerdown", (e) => this.onDown(e), opts);
    window.addEventListener("pointermove", (e) => this.onMove(e), opts);
    window.addEventListener("pointerup", (e) => this.onUp(e), o);
    window.addEventListener("pointercancel", (e) => this.onUp(e), o);
    window.addEventListener("resize", () => this.layout(), o);
    this.jumpBtn.addEventListener(
      "pointerdown",
      (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.jumpPointer = e.pointerId;
        this.jumpEdge = true;
        this.jumpBtn.classList.add("is-down");
        this.show();
      },
      opts,
    );
    this.trickBtn.addEventListener(
      "pointerdown",
      (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.trickPointer = e.pointerId;
        this.trickEdge = true;
        this.trickBtn.classList.add("is-down");
        this.show();
      },
      opts,
    );
    // Show touch UI as soon as a touch happens anywhere, or up front on coarse-pointer devices.
    window.addEventListener("touchstart", () => this.show(), { ...o, passive: true });
    if (matchMedia("(pointer: coarse)").matches && !matchMedia("(pointer: fine)").matches) this.show();
  }

  get active(): boolean {
    return performance.now() - this.lastUse < 4000;
  }

  get shown(): boolean {
    return this.visible;
  }

  show(): void {
    if (this.visible) return;
    this.visible = true;
    document.documentElement.classList.add("has-touch");
  }

  private makeStick(cls: string): Stick {
    const el = document.createElement("div");
    el.className = cls;
    const knob = document.createElement("div");
    knob.className = "stick__knob";
    el.append(knob);
    return { el, knob, pointerId: null, cx: 0, cy: 0, x: 0, y: 0, homeX: 0, homeY: 0 };
  }

  private layout(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const m = Math.max(84, Math.min(w, h) * 0.17);
    this.left.homeX = m + 8;
    this.left.homeY = h - m - 8;
    this.right.homeX = w - m - 8;
    this.right.homeY = h - m - 8;
    for (const s of [this.left, this.right]) if (s.pointerId === null) this.place(s, s.homeX, s.homeY);
  }

  private place(s: Stick, x: number, y: number): void {
    s.cx = x;
    s.cy = y;
    s.el.style.transform = `translate(${x}px, ${y}px)`;
  }

  private setKnob(s: Stick, px: number, py: number): void {
    let dx = px - s.cx;
    let dy = py - s.cy;
    const len = Math.hypot(dx, dy);
    if (len > STICK_RADIUS) {
      // Drag the base along when the thumb overshoots, so the stick never "sticks".
      const over = len - STICK_RADIUS;
      this.place(s, s.cx + (dx / len) * over, s.cy + (dy / len) * over);
      dx = (dx / len) * STICK_RADIUS;
      dy = (dy / len) * STICK_RADIUS;
    }
    s.x = dx / STICK_RADIUS;
    s.y = dy / STICK_RADIUS;
    s.knob.style.transform = `translate(${dx}px, ${dy}px)`;
  }

  private onDown(e: PointerEvent): void {
    if (e.pointerType === "mouse") return;
    this.show();
    e.preventDefault();
    const s = e.clientX < window.innerWidth / 2 ? this.left : this.right;
    if (s.pointerId !== null) return;
    s.pointerId = e.pointerId;
    s.el.classList.add("is-active");
    this.place(s, e.clientX, e.clientY);
    this.setKnob(s, e.clientX, e.clientY);
    this.lastUse = performance.now();
  }

  private onMove(e: PointerEvent): void {
    for (const s of [this.left, this.right]) {
      if (s.pointerId === e.pointerId) {
        e.preventDefault();
        this.setKnob(s, e.clientX, e.clientY);
        this.lastUse = performance.now();
      }
    }
  }

  private onUp(e: PointerEvent): void {
    if (this.jumpPointer === e.pointerId) {
      this.jumpPointer = null;
      this.jumpBtn.classList.remove("is-down");
    }
    if (this.trickPointer === e.pointerId) {
      this.trickPointer = null;
      this.trickBtn.classList.remove("is-down");
    }
    for (const s of [this.left, this.right]) {
      if (s.pointerId === e.pointerId) {
        s.pointerId = null;
        s.x = s.y = 0;
        s.knob.style.transform = "";
        s.el.classList.remove("is-active");
        this.place(s, s.homeX, s.homeY);
      }
    }
  }

  poll(out: InputFrame, dt: number): void {
    const mv = shapeStick(this.left.x, -this.left.y, movement.analogDeadzone);
    if (mv.x || mv.y) applyAnalogMove(out, mv.x, mv.y);
    const lk = shapeStick(this.right.x, this.right.y, movement.analogDeadzone, camera.stickCurve);
    out.lookYaw += lk.x * camera.stickYawSpeed * dt;
    out.lookPitch += lk.y * camera.stickPitchSpeed * dt * (camera.invertY ? -1 : 1);
    if (this.jumpEdge) out.jumpPressed = true;
    if (this.jumpPointer !== null) out.jumpHeld = true;
    if (this.trickEdge) out.trickPressed = true;
    this.jumpEdge = false;
    this.trickEdge = false;
  }

  dispose(): void {
    this.ac.abort();
    this.root.remove();
  }
}
