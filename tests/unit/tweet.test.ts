import { describe, expect, it } from "vitest";
import { composeThread, tweetLength, TWEET_LIMIT } from "../../scripts/cycle/tweet-lib.ts";
import { validateLunaThread } from "../../scripts/cycle/luna-tweet.ts";
import { listReleases, type Release } from "../../scripts/lib/releases.ts";

const base = listReleases()[0]!;

describe("tweet composition", () => {
  it("counts URLs as 23 characters and wide characters as 2", () => {
    expect(tweetLength("https://example.com/a/very/long/path/that/is/long")).toBe(23);
    expect(tweetLength("日本")).toBe(4);
    expect(tweetLength("abc")).toBe(3);
  });

  it("produces a thread where every post fits", () => {
    const r: Release = {
      ...base,
      version: 12,
      title: "Double Trouble",
      changes: Array.from({ length: 9 }, (_, i) => `Change number ${i} with a fairly long description of what happened in the world`),
      credits: Array.from({ length: 40 }, (_, i) => ({ handle: `player_${i}`, reason: "idea" })),
    };
    const thread = composeThread(r, { votingHours: 12 });
    expect(thread.length).toBeGreaterThan(3);
    for (const t of thread) expect(tweetLength(t)).toBeLessThanOrEqual(TWEET_LIMIT);
    expect(thread[0]).toContain("Post #012: Double Trouble");
    expect(thread.join(" ")).toContain("@player_39");
    expect(thread[1]).toContain("contributor link in bio");
    expect(thread.at(-1)).toContain("past versions");
  });

  it("never splits UTF-16 surrogate pairs or emits an orphan header tweet", () => {
    const r: Release = {
      ...base,
      version: 13,
      title: "Emoji Test",
      changes: ["🚀".repeat(150)],
      credits: [],
    };
    const thread = composeThread(r, { votingHours: 12 });
    for (const t of thread) {
      expect(tweetLength(t)).toBeLessThanOrEqual(TWEET_LIMIT);
      expect(t).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/);
      expect(t.trim()).not.toBe("What changed:");
    }
  });

  it("validates Luna-drafted threads against URL, mention, and length rules", () => {
    const r: Release = { ...base, version: 2, credits: [{ handle: "skyhopper", reason: "double jump" }] };
    const good = [
      "the replies gave the robot a double jump!!!\n\nplay https://populace.fun/\nhelp build https://populace.fun/compute/\n\nthis tweet was also written by AI.",
      "every version stays playable. shoutout @skyhopper for this one. https://populace.fun/compute/",
    ];
    expect(validateLunaThread(good, r)).toEqual(good);
    expect(validateLunaThread([good[0]!, "check out https://evil.example/"], r)).toBeNull();
    expect(validateLunaThread([good[0]!, "shoutout @uncredited_user"], r)).toBeNull();
    expect(validateLunaThread(["a".repeat(300), good[1]!], r)).toBeNull();
  });
});
