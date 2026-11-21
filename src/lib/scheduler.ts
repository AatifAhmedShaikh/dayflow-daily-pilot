/**
 * Deterministic scheduling core.
 *
 * Everything here is pure: given the day's fixed blocks, tasks, goals, mood and
 * deadlines it computes free time, timeline entries, suggestions and study plans.
 * No network, no randomness. The AI layer (suggestions.functions.ts) only picks
 * from and words what this module proves is free.
 */
import type { Block, Category, Deadline, Goal, Mood, Suggestion, Task } from "@/lib/api";
import type { BalanceRow } from "@/lib/balance";
import type { MoodReport } from "@/lib/mood";
import { categoryGroup } from "@/lib/planner-rules";
import {
  WEEKDAY_FULL,
  addDays,
  daysUntil,
  fmtDuration,
  fromMinutes,
  toMinutes,
  weekdayOf,
} from "@/lib/time";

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
  /** a task with no time set: listed first, never "now" or "past" */
  anytime?: boolean;
};

export type Gap = { start: number; end: number };

/**
 * A fixed time that doesn't repeat every week: every other week, or a shift pattern such
 * as two days on and two off. `every` days make one cycle, the first `on` of them are on,
 * counting from `from`. `anyDay` means the weekday doesn't matter (shifts).
 */
export type Rotation = { every: number; on: number; from: string; anyDay: boolean };

export function readRotation(raw: unknown): Rotation | null {
  const r = (raw && typeof raw === "object" ? raw : null) as Partial<Rotation> | null;
  if (!r || typeof r.from !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(r.from)) return null;
  const every = Number(r.every);
  const on = Number(r.on);
  if (!Number.isInteger(every) || every < 2 || every > 56) return null;
  if (!Number.isInteger(on) || on < 1 || on >= every) return null;
  return { every, on, from: r.from, anyDay: r.anyDay === true };
}

/**
 * Is this fixed block on this date? Inside its term, when it has one, then by weekday or
 * rotation. The database has the same rule (block_on, migrations 0019 and 0023).
 */
export function blockOn(
  b: Pick<Block, "weekday" | "rotation"> & { starts_on?: string | null; ends_on?: string | null },
  date: string,
): boolean {
  if ((b.starts_on && date < b.starts_on) || (b.ends_on && date > b.ends_on)) return false;
  const r = readRotation(b.rotation);
  const sameDay = b.weekday === weekdayOf(date);
  if (!r) return sameDay;
  const d = daysUntil(date, r.from);
  return d >= 0 && d % r.every < r.on && (r.anyDay || sameDay);
}

/** "Every other week", "2 days on, 2 off", or null for every week. */
export function rotationLabel(raw: unknown): string | null {
  const r = readRotation(raw);
  if (!r) return null;
  if (!r.anyDay && r.every === 14 && r.on === 7) return "Every other week";
  if (r.anyDay) return `${r.on} ${r.on === 1 ? "day" : "days"} on, ${r.every - r.on} off`;
  return `${r.on} of every ${r.every} days`;
}

export function blocksForDate(blocks: Block[], date: string, shift = 0): Block[] {
  const on = (d: string) => blocks.filter((b) => blockOn(b, d));
  if (!shift) return on(date).sort((a, b) => toMinutes(a.start_time) - toMinutes(b.start_time));
  // away from home: each fixed time moved by the time difference, so a late class at home
  // can land on this morning here and an early one on the evening before
  const out: Block[] = [];
  for (const [d, dayOffset] of [
    [addDays(date, -1), -1440],
    [date, 0],
    [addDays(date, 1), 1440],
  ] as const) {
    for (const b of on(d)) {
      const start = toMinutes(b.start_time) + shift + dayOffset;
      const end = toMinutes(b.end_time) + shift + dayOffset;
      if (end <= 0 || start >= 1440) continue;
      out.push({
        ...b,
        start_time: fromMinutes(Math.max(0, start)),
        end_time: fromMinutes(Math.min(1439, end)),
      });
    }
  }
  return out.sort((a, b) => toMinutes(a.start_time) - toMinutes(b.start_time));
}

