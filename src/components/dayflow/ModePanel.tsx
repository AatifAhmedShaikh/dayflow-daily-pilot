import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { CategoryLabel } from "@/components/dayflow/Categories";
import {
  checklistItems,
  typeLabel,
  useChecklistRuns,
  useChecklists,
  useUi,
  useUpdateUi,
  type Deadline,
  type Habit,
  type Task,
} from "@/lib/api";
import { deadlineUrgency, workloadWeeks } from "@/lib/academics";
import type { BalanceRow } from "@/lib/balance";
import { MODES, type Mode } from "@/lib/modes";
import { addDays, daysUntil, fmtTime, shortDate } from "@/lib/time";

const heading = "text-[11px] font-bold uppercase tracking-[0.16em] text-inksoft";
const linkClass =
  "inline-flex h-9 items-center rounded-full border border-ink/25 px-3.5 text-[13px] font-semibold hover:bg-ink/5";

const CHECKLIST_MATCH: Record<Exclude<Mode, "general">, RegExp> = {
  study: /college|class|study|exam|revis|lecture/i,
  builder: /cod|project|build|ship|release|internship|launch/i,
  training: /gym|workout|training|run|sport|lift/i,
  planning: /week|plan|review|travel|trip/i,
};
const ACADEMIC = new Set<Deadline["type"]>(["exam", "assignment", "submission", "presentation"]);
const MILESTONES = new Set<Deadline["type"]>([
  "milestone",
  "submission",
  "presentation",
  "interview",
  "deadline",
]);
const BUILD_KEYS = new Set(["coding", "project", "career", "work"]);
const BODY_KEYS = new Set(["fitness", "sports", "health"]);

export function ModeSwitcher({ compact = false }: { compact?: boolean }) {
  const { ui } = useUi();
  const update = useUpdateUi();
  if (compact)
    return (
      <select
        aria-label="Mode"
        value={ui.mode}
        onChange={(e) => update.save({ mode: e.target.value as Mode })}
        className="h-9 shrink-0 rounded-full border border-line bg-cream px-3 text-[13px] font-semibold"
      >
        {MODES.map((m) => (
          <option key={m.key} value={m.key}>
            {m.label}
          </option>
        ))}
      </select>
    );
  return (
    <div
      role="radiogroup"
      aria-label="Mode"
      className="-mx-5 flex gap-1.5 overflow-x-auto px-5 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0"
    >
      {MODES.map((m) => (
        <button
          key={m.key}
          role="radio"
          aria-checked={ui.mode === m.key}
          title={m.blurb}
          onClick={() => update.save({ mode: m.key })}
          className={`h-8 shrink-0 rounded-full px-3 text-[13px] font-semibold transition-colors ${
            ui.mode === m.key
              ? "bg-ink text-cream"
              : "border border-line text-inksoft hover:bg-ink/5"
          }`}
        >
          {m.label}
        </button>
      ))}
    </div>
  );
}

