import { describe, expect, it } from "vitest";
import { buildManifest, listReleases, validateRelease, type Release } from "../../scripts/lib/releases.ts";

describe("release metadata", () => {
  it("every release file is valid and numbered consecutively", () => {
    const all = listReleases();
    expect(all.length).toBeGreaterThan(0);
    all.forEach((r, i) => {
      expect(validateRelease(r)).toEqual([]);
      expect(r.version).toBe(i + 1);
    });
  });
  it("manifest lists newest first and hides withdrawn releases", () => {
    const base = listReleases()[0]!;
    const rs: Release[] = [base, { ...base, version: 2, status: "withdrawn" }, { ...base, version: 3 }];
    const m = buildManifest(rs);
    expect(m.versions.map((v) => v.version)).toEqual([3, 1]);
    expect(m.latest).toBe(3);
    expect(m.versions[1]!.path).toBe("/v/001/");
  });
});