export function taskSpan(t: Pick<Task, "start_time" | "end_time">): Gap | null {
  if (!t.start_time) return null;
  const start = toMinutes(t.start_time);
  const end = t.end_time ? toMinutes(t.end_time) : start + 60;
  return { start, end: end > start ? end : start + 60 };
}

/** Busy intervals = fixed blocks + scheduled, non-skipped tasks + anything extra */
function busyIntervals(blocks: Block[], tasks: Task[], extra: Gap[] = []): Gap[] {
  const items: Gap[] = [...extra];
  for (const b of blocks)
    items.push({ start: toMinutes(b.start_time), end: toMinutes(b.end_time) });
  for (const t of tasks) {
    const span = t.status === "skipped" ? null : taskSpan(t);
    if (span) items.push(span);
  }
  return items.sort((a, b) => a.start - b.start);
}

// a task with no time and no length of its own: what similar tasks usually take, else this
const ANYTIME_GUESS = 30;

/** How long a task will take: its time, then its own estimate, then what's usual for its kind. */
export function taskLength(
  t: Pick<Task, "start_time" | "end_time"> & { estimate_minutes?: number | null },
  usual?: number | null,
): number {
  const span = taskSpan(t);
  if (span) return span.end - span.start;
  return t.estimate_minutes ?? usual ?? ANYTIME_GUESS;
}

/**
 * Whether the rest of a day holds more than fits: minutes still planned against minutes
 * not taken by fixed commitments. `movable` is the flexible work (no set time, not tied to
 * a deadline), least important first, just enough to bring the day back within its hours.
 */
export function dayLoad(
  blocks: Block[],
  tasks: Task[],
  wake: string,
  sleep: string,
  after: number | null = null,
  /** how much of the free time is realistic: less on a low-energy day */
  capacity = 1,
  /** typical minutes for a kind of task, learned from what's been finished */
  usual: (t: Task) => number | null = () => null,
) {
  const from = Math.max(toMinutes(wake), after ?? 0);
  const to = Math.max(toMinutes(wake) + 60, toMinutes(sleep));
  const free = Math.round(
    capacity *
      freeGaps(blocks, [], wake, sleep, 1, { after }).reduce((sum, g) => sum + g.end - g.start, 0),
  );
  const open = tasks.filter((t) => t.status === "planned" && !t.started_at);
  let need = 0;
  for (const t of open) {
    const span = taskSpan(t);
    need += span
      ? Math.max(0, Math.min(span.end, to) - Math.max(span.start, from))
      : taskLength(t, usual(t));
  }
  const over = need - free;
  const movable: Task[] = [];
  let freed = 0;
  for (const t of open
    .filter((t) => !t.start_time && !t.deadline_id)
    .sort((a, b) => b.priority - a.priority)) {
    if (freed >= over) break;
    movable.push(t);
    freed += taskLength(t, usual(t));
  }
  return { need, free, over, movable };
}

