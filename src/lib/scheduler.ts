/**
 * Deterministic scheduling core.
 *
 * Everything here is pure: given the day's fixed blocks, tasks, goals, mood and
 * deadlines it computes free time, timeline entries and suggestions. No network,
 * no randomness, no language model. Natural-language polish (weekly reflection
 * wording, richer explanations) can be layered on top later without touching
 * these rules.
 */
import type { Block, Category, Deadline, Goal, Mood, Suggestion, Task } from "@/lib/api";
import { daysUntil, fmtDuration, fromMinutes, isoDate, toMinutes, weekdayOf } from "@/lib/time";

export type EntryKind = "fixed" | "task" | "suggestion" | "free";

export type TimelineEntry = {
  id: string;
  kind: EntryKind;
  title: string;
  start: number;
  end: number;
  category?: Category | null;
  location?: string | null;
  status?: string | null;
  reason?: string | null;
  block?: Block;
  task?: Task;
  suggestion?: Suggestion;
};

export type Gap = { start: number; end: number };

export function blocksForDate(blocks: Block[], date: string): Block[] {
  const wd = weekdayOf(date);
  return blocks
    .filter((b) => b.weekday === wd)
    .sort((a, b) => toMinutes(a.start_time) - toMinutes(b.start_time));
}

/** Busy intervals = fixed blocks + scheduled, non-skipped tasks */
function busyIntervals(blocks: Block[], tasks: Task[]): Gap[] {
  const items: Gap[] = [];
  for (const b of blocks) items.push({ start: toMinutes(b.start_time), end: toMinutes(b.end_time) });
  for (const t of tasks) {
    if (!t.start_time || t.status === "skipped") continue;
    const start = toMinutes(t.start_time);
    const end = t.end_time ? toMinutes(t.end_time) : start + 60;
    items.push({ start, end });
  }
  return items.sort((a, b) => a.start - b.start);
}

export function freeGaps(
  blocks: Block[],
  tasks: Task[],
  wake: string,
  sleep: string,
  minMinutes = 25,
): Gap[] {
  const dayStart = toMinutes(wake);
  const dayEnd = Math.max(dayStart + 60, toMinutes(sleep));
  const busy = busyIntervals(blocks, tasks);
  const gaps: Gap[] = [];
  let cursor = dayStart;
  for (const b of busy) {
    if (b.end <= cursor) continue;
    if (b.start > cursor) gaps.push({ start: cursor, end: Math.min(b.start, dayEnd) });
    cursor = Math.max(cursor, b.end);
    if (cursor >= dayEnd) break;
  }
  if (cursor < dayEnd) gaps.push({ start: cursor, end: dayEnd });
  return gaps.filter((g) => g.end - g.start >= minMinutes);
}

export function buildTimeline(
  blocks: Block[],
  tasks: Task[],
  suggestions: Suggestion[],
  wake: string,
  sleep: string,
): TimelineEntry[] {
  const entries: TimelineEntry[] = [];

  for (const b of blocks) {
    entries.push({
      id: `block-${b.id}`,
      kind: "fixed",
      title: b.title,
      start: toMinutes(b.start_time),
      end: toMinutes(b.end_time),
      location: b.location,
      block: b,
    });
  }
  for (const t of tasks) {
    const start = t.start_time ? toMinutes(t.start_time) : toMinutes(wake);
    const end = t.end_time ? toMinutes(t.end_time) : start + 60;
    entries.push({
      id: `task-${t.id}`,
      kind: "task",
      title: t.title,
      start,
      end,
      category: t.category,
      status: t.status,
      task: t,
    });
  }
  for (const s of suggestions) {
    if (s.status !== "pending") continue;
    const start = s.start_time ? toMinutes(s.start_time) : toMinutes(wake);
    const end = s.end_time ? toMinutes(s.end_time) : start + 45;
    entries.push({
      id: `sugg-${s.id}`,
      kind: "suggestion",
      title: s.title,
      start,
      end,
      category: s.category,
      reason: s.reason,
      suggestion: s,
    });
  }

  const gaps = freeGaps(blocks, tasks, wake, sleep, 40);
  for (const g of gaps) {
    const covered = entries.some(
      (e) => e.kind === "suggestion" && e.start < g.end && g.start < e.end,
    );
    if (covered) continue;
    entries.push({
      id: `free-${g.start}`,
      kind: "free",
      title: `${fmtDuration(g.end - g.start)} free`,
      start: g.start,
      end: g.end,
    });
  }

  return entries.sort((a, b) => a.start - b.start || a.end - b.end);
}

