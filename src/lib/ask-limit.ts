/** Ask DayFlow: a few questions in any rolling three days, so the AI isn't asked without limit. */
export const ASK_LIMIT = 3;
export const ASK_WINDOW_MS = 3 * 24 * 60 * 60 * 1000;

/**
 * How many questions are left, given when the person's recent questions were asked. Once
 * full, the next one opens when the oldest of the last three falls outside the window.
 */
export function allowanceFrom(askedAt: string[], nowMs: number) {
  const recent = askedAt
    .map((t) => Date.parse(t))
    .filter((t) => Number.isFinite(t) && t > nowMs - ASK_WINDOW_MS)
    .sort((a, b) => b - a)
    .slice(0, ASK_LIMIT);
  const left = ASK_LIMIT - recent.length;
  return {
    left,
    resetsAt: left > 0 ? null : new Date(recent[ASK_LIMIT - 1]! + ASK_WINDOW_MS).toISOString(),
  };
}
