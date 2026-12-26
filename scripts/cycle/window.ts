/** Recent search can only retrieve replies from the last seven days. */
const RECENT_SEARCH_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Refuse to collect an incomplete historical round. A closed window can be
 * valid as an end_time while its earliest votes are already inaccessible.
 * Never mistake that situation for a quiet round or fall back to newer votes.
 */
export function recentSearchWindow(publishedAt: string, votingHours: number, now = Date.now()) {
  const opens = Date.parse(publishedAt);
  if (!Number.isFinite(opens)) throw new Error("Invalid published release timestamp");
  const closes = opens + votingHours * 3_600_000;
  const floor = now - RECENT_SEARCH_MS;
  const status = closes <= floor ? "expired" : opens < floor ? "partial" : "available";
  return { closes, status } as const;
}