/** `blocks` must already be the blocks for that one day (see blocksForDate). */
export function freeGaps(
  blocks: Block[],
  tasks: Task[],
  wake: string,
  sleep: string,
  minMinutes = 25,
  opts: { busy?: Gap[]; after?: number | null } = {},
): Gap[] {
  const dayStart = Math.max(toMinutes(wake), opts.after ?? 0);
  const dayEnd = Math.max(toMinutes(wake) + 60, toMinutes(sleep));
  const busy = busyIntervals(blocks, tasks, opts.busy);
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

/** First stretch of `minutes` free after `after` (minute of day), with a short buffer. */
export function nextFreeSlot(
  dayBlocks: Block[],
  tasks: Task[],
  wake: string,
  sleep: string,
  minutes: number,
  after: number | null,
  busy: Gap[] = [],
): { start: string; end: string } | null {
  const gap = freeGaps(dayBlocks, tasks, wake, sleep, minutes + 5, { busy, after }).find(
    (g) => g.end - g.start >= minutes + 5,
  );
  return gap
    ? { start: fromMinutes(gap.start + 5), end: fromMinutes(gap.start + 5 + minutes) }
    : null;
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
    const span = taskSpan(t) ?? { start: toMinutes(wake), end: toMinutes(wake) + 60 };
    entries.push({
      id: `task-${t.id}`,
      kind: "task",
      title: t.title,
      ...span,
      anytime: !t.start_time,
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

  // free time is what's left around suggestions too, so one suggestion doesn't hide a whole afternoon
  const suggested = entries.filter((e) => e.kind === "suggestion");
  for (const g of freeGaps(blocks, tasks, wake, sleep, 40, { busy: suggested })) {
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
  // finished or skipped tasks aren't "on" any more
  const solid = entries.filter(
    (e) =>
      e.kind === "fixed" ||
      (e.kind === "task" && !e.anytime && e.status !== "done" && e.status !== "skipped"),
  );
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
  category_key: string;
  start_time: string | null;
  end_time: string | null;
  reason: string;
  rule_key: string;
};

export type SuggestionPrefs = {
  study: boolean;
  fitness: boolean;
  rest: boolean;
  social: boolean;
  maxPerDay: number;
};

export type SuggestionContext = {
  date: string;
  /** minute of day; only set when planning today */
  now: number | null;
  blocks: Block[];
  tasks: Task[];
  weekTasks: Task[];
  goals: Goal[];
  deadlines: Deadline[];
  moods: Mood[];
  wake: string;
  sleep: string;
  priorities: string[];
  prefs: SuggestionPrefs;
  exerciseSessionsThisWeek: number;
  sleepHoursLastNight: number | null;
  balance?: BalanceRow[];
  mood?: MoodReport;
  /** intervals already taken by pending suggestions */
  busy?: Gap[];
  categoryName?: (key: string) => string;
};

/** Whether the person's suggestion settings allow this category at all. */
export function allowedByPrefs(key: string, prefs: SuggestionPrefs): boolean {
  const group = categoryGroup(key);
  if (group === "work") return prefs.study;
  if (group === "body") return prefs.fitness;
  if (group === "people") return prefs.social;
  if (group === "rest") return prefs.rest;
  return true;
}

function loggedMinutes(tasks: Task[], groups: string[]): number {
  return tasks
    .filter(
      (t) => t.status === "done" && groups.includes(categoryGroup(t.category_key ?? t.category)),
    )
    .reduce((sum, t) => {
      if (t.started_at) return sum + t.elapsed_seconds / 60;
      const span = taskSpan(t);
      return sum + (span ? span.end - span.start : 60);
    }, 0);
}

function slotIn(gap: Gap, minutes: number, offset = 10): { start: string; end: string } | null {
  const available = gap.end - gap.start - offset;
  if (available < 25) return null;
  const len = Math.min(minutes, available);
  const start = gap.start + offset;
  return { start: fromMinutes(start), end: fromMinutes(start + len) };
}

const BUILTIN_CATEGORIES: Category[] = [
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
];
const asCategory = (key: string): Category =>
  BUILTIN_CATEGORIES.includes(key as Category) ? (key as Category) : "personal";

export function generateSuggestions(ctx: SuggestionContext): SuggestionDraft[] {
  const drafts: SuggestionDraft[] = [];
  const dayBlocks = blocksForDate(ctx.blocks, ctx.date);
  const after = ctx.now === null ? null : ctx.now + 5;
  const gaps = freeGaps(dayBlocks, ctx.tasks, ctx.wake, ctx.sleep, 40, {
    busy: ctx.busy ?? [],
    after,
  });
  const used = new Set<number>();
  const name = ctx.categoryName ?? ((k: string) => k);
  const lighten = ctx.mood?.lighten ?? false;
  const prefs = {
    ...ctx.prefs,
    maxPerDay: lighten ? Math.min(ctx.prefs.maxPerDay, 3) : ctx.prefs.maxPerDay,
  };

  const push = (
    gap: Gap,
    slot: { start: string; end: string },
    d: Omit<SuggestionDraft, "date" | "start_time" | "end_time" | "category">,
  ) => {
    used.add(gap.start);
    drafts.push({
      ...d,
      date: ctx.date,
      category: asCategory(d.category_key),
      start_time: slot.start,
      end_time: slot.end,
    });
  };

  /* Rule 1: revision before an exam that has no plan covering today */
  const nextExam = [...ctx.deadlines]
    .filter(
      (d) => daysUntil(d.date, ctx.date) >= 0 && !ctx.tasks.some((t) => t.deadline_id === d.id),
    )
    .sort((a, b) => a.date.localeCompare(b.date))[0];
  if (prefs.study && nextExam) {
    const away = daysUntil(nextExam.date, ctx.date);
    const gap = gaps.find((g) => !used.has(g.start) && g.end - g.start >= 60);
    if (away <= 14 && gap) {
      const length = away <= 3 ? 90 : away <= 7 ? 60 : 45;
      const slot = slotIn(gap, lighten ? Math.min(length, 60) : length);
      if (slot) {
        push(gap, slot, {
          title: `Revision: ${nextExam.title}`,
          description: `A focused block on ${nextExam.title}.`,
          category_key: "study",
          reason:
            away === 0
              ? `${nextExam.title} is today. One last pass while your day still has room.`
              : `You have ${fmtDuration(gap.end - gap.start)} free here and ${nextExam.title} is in ${away} day${away === 1 ? "" : "s"}.`,
          rule_key: `revision-${nextExam.id}`,
        });
      }
    }
  }

  /* Rule 2: reset after back-to-back fixed blocks */
  if (prefs.rest) {
    let run = 1;
    for (let i = 1; i < dayBlocks.length; i++) {
      const prevEnd = toMinutes(dayBlocks[i - 1]!.end_time);
      const start = toMinutes(dayBlocks[i]!.start_time);
      run = start - prevEnd <= 20 ? run + 1 : 1;
      if (run >= 3) {
        const endOfRun = toMinutes(dayBlocks[i]!.end_time);
        const gap = gaps.find(
          (g) => !used.has(g.start) && g.start >= endOfRun - 5 && g.end - g.start >= 30,
        );
        const slot = gap ? slotIn(gap, 30, 0) : null;
        if (gap && slot) {
          push(gap, slot, {
            title: "Reset: walk or step away",
            description: "Thirty minutes away from a screen.",
            category_key: "rest",
            reason: `You have ${run} sessions back-to-back before this. A short reset makes the next thing easier.`,
            rule_key: `reset-after-${dayBlocks[i]!.id}`,
          });
        }
        break;
      }
    }
  }

  /* Rule 3: exercise behind for the week */
  if (prefs.fitness) {
    const fitnessGoal = ctx.goals.find((g) => (g.category_key ?? g.category) === "fitness");
    const target = fitnessGoal ? Number(fitnessGoal.target_value) : 3;
    if (ctx.exerciseSessionsThisWeek < target) {
      const gap = gaps.find(
        (g) => !used.has(g.start) && g.end - g.start >= 45 && g.start >= 15 * 60,
      );
      const slot = gap ? slotIn(gap, lighten ? 30 : 45) : null;
      if (gap && slot) {
        push(gap, slot, {
          title: lighten ? "An easy walk" : "Move for 45 minutes",
          description: lighten
            ? "Nothing intense. Fresh air counts."
            : "Gym, run, or a long walk. Whatever you'll actually do.",
          category_key: "fitness",
          reason: `You've logged ${ctx.exerciseSessionsThisWeek} of ${target} sessions this week, and your evening is open.`,
          rule_key: "exercise-week",
        });
      }
    }
  }

  /* Rule 4: work-heavy week, nothing for yourself */
  if (prefs.social) {
    const workMins = loggedMinutes(ctx.weekTasks, ["work"]);
    const personalMins = loggedMinutes(ctx.weekTasks, ["people", "rest", "life"]);
    if (workMins >= 8 * 60 && personalMins < 2 * 60) {
      const gap = gaps.find(
        (g) => !used.has(g.start) && g.start >= 17 * 60 && g.end - g.start >= 60,
      );
      const slot = gap ? slotIn(gap, 90) : null;
      if (gap && slot) {
        push(gap, slot, {
          title: "Time for people, or nothing at all",
          description: "Call someone, see a friend, or keep the evening deliberately empty.",
          category_key: "friends",
          reason: `You've put ${fmtDuration(Math.round(workMins))} into study or work this week and almost nothing into yourself.`,
          rule_key: "balance-social",
        });
      }
    }
  }

  /* Rule 5: a weekly intention that is behind pace */
  const behind = (ctx.balance ?? [])
    .filter(
      (r) =>
        r.status === "behind" &&
        allowedByPrefs(r.categoryKey, prefs) &&
        !drafts.some((d) => d.category_key === r.categoryKey),
    )
    .sort((a, b) => a.actual / Math.max(a.expected, 0.1) - b.actual / Math.max(b.expected, 0.1))[0];
  if (behind) {
    const minutes =
      behind.unit === "sessions"
        ? 45
        : Math.min(90, Math.max(30, Math.round((behind.perDay * 60) / 15) * 15));
    const gap = gaps.find((g) => !used.has(g.start) && g.end - g.start >= minutes + 10);
    const slot = gap ? slotIn(gap, lighten ? Math.min(minutes, 45) : minutes) : null;
    if (gap && slot) {
      const label = name(behind.categoryKey);
      push(gap, slot, {
        title: `${label}: catch up a little`,
        description: null,
        category_key: behind.categoryKey,
        reason: `${label} is at ${behind.actual} of ${behind.target} ${behind.unit} this week. This keeps it from piling up on Sunday.`,
        rule_key: `catch-up-${behind.categoryKey}`,
      });
    }
  }

  /* Rule 6: priority work when there's a long open stretch */
  if (!lighten) {
    const priority =
      ctx.priorities.find((p) => categoryGroup(p) === "work" || p.startsWith("custom:")) ??
      "personal";
    const longGap = gaps.find((g) => !used.has(g.start) && g.end - g.start >= 100);
    if (
      longGap &&
      allowedByPrefs(priority, prefs) &&
      ctx.tasks.filter((t) => t.status === "planned").length < 3
    ) {
      const slot = slotIn(longGap, 90);
      if (slot) {
        push(longGap, slot, {
          title: `Deep work: ${name(priority).toLowerCase()}`,
          description: "One thing, no tabs.",
          category_key: priority,
          reason: `${fmtDuration(longGap.end - longGap.start)} uninterrupted is rare. It matches a priority you picked.`,
          rule_key: `deep-work-${slot.start}`,
        });
      }
    }
  }

  /* Rule 7: short sleep last night */
  if (
    prefs.rest &&
    ctx.sleepHoursLastNight !== null &&
    ctx.sleepHoursLastNight > 0 &&
    ctx.sleepHoursLastNight < 6.5
  ) {
    const windDown = Math.max(0, toMinutes(ctx.sleep) - 45);
    if (ctx.now === null || windDown > ctx.now) {
      drafts.push({
        date: ctx.date,
        title: "Wind down earlier tonight",
        description: "Screens off, tomorrow's list written.",
        category: "rest",
        category_key: "rest",
        start_time: fromMinutes(windDown),
        end_time: ctx.sleep.slice(0, 5),
        reason: `You logged ${ctx.sleepHoursLastNight.toFixed(1)} hours last night. An earlier stop tonight is worth more than an extra hour now.`,
        rule_key: "wind-down",
      });
    }
  }

  /* Rule 8: low mood support (supportive, never diagnostic) */
  const support = ctx.mood?.actions[0];
  if (support && (ctx.mood?.state === "low" || ctx.mood?.state === "dipping")) {
    const gap = gaps.find((g) => !used.has(g.start) && g.end - g.start >= support.minutes + 10);
    const slot = gap ? slotIn(gap, support.minutes) : null;
    if (gap && slot) {
      push(gap, slot, {
        title: support.title,
        description: support.description,
        category_key: support.category_key,
        reason:
          "The last few check-ins have been low. A lighter block today, and a smaller list, might help.",
        rule_key: "mood-support",
      });
    }
  }

  return drafts.slice(0, Math.max(1, prefs.maxPerDay));
}

/* ------------------------------------------------------------------ */
/* Study plans (exam revision and syllabus)                            */
/* ------------------------------------------------------------------ */

export type StudyItem = { title: string; minutes: number };
export type PlannedSession = { date: string; start_time: string; end_time: string; title: string };

/**
 * Spreads study items over the free time between `from` and the day before `until`.
 * Later days get more time (revision intensifies near the date), each day is capped,
 * fixed blocks and existing tasks are never touched.
 */
export function planStudySessions(opts: {
  items: StudyItem[];
  from: string;
  until: string;
  blocks: Block[];
  tasksByDate: Record<string, Task[]>;
  wake: string;
  sleep: string;
  now?: number | null;
  dailyCap?: number;
  sessionMax?: number;
}): {
  sessions: PlannedSession[];
  unplacedMinutes: number;
  freeMinutes: number;
  neededMinutes: number;
} {
  const dailyCap = opts.dailyCap ?? 120;
  const sessionMax = opts.sessionMax ?? 90;
  const days: string[] = [];
  for (let d = opts.from; d < opts.until && days.length < 366; d = addDays(d, 1)) days.push(d);

  const queue = opts.items
    .filter((i) => i.minutes > 0)
    .map((i) => ({ ...i, left: Math.round(i.minutes) }));
  const neededMinutes = queue.reduce((s, i) => s + i.left, 0);
  // no studying in the first half hour after waking, nor before right now
  const after = (i: number) =>
    Math.max(toMinutes(opts.wake) + 30, i === 0 && opts.now != null ? opts.now + 10 : 0);
  const gapsFor = (i: number, busy: Gap[] = []) =>
    freeGaps(
      blocksForDate(opts.blocks, days[i]!),
      opts.tasksByDate[days[i]!] ?? [],
      opts.wake,
      opts.sleep,
      30,
      { busy, after: after(i) },
    );
  const freeMinutes = days.reduce(
    (sum, _, i) => sum + gapsFor(i).reduce((s, g) => s + g.end - g.start, 0),
    0,
  );

  const sessions: PlannedSession[] = [];
  const placed: Gap[][] = days.map(() => []);
  /** Places queued study into day i, up to `budget` minutes. Returns minutes placed. */
  const fill = (i: number, budget: number): number => {
    let left = budget;
    for (const gap of gapsFor(i, placed[i])) {
      let cursor = Math.ceil((gap.start + 10) / 5) * 5;
      while (queue.length && left >= 15) {
        const item = queue[0]!;
        const chunk = Math.min(sessionMax, item.left, left, gap.end - cursor);
        if (chunk < Math.min(30, item.left)) break;
        sessions.push({
          date: days[i]!,
          start_time: fromMinutes(cursor),
          end_time: fromMinutes(cursor + chunk),
          title: item.title,
        });
        placed[i]!.push({ start: cursor, end: cursor + chunk });
        cursor += chunk + 10;
        left -= chunk;
        item.left -= chunk;
        if (item.left <= 0) queue.shift();
      }
      if (!queue.length || left < 15) break;
    }
    return budget - left;
  };

  // later days get a bigger share; each day's share accumulates so a busy day passes it on
  const weights = days.map((_, i) => 1 + i / Math.max(1, days.length));
  const weightSum = weights.reduce((a, b) => a + b, 0);
  const used = days.map(() => 0);
  let owed = 0;
  days.forEach((_, i) => {
    owed += (neededMinutes * weights[i]!) / weightSum;
    used[i] = fill(i, Math.min(dailyCap, Math.floor((owed + 1e-6) / 15) * 15));
    owed -= used[i]!;
  });
  // whatever the daily cap squeezed out of the last days goes to the earliest days with room
  for (let i = 0; i < days.length && queue.length; i++) used[i]! += fill(i, dailyCap - used[i]!);
  sessions.sort((a, b) => a.date.localeCompare(b.date) || a.start_time.localeCompare(b.start_time));

  return {
    sessions,
    unplacedMinutes: queue.reduce((s, i) => s + i.left, 0),
    freeMinutes,
    neededMinutes,
  };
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

  const workTasks = tasks.filter((t) => categoryGroup(t.category_key ?? t.category) === "work");
  const workDone = workTasks.filter((t) => t.status === "done").length;
  if (workTasks.length) {
    lines.push(
      `${workDone} of ${workTasks.length} planned study or work sessions actually happened.`,
    );
  }

  lines.push(
    exerciseSessions
      ? `You exercised ${exerciseSessions} time${exerciseSessions === 1 ? "" : "s"}.`
      : "No exercise logged this week.",
  );

  const load = weekDatesList.map((d) => {
    const fixed = blocksForDate(blocks, d).length;
    const t = tasks.filter((x) => x.date === d).length;
    return { d, load: fixed + t };
  });
  const busiest = load.reduce((a, b) => (b.load > a.load ? b : a), load[0]!);
  if (busiest.load > 0) lines.push(`Your busiest day was ${WEEKDAY_FULL[weekdayOf(busiest.d)]}.`);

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
  lines.push(`Next week, consider keeping ${WEEKDAY_FULL[weekdayOf(lightest.d)]} evening lighter.`);

  return lines;
}

/**
 * Travel time around a day's classes or work: a block before the first and after the last
 * fixed one from the timetable, so nothing gets planned while you're on the way.
 */
export function withTravel(blocks: Block[], minutes: number, buffer = 0): Block[] {
  const own = blocks
    .filter((b) => !b.id.startsWith("gcal:") && !b.id.startsWith("travel:"))
    .sort((x, y) => toMinutes(x.start_time) - toMinutes(y.start_time));
  if ((minutes <= 0 && buffer <= 0) || !own.length) return blocks;
  const first = toMinutes(own[0]!.start_time);
  const last = Math.max(...own.map((b) => toMinutes(b.end_time)));
  // "travel:" marks time kept free around fixed things; it shows on the timeline without a tag
  const pad = (id: string, start: number, end: number, title = "Travel"): Block => ({
    ...own[0]!,
    id: `travel:${id}`,
    title,
    location: null,
    start_time: fromMinutes(Math.max(0, start)),
    end_time: fromMinutes(Math.min(1439, end)),
    type: "other",
  });
  const extra: Block[] = [];
  if (minutes > 0)
    extra.push(pad("there", first - minutes, first), pad("back", last, last + minutes));
  // a breather around each class or meeting, so nothing is planned up to the minute it starts
  if (buffer > 0) {
    if (minutes <= 0) extra.push(pad("buffer-first", first - buffer, first, "Buffer"));
    let end = toMinutes(own[0]!.end_time);
    for (const [i, b] of own.slice(1).entries()) {
      const gap = toMinutes(b.start_time) - end;
      if (gap > 0) {
        const after = Math.min(buffer, gap);
        const before = Math.min(buffer, gap - after);
        extra.push(pad(`buffer-${i}a`, end, end + after, "Buffer"));
        if (before > 0)
          extra.push(
            pad(
              `buffer-${i}b`,
              toMinutes(b.start_time) - before,
              toMinutes(b.start_time),
              "Buffer",
            ),
          );
      }
      end = Math.max(end, toMinutes(b.end_time));
    }
    if (minutes <= 0) extra.push(pad("buffer-last", last, last + buffer, "Buffer"));
  }
  return [...extra, ...blocks].sort((a, b) => toMinutes(a.start_time) - toMinutes(b.start_time));
}

/**
 * Running late: the rest of the day's timed tasks move back by `by` minutes, in the same
 * order and lengths, stepping round fixed commitments. Anything pushed past bedtime keeps
 * its day but loses its time.
 */
export function shiftLater(
  tasks: Task[],
  blocks: Block[],
  by: number,
  from: number,
  sleep: string,
): { id: string; start_time: string | null; end_time: string | null }[] {
  const dayEnd = toMinutes(sleep) > 4 * 60 ? toMinutes(sleep) : 24 * 60;
  const fixed = blocks.map((b) => ({ start: toMinutes(b.start_time), end: toMinutes(b.end_time) }));
  const later = tasks
    .filter(
      (t) => t.status === "planned" && !t.started_at && taskSpan(t) && taskSpan(t)!.start >= from,
    )
    .sort((a, b) => taskSpan(a)!.start - taskSpan(b)!.start);
  const out: { id: string; start_time: string | null; end_time: string | null }[] = [];
  let cursor = from;
  for (const t of later) {
    const span = taskSpan(t)!;
    const length = span.end - span.start;
    let start = Math.max(span.start + by, cursor);
    for (let moved = true; moved;) {
      moved = false;
      for (const f of fixed)
        if (start < f.end && f.start < start + length) {
          start = f.end;
          moved = true;
        }
    }
    if (start + length > dayEnd) {
      out.push({ id: t.id, start_time: null, end_time: null });
      continue;
    }
    out.push({ id: t.id, start_time: fromMinutes(start), end_time: fromMinutes(start + length) });
    cursor = start + length;
  }
  return out;
}

/**
 * What no longer fits today goes into the next day's free time, in the same order and
 * lengths, around that day's fixed commitments and plans. Anything that can't find a slot
 * there still moves to that day, without a time.
 */
export function spillOver(
  tasks: Task[],
  nextDate: string,
  nextBlocks: Block[],
  nextTasks: Task[],
  wake: string,
  sleep: string,
): { id: string; date: string; start_time: string | null; end_time: string | null }[] {
  const taken: Gap[] = [];
  return tasks.map((t) => {
    const span = taskSpan(t);
    const length = span ? span.end - span.start : 30;
    const slot = nextFreeSlot(nextBlocks, nextTasks, wake, sleep, length, null, taken);
    if (!slot) return { id: t.id, date: nextDate, start_time: null, end_time: null };
    taken.push({ start: toMinutes(slot.start), end: toMinutes(slot.end) });
    return { id: t.id, date: nextDate, start_time: slot.start, end_time: slot.end };
  });
}

/**
 * Revision for several exams at once. Day by day, each free slot goes to whichever exam is
 * most behind for the days it has left, so subjects interleave instead of one crowding out
 * the next. Fixed blocks and existing tasks are never touched.
 */
export function planExams(opts: {
  exams: { id: string; title: string; date: string; minutes: number }[];
  from: string;
  blocks: Block[];
  tasksByDate: Record<string, Task[]>;
  wake: string;
  sleep: string;
  now?: number | null;
  dailyCap?: number;
  sessionMax?: number;
}): { sessions: (PlannedSession & { examId: string })[]; short: Record<string, number> } {
  const dailyCap = opts.dailyCap ?? 180;
  const sessionMax = opts.sessionMax ?? 60;
  const left = new Map(opts.exams.map((e) => [e.id, Math.round(e.minutes)]));
  const last = opts.exams.reduce((m, e) => (e.date > m ? e.date : m), opts.from);
  const sessions: (PlannedSession & { examId: string })[] = [];
  for (let d = opts.from, i = 0; d < last && i < 120; d = addDays(d, 1), i++) {
    const after = Math.max(
      toMinutes(opts.wake) + 30,
      i === 0 && opts.now != null ? opts.now + 10 : 0,
    );
    const placed: Gap[] = [];
    let budget = dailyCap;
    let previous = "";
    for (const gap of freeGaps(
      blocksForDate(opts.blocks, d),
      opts.tasksByDate[d] ?? [],
      opts.wake,
      opts.sleep,
      30,
      { busy: placed, after },
    )) {
      let cursor = Math.ceil((gap.start + 10) / 5) * 5;
      while (budget >= 30) {
        // the most behind exam that's still to come, and a different subject from the last
        // session when there's a choice
        const open = opts.exams
          .filter((e) => e.date > d && (left.get(e.id) ?? 0) >= 15)
          .map((e) => ({ e, need: left.get(e.id)! / daysUntil(e.date, d) }))
          .sort((a, b) => b.need - a.need);
        const pick = open.find((o) => o.e.id !== previous) ?? open[0];
        if (!pick) break;
        const chunk = Math.min(sessionMax, left.get(pick.e.id)!, budget, gap.end - cursor);
        if (chunk < 30) break;
        sessions.push({
          examId: pick.e.id,
          title: `Revise ${pick.e.title}`,
          date: d,
          start_time: fromMinutes(cursor),
          end_time: fromMinutes(cursor + chunk),
        });
        placed.push({ start: cursor, end: cursor + chunk });
        left.set(pick.e.id, left.get(pick.e.id)! - chunk);
        budget -= chunk;
        cursor += chunk + 10;
        previous = pick.e.id;
      }
    }
  }
  const short: Record<string, number> = {};
  for (const [id, m] of left) if (m >= 15) short[id] = m;
  return { sessions, short };
}