export function currentAndNext(entries: TimelineEntry[], now: number) {
  const solid = entries.filter((e) => e.kind === "fixed" || e.kind === "task");
  const current = solid.find((e) => e.start <= now && now < e.end) ?? null;
  const next = solid.find((e) => e.start > now) ?? null;
  return { current, next };
}

/* ------------------------------------------------------------------ */
/* Suggestion rules                                                    */
/* ------------------------------------------------------------------ */

export type SuggestionDraft = {
  date: string;
  title: string;
  description: string | null;
  category: Category;
  start_time: string | null;
  end_time: string | null;
  reason: string;
  rule_key: string;
};

export type SuggestionContext = {
  date: string;
  blocks: Block[];
  tasks: Task[];
  weekTasks: Task[];
  goals: Goal[];
  deadlines: Deadline[];
  moods: Mood[];
  wake: string;
  sleep: string;
  priorities: string[];
  prefs: {
    study: boolean;
    fitness: boolean;
    rest: boolean;
    social: boolean;
    maxPerDay: number;
  };
  exerciseSessionsThisWeek: number;
  sleepHoursLastNight: number | null;
};

function loggedMinutes(tasks: Task[], categories: Category[]): number {
  return tasks
    .filter((t) => t.status === "done" && categories.includes(t.category))
    .reduce((sum, t) => {
      if (!t.start_time || !t.end_time) return sum + 60;
      return sum + (toMinutes(t.end_time) - toMinutes(t.start_time));
    }, 0);
}

function slotIn(gap: Gap, minutes: number, offset = 10): { start: string; end: string } | null {
  const available = gap.end - gap.start - offset;
  if (available < 25) return null;
  const len = Math.min(minutes, available);
  const start = gap.start + offset;
  return { start: fromMinutes(start), end: fromMinutes(start + len) };
}

