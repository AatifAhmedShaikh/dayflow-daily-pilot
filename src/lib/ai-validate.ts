import { z } from "zod";
import { taskSpan, type Gap, type SuggestionDraft } from "@/lib/scheduler";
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

const PlanOut = z.object({
  answer: z.string().default(""),
  add: z
    .array(
      z.object({
        title: z.string(),
        date: z.string(),
        start: z.string().nullable().optional(),
        minutes: z.coerce.number().optional(),
        category_key: z.string().optional(),
      }),
    )
    .default([]),
  move: z
    .array(
      z.object({
        task_id: z.string(),
        date: z.string(),
        start: z.string().nullable().optional(),
      }),
    )
    .default([]),
});

export type PlanAdd = {
  title: string;
  date: string;
  start: string | null;
  end: string | null;
  category_key: string;
};
export type PlanMove = PlanAdd & {
  id: string;
  was: { date: string; start: string | null; end: string | null };
};
type PlanTask = {
  id: string;
  title: string;
  date: string;
  start_time: string | null;
  end_time: string | null;
  status: string;
  category_key: string | null;
  category: string;
};

/**
 * Keeps only the changes an assistant proposed that really fit: dates in range, known
 * open tasks, timed items inside waking hours, after now today, and clear of fixed
 * commitments, other tasks and each other.
 */
export function acceptPlanChanges(
  raw: unknown,
  ctx: {
    today: string;
    /** last date anything may land on */
    until: string;
    now: number | null;
    wake: string;
    sleep: string;
    /** fixed classes and calendar events, per date */
    fixed: Record<string, Gap[]>;
    tasks: PlanTask[];
    allowed: Set<string>;
  },
): { answer: string; add: PlanAdd[]; move: PlanMove[]; dropped: number } {
  const parsed = PlanOut.safeParse(raw);
  if (!parsed.success) return { answer: "", add: [], move: [], dropped: 0 };
  const dayStart = toMinutes(ctx.wake);
  const dayEnd = Math.max(dayStart + 60, toMinutes(ctx.sleep));
  const span = taskSpan;
  const taken: Record<string, (Gap & { id?: string })[]> = {};
  const busy = (date: string) =>
    (taken[date] ??= [
      ...(ctx.fixed[date] ?? []),
      ...ctx.tasks.flatMap((t) => {
        const s = t.date === date && t.status !== "skipped" ? span(t) : null;
        return s ? [{ ...s, id: t.id }] : [];
      }),
    ]);
  const okDate = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= ctx.today && d <= ctx.until;
  /** a free spot for start..start+minutes on date, ignoring the task being moved */
  const place = (date: string, start: string, minutes: number, self?: string) => {
    const clock = parseClock(start);
    if (!clock) return null;
    const from = toMinutes(clock.time);
    const to = from + minutes;
    const earliest =
      date === ctx.today && ctx.now !== null ? Math.max(dayStart, ctx.now) : dayStart;
    if (from < earliest || to > dayEnd) return null;
    if (busy(date).some((b) => (!self || b.id !== self) && from < b.end && b.start < to))
      return null;
    return { start: from, end: to };
  };
  const out = {
    answer: plain(parsed.data.answer).slice(0, 1200),
    add: [] as PlanAdd[],
    move: [] as PlanMove[],
    dropped: 0,
  };

  const seen = new Set<string>();
  for (const m of parsed.data.move.slice(0, 20)) {
    const t = ctx.tasks.find((x) => x.id === m.task_id && x.status === "planned");
    if (!t || seen.has(t.id) || !okDate(m.date)) {
      out.dropped++;
      continue;
    }
    const own = span(t);
    const minutes = own ? Math.max(10, own.end - own.start) : 60;
    // no time given: keep its time if that's free on the new day, else any time that day
    const wanted = m.start ?? t.start_time?.slice(0, 5);
    const slot = wanted ? place(m.date, wanted, minutes, t.id) : null;
    if (m.start && !slot) {
      out.dropped++;
      continue;
    }
    if (
      m.date === t.date &&
      (slot ? fromMinutes(slot.start) : null) === (t.start_time?.slice(0, 5) ?? null)
    )
      continue;
    seen.add(t.id);
    // the old spot is free again, the new one is taken
    if (own) taken[t.date] = busy(t.date).filter((b) => b.id !== t.id);
    if (slot) busy(m.date).push({ ...slot, id: t.id });
    out.move.push({
      id: t.id,
      title: t.title,
      date: m.date,
      start: slot ? fromMinutes(slot.start) : null,
      end: slot ? fromMinutes(slot.end) : null,
      category_key: t.category_key ?? t.category,
      was: {
        date: t.date,
        start: t.start_time?.slice(0, 5) ?? null,
        end: t.end_time?.slice(0, 5) ?? null,
      },
    });
  }

  for (const a of parsed.data.add.slice(0, 8)) {
    const title = plain(a.title).slice(0, 120);
    const key = a.category_key && ctx.allowed.has(a.category_key) ? a.category_key : "personal";
    const minutes = Math.min(240, Math.max(10, Math.round((a.minutes ?? 60) / 5) * 5));
    const slot = a.start ? place(a.date, a.start, minutes) : null;
    if (!title || !okDate(a.date) || (a.start && !slot)) {
      out.dropped++;
      continue;
    }
    if (slot) busy(a.date).push(slot);
    out.add.push({
      title,
      date: a.date,
      start: slot ? fromMinutes(slot.start) : null,
      end: slot ? fromMinutes(slot.end) : null,
      category_key: key,
    });
  }
  return out;
}