function Countdown({ items, date, empty }: { items: Deadline[]; date: string; empty: string }) {
  if (!items.length) return <p className="mt-1 text-[14px] text-inksoft">{empty}</p>;
  return (
    <ul className="mt-1 divide-y divide-line">
      {items.slice(0, 5).map((d) => {
        const away = daysUntil(d.date, date);
        return (
          <li key={d.id} className="flex items-center gap-3 py-2">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[14px] font-semibold">{d.title}</span>
              <span className="block text-[12px] text-inksoft">{typeLabel(d.type)}</span>
            </span>
            <span
              className={`shrink-0 text-[13px] font-bold tnum ${{ urgent: "text-rose", soon: "text-ink", later: "text-inksoft" }[deadlineUrgency(away, d.warn_days)]}`}
            >
              {away === 0 ? "today" : away === 1 ? "tomorrow" : `${away} days`}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function TaskList({
  tasks,
  empty,
  onToggleDone,
}: {
  tasks: Task[];
  empty: string;
  onToggleDone: (t: Task) => void;
}) {
  if (!tasks.length) return <p className="mt-1 text-[14px] text-inksoft">{empty}</p>;
  return (
    <ul className="mt-1 space-y-1">
      {tasks.map((t) => (
        <li key={t.id} className="flex items-center gap-2.5 text-[14px]">
          <input
            type="checkbox"
            checked={t.status === "done"}
            onChange={() => onToggleDone(t)}
            aria-label={`Mark ${t.title} ${t.status === "done" ? "not done" : "done"}`}
            className="size-4 accent-[var(--olive)]"
          />
          <span className="w-[42px] shrink-0 text-[12px] text-inksoft tnum">
            {fmtTime(t.start_time) || "any"}
          </span>
          <span
            className={`min-w-0 flex-1 truncate ${t.status === "done" ? "text-inksoft line-through" : ""}`}
          >
            {t.title}
          </span>
        </li>
      ))}
    </ul>
  );
}

function ModeChecklists({ mode, date }: { mode: Exclude<Mode, "general">; date: string }) {
  const lists = useChecklists();
  const runs = useChecklistRuns(date);
  const mine = (lists.data ?? []).filter((c) => c.active && CHECKLIST_MATCH[mode].test(c.title));
  if (!mine.length) return null;
  return (
    <div>
      <p className={heading}>Checklists</p>
      <ul className="mt-1 space-y-1.5">
        {mine.map((c) => {
          const total = checklistItems(c).length;
          const run = (runs.data ?? []).find((r) => r.checklist_id === c.id);
          const ticked = Array.isArray(run?.done) ? run.done.length : 0;
          return (
            <li key={c.id}>
              <Link
                to="/checklists"
                className="flex items-center gap-3 text-[14px] hover:underline"
              >
                <span className="min-w-0 flex-1 truncate font-semibold">{c.title}</span>
                <span className="text-[12px] text-inksoft tnum">
                  {ticked}/{total}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** What a focused mode puts in front of you on Today. */
export function ModePanel({
  mode,
  date,
  tasks,
  deadlines,
  habits,
  balance,
  onToggleDone,
}: {
  mode: Mode;
  date: string;
  tasks: Task[];
  deadlines: Deadline[];
  habits: Habit[];
  balance: BalanceRow[];
  onToggleDone: (t: Task) => void;
}) {
  if (mode === "general") return null;
  const key = (t: Task) => t.category_key ?? t.category;
  const info = MODES.find((m) => m.key === mode)!;

  let body: ReactNode;
  if (mode === "study") {
    const weeks = workloadWeeks(
      deadlines.filter((d) => ACADEMIC.has(d.type)),
      date,
      4,
    );
    const peak = Math.max(1, ...weeks.map((w) => w.load));
    body = (
      <>
        <div>
          <p className={heading}>Revision today</p>
          <TaskList
            tasks={tasks.filter(
              (t) => t.source === "exam_plan" || key(t) === "study" || key(t) === "revision",
            )}
            empty="No study sessions today."
            onToggleDone={onToggleDone}
          />
        </div>
        <div>
          <p className={heading}>Exams and deadlines</p>
          <Countdown
            items={deadlines.filter((d) => ACADEMIC.has(d.type))}
            date={date}
            empty="Nothing due. Add exams on the Deadlines board."
          />
        </div>
        <div>
          <p className={heading}>Next four weeks</p>
          <div className="mt-2 flex items-end gap-2">
            {weeks.map((w) => (
              <div key={w.week} className="flex-1 text-center">
                <div className="mx-auto flex h-14 w-full items-end rounded-md bg-line/60">
                  <div
                    className={`w-full rounded-md ${w.load >= 5 ? "bg-rose" : "bg-olive"}`}
                    style={{ height: `${(w.load / peak) * 100}%` }}
                  />
                </div>
                <p className="mt-1 text-[11px] text-inksoft">{shortDate(w.week)}</p>
              </div>
            ))}
          </div>
        </div>
        <ModeChecklists mode={mode} date={date} />
        <div className="flex flex-wrap gap-2">
          <Link to="/academics" className={linkClass}>
            Attendance and grades
          </Link>
          <Link to="/month" className={linkClass}>
            Plan a syllabus
          </Link>
        </div>
      </>
    );
  } else if (mode === "builder") {
    body = (
      <>
        <div>
          <p className={heading}>Build sessions today</p>
          <TaskList
            tasks={tasks.filter((t) => BUILD_KEYS.has(key(t)))}
            empty="No coding or project time planned today."
            onToggleDone={onToggleDone}
          />
        </div>
        <div>
          <p className={heading}>Milestones</p>
          <Countdown
            items={deadlines.filter((d) => MILESTONES.has(d.type))}
            date={date}
            empty="No milestones yet. Add one on the Deadlines board."
          />
        </div>
        <ModeChecklists mode={mode} date={date} />
        <div className="flex flex-wrap gap-2">
          <Link to="/deadlines" className={linkClass}>
            Milestone board
          </Link>
          <Link to="/focus" className={linkClass}>
            Start a focus block
          </Link>
        </div>
      </>
    );
  } else if (mode === "training") {
    const exercised = new Set(
      habits.filter((h) => h.type === "exercise" && Number(h.value) > 0).map((h) => h.date),
    );
    let streak = 0;
    for (
      let d = exercised.has(date) ? date : addDays(date, -1);
      exercised.has(d);
      d = addDays(d, -1)
    )
      streak++;
    const last = [...exercised]
      .filter((d) => d <= date)
      .sort()
      .at(-1);
    const sleep = Number(habits.find((h) => h.type === "sleep" && h.date === date)?.value ?? 0);
    const thisWeek = [...exercised].filter((d) => d > addDays(date, -7) && d <= date).length;
    const recovery =
      streak >= 3
        ? `${streak} days in a row. A rest or mobility day helps you come back stronger.`
        : sleep > 0 && sleep < 6.5
          ? `Only ${sleep}h of sleep last night. Keep today's session light.`
          : last && daysUntil(date, last) >= 3
            ? `${daysUntil(date, last)} days since your last workout. A short session gets you going again.`
            : !last
              ? "Log a workout below and DayFlow will track your recovery."
              : "You're recovered and ready to train.";
    body = (
      <>
        <div>
          <p className={heading}>Workout plan</p>
          <TaskList
            tasks={tasks.filter((t) => BODY_KEYS.has(key(t)))}
            empty="No workout planned today."
            onToggleDone={onToggleDone}
          />
        </div>
        <ModeChecklists mode={mode} date={date} />
        <div>
          <p className={heading}>Recovery</p>
          <p className="mt-1 text-[14px]">{recovery}</p>
          <p className="mt-0.5 text-[12px] text-inksoft">
            {thisWeek} workout day{thisWeek === 1 ? "" : "s"} in the last 7.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/checklists" className={linkClass}>
            Sets and routines
          </Link>
        </div>
      </>
    );
  } else {
    body = (
      <>
        <div>
          <p className={heading}>This week's goals</p>
          {balance.length ? (
            <ul className="mt-1.5 space-y-2">
              {balance.slice(0, 5).map((r) => (
                <li key={r.categoryKey}>
                  <div className="flex justify-between text-[13px]">
                    <CategoryLabel categoryKey={r.categoryKey} />
                    <span className="text-inksoft tnum">
                      {r.actual} / {r.target} {r.unit}
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 rounded-full bg-line">
                    <div
                      className={`h-full rounded-full ${r.status === "behind" ? "bg-rose" : "bg-olive"}`}
                      style={{ width: `${r.pct}%` }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-1 text-[14px] text-inksoft">No weekly goals set yet.</p>
          )}
        </div>
        <div>
          <p className={heading}>Next two weeks</p>
          <Countdown
            items={deadlines.filter((d) => daysUntil(d.date, date) <= 14)}
            date={date}
            empty="Nothing due in the next two weeks."
          />
        </div>
        <ModeChecklists mode={mode} date={date} />
        <div className="flex flex-wrap gap-2">
          <Link to="/week" className={linkClass}>
            Calendar
          </Link>
          <Link to="/balance" className={linkClass}>
            Goals
          </Link>
          <Link to="/reflection" className={linkClass}>
            Weekly review
          </Link>
        </div>
      </>
    );
  }

  return (
    <section
      aria-label={`${info.label} mode`}
      className="space-y-5 rounded-2xl border border-line bg-cream shadow-card p-5"
    >
      <div>
        <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-olive">
          {info.label} mode
        </p>
        <p className="text-[14px] text-inksoft">{info.blurb}</p>
      </div>
      {body}
    </section>
  );
}