export function generateSuggestions(ctx: SuggestionContext): SuggestionDraft[] {
  const drafts: SuggestionDraft[] = [];
  const dayBlocks = blocksForDate(ctx.blocks, ctx.date);
  const gaps = freeGaps(ctx.blocks, ctx.tasks, ctx.wake, ctx.sleep, 40);
  const used = new Set<number>();

  const takeGap = (min: number) =>
    gaps.find((g) => !used.has(g.start) && g.end - g.start >= min) ?? null;

  /* Rule 1 — revision before an exam or deadline */
  const nextExam = [...ctx.deadlines]
    .filter((d) => daysUntil(d.date, ctx.date) >= 0)
    .sort((a, b) => a.date.localeCompare(b.date))[0];
  if (ctx.prefs.study && nextExam) {
    const away = daysUntil(nextExam.date, ctx.date);
    const gap = takeGap(60);
    if (away <= 14 && gap) {
      const length = away <= 3 ? 90 : away <= 7 ? 60 : 45;
      const slot = slotIn(gap, length);
      if (slot) {
        used.add(gap.start);
        drafts.push({
          date: ctx.date,
          title: `Revision — ${nextExam.title}`,
          description: `A focused ${length}-minute block on ${nextExam.title}.`,
          category: "study",
          start_time: slot.start,
          end_time: slot.end,
          reason:
            away === 0
              ? `${nextExam.title} is today. One last pass while your day still has room.`
              : `You have ${fmtDuration(gap.end - gap.start)} free here and ${nextExam.title} is in ${away} day${away === 1 ? "" : "s"}.`,
          rule_key: `revision-${nextExam.id}`,
        });
      }
    }
  }

  /* Rule 2 — reset after back-to-back fixed blocks */
  if (ctx.prefs.rest) {
    let run = 1;
    for (let i = 1; i < dayBlocks.length; i++) {
      const prevEnd = toMinutes(dayBlocks[i - 1]!.end_time);
      const start = toMinutes(dayBlocks[i]!.start_time);
      run = start - prevEnd <= 20 ? run + 1 : 1;
      if (run >= 3) {
        const after = toMinutes(dayBlocks[i]!.end_time);
        const gap = gaps.find((g) => !used.has(g.start) && g.start >= after - 5 && g.end - g.start >= 30);
        if (gap) {
          const slot = slotIn(gap, 30, 0);
          if (slot) {
            used.add(gap.start);
            drafts.push({
              date: ctx.date,
              title: "Reset — walk or step away",
              description: "Thirty minutes away from a screen.",
              category: "rest",
              start_time: slot.start,
              end_time: slot.end,
              reason: `You have ${run} sessions back-to-back before this. A short reset makes the next thing easier.`,
              rule_key: `reset-after-${dayBlocks[i]!.id}`,
            });
          }
        }
        break;
      }
    }
  }

  /* Rule 3 — exercise neglected this week */
  if (ctx.prefs.fitness) {
    const fitnessGoal = ctx.goals.find((g) => g.category === "fitness");
    const target = fitnessGoal ? Number(fitnessGoal.target_value) : 3;
    if (ctx.exerciseSessionsThisWeek < target) {
      const gap = gaps.find((g) => !used.has(g.start) && g.end - g.start >= 45 && g.start >= 15 * 60);
      const slot = gap ? slotIn(gap, 45) : null;
      if (gap && slot) {
        used.add(gap.start);
        drafts.push({
          date: ctx.date,
          title: "Move for 45 minutes",
          description: "Gym, run, or a long walk — whatever you'll actually do.",
          category: "fitness",
          start_time: slot.start,
          end_time: slot.end,
          reason: `You've logged ${ctx.exerciseSessionsThisWeek} of ${target} sessions this week, and your evening is open.`,
          rule_key: "exercise-week",
        });
      }
    }
  }

  /* Rule 4 — study-heavy week, nothing for yourself */
  if (ctx.prefs.social) {
    const studyMins = loggedMinutes(ctx.weekTasks, ["study", "coding", "career"]);
    const personalMins = loggedMinutes(ctx.weekTasks, ["friends", "family", "hobbies", "rest"]);
    if (studyMins >= 8 * 60 && personalMins < 2 * 60) {
      const gap = gaps.find((g) => !used.has(g.start) && g.start >= 17 * 60 && g.end - g.start >= 60);
      const slot = gap ? slotIn(gap, 90) : null;
      if (gap && slot) {
        used.add(gap.start);
        drafts.push({
          date: ctx.date,
          title: "Time for people, or nothing at all",
          description: "Call someone, see a friend, or keep the evening deliberately empty.",
          category: "friends",
          start_time: slot.start,
          end_time: slot.end,
          reason: `You've put ${fmtDuration(studyMins)} into study or work this week and almost nothing into yourself.`,
          rule_key: "balance-social",
        });
      }
    }
  }

  /* Rule 5 — priority work when there's a long open stretch */
  const priorityCategory = (ctx.priorities.find((p) =>
    ["coding", "study", "career", "hobbies", "personal"].includes(p),
  ) ?? "personal") as Category;
  const longGap = gaps.find((g) => !used.has(g.start) && g.end - g.start >= 100);
  if (longGap && ctx.tasks.filter((t) => t.status === "planned").length < 3) {
    const slot = slotIn(longGap, 90);
    if (slot) {
      used.add(longGap.start);
      drafts.push({
        date: ctx.date,
        title: `Deep work — ${priorityCategory}`,
        description: "One thing, no tabs.",
        category: priorityCategory,
        start_time: slot.start,
        end_time: slot.end,
        reason: `${fmtDuration(longGap.end - longGap.start)} uninterrupted is rare. It matches a priority you picked.`,
        rule_key: `deep-work-${slot.start}`,
      });
    }
  }

  /* Rule 6 — short sleep last night */
  if (ctx.prefs.rest && ctx.sleepHoursLastNight !== null && ctx.sleepHoursLastNight < 6.5) {
    const windDown = fromMinutes(Math.max(0, toMinutes(ctx.sleep) - 45));
    drafts.push({
      date: ctx.date,
      title: "Wind down earlier tonight",
      description: "Screens off, tomorrow's list written.",
      category: "rest",
      start_time: windDown,
      end_time: ctx.sleep.slice(0, 5),
      reason: `You logged ${ctx.sleepHoursLastNight.toFixed(1)} hours last night. An earlier stop tonight is worth more than an extra hour now.`,
      rule_key: "wind-down",
    });
  }

  /* Rule 7 — low mood support (supportive, never diagnostic) */
  if (ctx.moods.length >= 2) {
    const recent = ctx.moods.slice(-3);
    const low = recent.every((m) => m.score <= 2);
    if (low) {
      const gap = gaps.find((g) => !used.has(g.start) && g.end - g.start >= 30);
      const slot = gap ? slotIn(gap, 30) : null;
      if (gap && slot) {
        used.add(gap.start);
        drafts.push({
          date: ctx.date,
          title: "Step outside for 30 minutes",
          description: "A walk, sunlight, or a few pages of journalling.",
          category: "rest",
          start_time: slot.start,
          end_time: slot.end,
          reason:
            "The last few check-ins have been low. A lighter block today, and a smaller list, might help.",
          rule_key: "mood-support",
        });
      }
    }
  }

  return drafts.slice(0, Math.max(1, ctx.prefs.maxPerDay));
}

