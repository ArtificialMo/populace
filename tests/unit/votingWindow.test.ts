import { describe, expect, it } from "vitest";
import { recentSearchWindow } from "../../scripts/cycle/window.ts";

const start = "2026-12-02T15:35:45.318Z";
const ms = Date.parse(start);
const hour = 3_600_000;
describe("X recent search voting window", () => {
  it("allows an open or closed round whose entire history is searchable", () => {
    expect(recentSearchWindow(start, 3, ms + hour).status).toBe("available");
    expect(recentSearchWindow(start, 3, ms + 6 * hour).status).toBe("available");
  });
  it("rejects partial history even while the end time is still legal", () => {
    expect(recentSearchWindow(start, 3, ms + 169 * hour).status).toBe("partial");
  });
  it("rejects a completely expired round including the boundary", () => {
    expect(recentSearchWindow(start, 3, ms + 171 * hour).status).toBe("expired");
    expect(recentSearchWindow(start, 3, Date.parse("2026-12-26T11:01:12Z")).status).toBe("expired");
  });
  it("fails clearly for invalid metadata", () => {
    expect(() => recentSearchWindow("invalid", 3)).toThrow("Invalid published release timestamp");
  });
});
