import { describe, expect, it } from "vitest";
import { applyAnalogMove } from "../../src/input/analog.ts";
import { InputManager } from "../../src/input/inputManager.ts";
import { ScriptedSource } from "../../src/input/scripted.ts";
import { emptyInput } from "../../src/input/types.ts";
import { movement } from "../../src/config/tuning.ts";

describe("analog stick mapping", () => {
  it("inner zone walks with variable speed, outer ring runs", () => {
    const half = emptyInput();
    applyAnalogMove(half, 0, movement.analogWalkZone / 2);
    expect(half.moveY).toBeCloseTo(0.5);
    expect(half.sprint).toBe(0);
    const full = emptyInput();
    applyAnalogMove(full, 0, 1);
    expect(full.moveY).toBeCloseTo(1);
    expect(full.sprint).toBeCloseTo(1);
  });
});

describe("InputManager", () => {
  it("latches jump presses until a simulation tick consumes them", () => {
    const script = new ScriptedSource([{ t: 0.01, jump: true }, { t: 1 }]);
    const m = new InputManager([script]);
    expect(m.update(0.005).jumpPressed).toBe(true);
    expect(m.update(0.02).jumpPressed).toBe(true); // still latched: no tick ran yet
    m.consumeJump();
    expect(m.update(0.02).jumpPressed).toBe(false);
  });
  it("clamps combined movement to unit length", () => {
    const m = new InputManager([new ScriptedSource([{ t: 1, moveX: 1, moveY: 1 }]), new ScriptedSource([{ t: 1, moveX: 1 }])]);
    const f = m.update(0.016);
    expect(Math.hypot(f.moveX, f.moveY)).toBeCloseTo(1);
  });
});