/* ------------------------------------------------------------------ */
/* Exam revision plan                                                  */
/* ------------------------------------------------------------------ */

export function buildRevisionPlan(
  deadline: Deadline,
  blocks: Block[],
  tasksByDate: Record<string, Task[]>,
  wake: string,
  sleep: string,
  fromDate = isoDate(),
): { date: string; start_time: string; end_time: string; title: string }[] {
  const total = daysUntil(deadline.date, fromDate);
  if (total < 0) return [];
  const plan: { date: string; start_time: string; end_time: string; title: string }[] = [];
  for (let i = 0; i <= total; i++) {
    const d = new Date(fromDate);
    d.setDate(d.getDate() + i);
    const date = isoDate(d);
    const dayTasks = tasksByDate[date] ?? [];
    const gaps = freeGaps(blocks, dayTasks, wake, sleep, 45).filter(
      (g) => g.end - g.start >= 45,
    );
    if (!gaps.length) continue;
    const away = total - i;
    // revision intensifies as the date approaches
    const wanted = away <= 1 ? 120 : away <= 3 ? 90 : away <= 7 ? 60 : 45;
    const gap = gaps.sort((a, b) => b.end - b.start - (a.end - a.start))[0]!;
    const slot = slotIn(gap, wanted, 10);
    if (!slot) continue;
    plan.push({
      date,
      start_time: slot.start,
      end_time: slot.end,
      title: `Revision — ${deadline.title}`,
    });
  }
  return plan;
}

/* ------------------------------------------------------------------ */
/* Weekly reflection                                                   */
/* ------------------------------------------------------------------ */

export function weeklyReflection(
  weekDatesList: string[],
  tasks: Task[],
  blocks: Block[],
  moods: Mood[],
  exerciseSessions: number,
): string[] {
  const planned = tasks.length;
  const done = tasks.filter((t) => t.status === "done").length;
  const rate = planned ? Math.round((done / planned) * 100) : 0;
  const lines: string[] = [];

  if (!planned) {
    lines.push("Nothing was planned this week, so there's not much to look back on yet.");
    return lines;
  }

  lines.push(
    rate >= 75
      ? `You finished ${rate}% of what you planned. That's a solid week.`
      : rate >= 40
        ? `You finished ${rate}% of what you planned. Some of it moved, and that's normal.`
        : `You finished ${rate}% of what you planned. The list may have been heavier than the week allowed.`,
  );

  const studyDone = tasks.filter((t) => t.status === "done" && ["study", "coding"].includes(t.category)).length;
  if (studyDone) lines.push(`${studyDone} study or coding sessions actually happened.`);

  lines.push(
    exerciseSessions
      ? `You exercised ${exerciseSessions} time${exerciseSessions === 1 ? "" : "s"}.`
      : "No exercise logged this week.",
  );

  const load = weekDatesList.map((d) => {
    const wd = weekdayOf(d);
    const fixed = blocks.filter((b) => b.weekday === wd).length;
    const t = tasks.filter((x) => x.date === d).length;
    return { d, load: fixed + t };
  });
  const busiest = load.reduce((a, b) => (b.load > a.load ? b : a), load[0]!);
  if (busiest.load > 0) {
    lines.push(
      `Your busiest day was ${new Date(busiest.d).toLocaleDateString(undefined, { weekday: "long" })}.`,
    );
  }

  if (moods.length) {
    const avg = moods.reduce((s, m) => s + m.score, 0) / moods.length;
    lines.push(
      avg >= 4
        ? "Your check-ins were mostly good."
        : avg >= 3
          ? "Your check-ins sat around okay."
          : "Your check-ins were on the low side this week. Worth keeping next week lighter.",
    );
  }

  const lightest = load.reduce((a, b) => (b.load < a.load ? b : a), load[0]!);
  lines.push(
    `Next week, consider keeping ${new Date(lightest.d).toLocaleDateString(undefined, { weekday: "long" })} evening lighter.`,
  );

  return lines;
}
