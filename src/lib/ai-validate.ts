import { z } from "zod";
import type { Gap, SuggestionDraft } from "@/lib/scheduler";
import { fromMinutes, parseClock, toMinutes } from "@/lib/time";

const AiOut = z.object({
  suggestions: z
    .array(
      z.object({
        start: z.string(),
        minutes: z.coerce.number(),
        category_key: z.string(),
        title: z.string().min(1),
        description: z.string().nullable().optional(),
        reason: z.string().optional(),
      }),
    )
    .default([]),
});

const BUILTIN_CATEGORIES = [
  "study",
  "coding",
  "career",
  "fitness",
  "family",
  "friends",
  "hobbies",
  "rest",
  "personal",
  "meal",
  "commute",
  "other",
] as const;
type Builtin = (typeof BUILTIN_CATEGORIES)[number];

/** Long dashes read oddly in short UI text; swap them for commas. */
const plain = (text: string) => text.replace(/\s*[\u2013\u2014]\s*/g, ", ").trim();

/** Keeps only AI suggestions that fit the proven free slots and the allowed categories. */
export function acceptAiSuggestions(
  raw: unknown,
  date: string,
  gaps: Gap[],
  allowed: Set<string>,
  max: number,
): SuggestionDraft[] {
  const parsed = AiOut.safeParse(raw);
  if (!parsed.success) return [];
  const taken: Gap[] = [];
  const out: SuggestionDraft[] = [];
  for (const s of parsed.data.suggestions) {
    const clock = parseClock(s.start);
    if (!clock || !allowed.has(s.category_key)) continue;
    const start = toMinutes(clock.time);
    const minutes = Math.min(120, Math.max(15, Math.round(s.minutes / 5) * 5));
    const end = start + minutes;
    if (!gaps.some((g) => start >= g.start && end <= g.end)) continue;
    if (taken.some((t) => start < t.end && t.start < end)) continue;
    taken.push({ start, end });
    out.push({
      date,
      title: plain(s.title).slice(0, 64),
      description: s.description?.trim() ? plain(s.description).slice(0, 200) : null,
      category: (BUILTIN_CATEGORIES as readonly string[]).includes(s.category_key)
        ? (s.category_key as Builtin)
        : "personal",
      category_key: s.category_key,
      start_time: fromMinutes(start),
      end_time: fromMinutes(end),
      reason: plain(s.reason ?? "").slice(0, 200) || "It fits the free time you have here.",
      rule_key: `ai-${s.category_key}-${fromMinutes(start)}`,
    });
    if (out.length >= max) break;
  }
  return out;
}
