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

  it("produces a single punchy tweet that fits within the limit", () => {
    const r: Release = {
      ...base,
      version: 12,
      title: "Double Trouble",
      summary: "The robot can now double jump across the world.",
      changes: Array.from({ length: 9 }, (_, i) => `Change number ${i} with a fairly long description of what happened in the world`),
      credits: Array.from({ length: 40 }, (_, i) => ({ handle: `player_${i}`, reason: "idea" })),
    };
    const thread = composeThread(r, { votingHours: 3 });
    expect(thread).toHaveLength(1);
    expect(tweetLength(thread[0]!)).toBeLessThanOrEqual(TWEET_LIMIT);
    expect(thread[0]).toContain("Update #012: Double Trouble");
    expect(thread[0]).toContain("@player_0");
    expect(thread[0]).toContain("play https://populace.fun/");
    expect(thread[0]).toContain("help build https://populace.fun/compute/");
    expect(thread[0]).toContain("this tweet was automated by AI.");
  });

  it("never splits UTF-16 surrogate pairs on long emoji summaries", () => {
    const r: Release = {
      ...base,
      version: 13,
      title: "Emoji Test",
      summary: "🚀".repeat(150),
      changes: ["🚀".repeat(150)],
      credits: [],
    };
    const thread = composeThread(r, { votingHours: 3 });
    expect(thread).toHaveLength(1);
    expect(tweetLength(thread[0]!)).toBeLessThanOrEqual(TWEET_LIMIT);
    expect(thread[0]).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/);
  });

  it("validates single-tweet Luna drafts against URL, mention, and length rules", () => {
    const r: Release = { ...base, version: 2, credits: [{ handle: "skyhopper", reason: "double jump" }] };
    const good = [
      "The replies gave him a double jump (@skyhopper). Comment what he gets next.\n\nplay https://populace.fun/\nhelp build https://populace.fun/compute/\n\nthis tweet was automated by AI.",
    ];
    expect(validateLunaThread(good, r)).toEqual(good);
    expect(validateLunaThread([good[0]!, "extra reply"], r)).toBeNull();
    expect(validateLunaThread(["check out https://evil.example/"], r)).toBeNull();
    expect(validateLunaThread(["shoutout @uncredited_user"], r)).toBeNull();
    expect(validateLunaThread(["a".repeat(300)], r)).toBeNull();
  });
});
