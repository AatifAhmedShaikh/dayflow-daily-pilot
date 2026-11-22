import type { Block, Deadline, Task } from "@/lib/api";
import type { BalanceRow } from "@/lib/balance";
import type { Holiday } from "@/lib/holidays";
import type { MoodReport } from "@/lib/mood";
import { categoryGroup } from "@/lib/planner-rules";
import { freeGaps, nextFreeSlot, taskLength, taskSpan, type Gap } from "@/lib/scheduler";
import { WEEKDAY_FULL, daysUntil, fmtDuration, toMinutes, weekdayOf } from "@/lib/time";

export type Mission = {
  key: string;
  title: string;
  why: string;
  task: Task | null;
  /** for an intention you're behind on, so planning it lands in the right category */
  categoryKey?: string;
};
export type PlanBlock = {
  key: string;
  title: string;
  start: number;
  end: number;
  kind: "fixed" | "task" | "proposed";
  task?: Task;
  /** a task too long for any one gap is split: which part this is, of how many */
  part?: { n: number; of: number };
};
export type Briefing = {
  missions: Mission[];
  attention: string[];
  postpone: { task: Task; reason: string }[];
  drop: { task: Task; reason: string }[];
  carryOver: Task[];
  plan: PlanBlock[];
};

const DEADLINE_VERB: Partial<Record<Deadline["type"], string>> = {
  exam: "Revise for",
  bill: "Pay",
  interview: "Prepare for",
  presentation: "Rehearse",
  event: "Get ready for",
};

const isOpen = (t: Task) => t.status === "planned" || t.status === "paused";

type Ctx = { date: string; deadlines: Deadline[]; behind: Set<string> };

/** How much a task deserves today: priority, how overdue, a deadline close by, a goal that's behind. */
export function scoreTask(t: Task, ctx: Ctx): number {
  let score = t.priority === 1 ? 30 : t.priority === 2 ? 15 : 5;
  if (t.source === "exam_plan") score += 15;
  if (t.date < ctx.date) score += Math.min(30, daysUntil(ctx.date, t.date) * 10);
  const d = t.deadline_id ? ctx.deadlines.find((x) => x.id === t.deadline_id) : null;
  if (d) {
    const away = daysUntil(d.date, ctx.date);
    score += away >= 0 && away <= 3 ? 25 : away <= 7 ? 10 : 0;
  }
  if (ctx.behind.has(t.category_key ?? t.category)) score += 10;
  return score + Math.min(3, t.postpone_count) * 3;
}

function why(t: Task, ctx: Ctx, name: (key: string) => string): string {
  const d = t.deadline_id ? ctx.deadlines.find((x) => x.id === t.deadline_id) : null;
  if (d) {
    const away = daysUntil(d.date, ctx.date);
    return away <= 0
      ? `${d.title} is today`
      : `${d.title} is in ${away} day${away === 1 ? "" : "s"}`;
  }
  if (t.date < ctx.date)
    return daysUntil(ctx.date, t.date) === 1
      ? "Carried over from yesterday"
      : `Carried over from ${WEEKDAY_FULL[weekdayOf(t.date)]}`;
  if (t.priority === 1) return "You marked it as a priority";
  if (ctx.behind.has(t.category_key ?? t.category))
    return `${name(t.category_key ?? t.category)} is behind this week`;
  return "Planned for today";
}

/**
 * The morning briefing: three missions, what needs attention, what to postpone or
 * drop, yesterday's leftovers, and a time-blocked plan for the rest of the day that
 * never touches fixed commitments.
 */
export function buildBriefing(a: {
  date: string;
  /** minute of day; plans start after this */
  now: number;
  tasks: Task[];
  /** unfinished tasks from earlier days */
  overdue: Task[];
  dayBlocks: Block[];
  deadlines: Deadline[];
  balance: BalanceRow[];
  mood?: MoodReport | null;
  /** public holidays and festivals around today */
  holidays?: Holiday[];
  wake: string;
  sleep: string;
  name: (key: string) => string;
  /** typical minutes for a kind of task, from history */
  usual?: (t: Task) => number | null;
  /** minutes of the day: when deep work goes best, and from when only light jobs fit */
  windows?: { focus: { from: number; to: number } | null; lightFrom: number | null };
}): Briefing {
  // its own time or estimate, however long; else what that kind of task usually takes,
  // four hours at most, as that's only a guess
  const minutesOf = (t: Task) =>
    taskSpan(t) || t.estimate_minutes
      ? taskLength(t)
      : Math.min(240, taskLength(t, a.usual?.(t) ?? null));
  const behind = new Set(a.balance.filter((r) => r.status === "behind").map((r) => r.categoryKey));
  const ctx: Ctx = { date: a.date, deadlines: a.deadlines, behind };
  const carryOver = a.overdue.filter(isOpen).sort((x, y) => y.date.localeCompare(x.date));

  // only work that can go: nothing tied to a deadline or marked important is put up to drop
  const drop = [...a.tasks.filter(isOpen), ...carryOver]
    .filter((t) => t.postpone_count >= 3 && !t.deadline_id && t.priority !== 1)
    .map((t) => ({
      task: t,
      reason: `Moved ${t.postpone_count} times. Drop it, or break it into a smaller first step.`,
    }));
  const dropped = new Set(drop.map((d) => d.task.id));
  const ranked = [...a.tasks.filter(isOpen), ...carryOver]
    .filter((t) => !dropped.has(t.id))
    .map((t) => ({ t, score: scoreTask(t, ctx) }))
    .sort((x, y) => y.score - x.score);

  const missions: Mission[] = [];
  for (const { t } of ranked) {
    // two sessions of the same thing make one mission
    if (missions.length >= 3) break;
    if (missions.some((m) => m.title.toLowerCase() === t.title.toLowerCase())) continue;
    missions.push({ key: t.id, title: t.title, why: why(t, ctx, a.name), task: t });
  }
  for (const d of a.deadlines) {
    if (missions.length >= 3) break;
    const away = daysUntil(d.date, a.date);
    if (away < 0 || away > 7 || missions.some((m) => m.task?.deadline_id === d.id)) continue;
    missions.push({
      key: `deadline-${d.id}`,
      title: `${DEADLINE_VERB[d.type] ?? "Make progress on"} ${d.title}`,
      why: away === 0 ? "Due today" : `Due in ${away} day${away === 1 ? "" : "s"}`,
      task: null,
    });
  }
  for (const r of a.balance.filter((r) => r.status === "behind")) {
    if (missions.length >= 3) break;
    // the last day of a week can't make up the whole week, so keep the ask realistic
    const amount =
      r.unit === "sessions"
        ? `${Math.min(2, Math.max(1, Math.round(r.perDay)))} session${Math.round(r.perDay) > 1 ? "s" : ""}`
        : `${Math.min(3, r.perDay)}h`;
    missions.push({
      key: `goal-${r.categoryKey}`,
      title: `${a.name(r.categoryKey)}: about ${amount} today`,
      why: `${r.actual} of ${r.target} ${r.unit} so far this week`,
      task: null,
      categoryKey: r.categoryKey,
    });
  }

  const attention: string[] = [];
  const holidays = a.holidays ?? [];
  for (const h of holidays.filter((h) => h.date <= a.date && a.date < h.end))
    attention.push(
      h.kind === "public" ? `Today is ${h.title}, a public holiday.` : `It's ${h.title} today.`,
    );
  const nextHoliday = holidays.find(
    (h) => h.kind === "public" && h.date > a.date && daysUntil(h.date, a.date) <= 6,
  );
  if (nextHoliday) {
    const away = daysUntil(nextHoliday.date, a.date);
    attention.push(
      `${nextHoliday.title} is ${away === 1 ? "tomorrow" : `on ${WEEKDAY_FULL[weekdayOf(nextHoliday.date)]}`}, a public holiday.`,
    );
  }
  const holidayLines = attention.length;
  for (const d of a.deadlines) {
    const away = daysUntil(d.date, a.date);
    if (away >= 0 && away <= Math.max(1, d.warn_days) && attention.length - holidayLines < 3)
      attention.push(
        away === 0
          ? `${d.title} is due today.`
          : `${d.title} in ${away} day${away === 1 ? "" : "s"}.`,
      );
  }
  for (const r of a.balance.filter((r) => r.status === "behind").slice(0, 2))
    attention.push(`${a.name(r.categoryKey)} is behind: ${r.actual} of ${r.target} ${r.unit}.`);
  if (a.mood?.lighten) attention.push("Go easy today. Your last few check-ins were low.");
  const fixed = a.dayBlocks.reduce(
    (s, b) => s + toMinutes(b.end_time) - toMinutes(b.start_time),
    0,
  );
  if (fixed >= 6 * 60) attention.push(`A heavy day: ${fmtDuration(fixed)} of fixed commitments.`);

  // what's already settled for the rest of today
  const kept = a.tasks.filter(
    (t) =>
      t.status === "in_progress" ||
      (isOpen(t) && t.start_time !== null && toMinutes(t.start_time) >= a.now),
  );
  const keptIds = new Set(kept.map((t) => t.id));
  const after = a.now + 5;
  const capacity = freeGaps(a.dayBlocks, kept, a.wake, a.sleep, 15, { after }).reduce(
    (sum, g) => sum + g.end - g.start,
    0,
  );

  const toPlace = ranked.filter(({ t }) => !keptIds.has(t.id)).map(({ t }) => t);
  const needed = toPlace.reduce((s, t) => s + minutesOf(t), 0);
  const postpone: Briefing["postpone"] = [];
  if (needed > capacity) {
    const missionIds = new Set(missions.map((m) => m.key));
    let over = needed - capacity;
    for (const t of [...toPlace].reverse()) {
      if (over <= 0) break;
      if (missionIds.has(t.id)) continue;
      postpone.push({
        task: t,
        reason: `Today has ${fmtDuration(needed)} of tasks left and ${fmtDuration(capacity)} free.`,
      });
      over -= minutesOf(t);
    }
  }

  const postponed = new Set(postpone.map((p) => p.task.id));
  const plan: PlanBlock[] = a.dayBlocks
    .filter((b) => toMinutes(b.end_time) > a.now)
    .map((b) => ({
      key: `block-${b.id}`,
      title: b.title,
      start: toMinutes(b.start_time),
      end: toMinutes(b.end_time),
      kind: "fixed" as const,
    }));
  for (const t of kept) {
    const span = taskSpan(t);
    if (span) plan.push({ key: t.id, title: t.title, ...span, kind: "task", task: t });
  }
  const busy: Gap[] = [];
  const kind = (t: Task) => categoryGroup(t.category_key ?? t.category);
  const focus = a.windows?.focus ?? null;
  const lightFrom = a.windows?.lightFrom ?? null;
  const slotFor = (t: Task, length: number, after: number) => {
    // deep work goes into the hours you're sharpest, light jobs after you've said they fit
    if (focus && kind(t) === "work") {
      const s = nextFreeSlot(
        a.dayBlocks,
        kept,
        a.wake,
        a.sleep,
        length,
        Math.max(after, focus.from),
        busy,
      );
      if (s && toMinutes(s.end) <= focus.to) return s;
    }
    if (lightFrom !== null && kind(t) === "chores") {
      const s = nextFreeSlot(
        a.dayBlocks,
        kept,
        a.wake,
        a.sleep,
        length,
        Math.max(after, lightFrom),
        busy,
      );
      if (s) return s;
    }
    return nextFreeSlot(a.dayBlocks, kept, a.wake, a.sleep, length, after, busy);
  };
  // when each task ends today, so a task that waits on another is placed after it
  const endsAt = new Map<string, number>();
  for (const t of kept) {
    const span = taskSpan(t);
    if (span) endsAt.set(t.id, span.end);
  }
  const byId = new Map([...a.tasks, ...a.overdue].map((t) => [t.id, t]));
  const place = (t: Task, from: number): boolean => {
    const slot = slotFor(t, minutesOf(t), from);
    if (slot) {
      const start = toMinutes(slot.start);
      const end = toMinutes(slot.end);
      busy.push({ start, end: end + 10 });
      plan.push({ key: t.id, title: t.title, start, end, kind: "proposed", task: t });
      endsAt.set(t.id, end);
      return true;
    }
    // too long for any single gap: split it over the gaps there are, half an hour at least
    const parts: Gap[] = [];
    let left = minutesOf(t);
    for (const g of freeGaps(a.dayBlocks, kept, a.wake, a.sleep, 35, { after: from, busy })) {
      if (left <= 0) break;
      const take = Math.min(left, g.end - g.start - 5);
      if (take < 30) continue;
      parts.push({ start: g.start + 5, end: g.start + 5 + take });
      left -= take;
    }
    if (parts.length < 2 || left > 0) return false;
    parts.forEach((p, i) => {
      busy.push({ start: p.start, end: p.end + 10 });
      plan.push({
        key: `${t.id}:${i}`,
        title: `${t.title} (part ${i + 1} of ${parts.length})`,
        ...p,
        kind: "proposed",
        task: t,
        part: { n: i + 1, of: parts.length },
      });
    });
    endsAt.set(t.id, parts.at(-1)!.end);
    return true;
  };
  // tasks waiting on something unfinished go once that's placed; a few rounds settle chains
  let waiting = toPlace.filter((t) => !postponed.has(t.id));
  for (let round = 0; round < 4 && waiting.length; round++) {
    const next: Task[] = [];
    for (const t of waiting) {
      // a task it waits on that isn't in view was finished or moved long ago, so it's no block
      const dep = t.depends_on ? byId.get(t.depends_on) : undefined;
      if (!dep || dep.status === "done") place(t, after);
      else if (endsAt.has(dep.id)) place(t, Math.max(after, endsAt.get(dep.id)! + 10));
      else next.push(t);
    }
    if (next.length === waiting.length) break;
    waiting = next;
  }
  for (const t of waiting) {
    const dep = t.depends_on ? byId.get(t.depends_on) : undefined;
    attention.push(`${t.title} waits on ${dep?.title ?? "another task"}, which isn't planned yet.`);
  }
  plan.sort((x, y) => x.start - y.start);

  return { missions, attention, postpone, drop, carryOver, plan };
}
