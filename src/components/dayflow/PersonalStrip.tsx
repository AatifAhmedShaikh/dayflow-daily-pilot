import { CalendarDays, Flame, Sparkles, Target, Zap } from "lucide-react";
import { useState, type ReactNode } from "react";

import { useUi, useUpdateUi, type FocusSession, type Task } from "@/lib/api";
import { bestWindow, workRhythm } from "@/lib/analytics";
import { useCategories } from "@/lib/categories";
import type { BalanceRow } from "@/lib/balance";
import type { DayEvent } from "@/lib/calendar";
import { streakDays } from "@/lib/personal";
import { addDays, toMinutes } from "@/lib/time";
import type { Gap } from "@/lib/scheduler";

function Tile({
  icon,
  title,
  note,
  action,
}: {
  icon: ReactNode;
  title: string;
  note: string;
  action?: ReactNode;
}) {
  return (
    <li className="flex min-w-0 items-start gap-2.5 rounded-2xl border border-line bg-cream p-3">
      <span className="mt-0.5 shrink-0">{icon}</span>
      <span className="min-w-0">
        <span className="block text-[14px] font-bold leading-snug">{title}</span>
        <span className="block text-[12px] leading-snug text-inksoft">{note}</span>
        {action}
      </span>
    </li>
  );
}

/** A few things DayFlow knows about you, at the top of your day. */
export function PersonalStrip({
  name,
  date,
  now,
  recent,
  focus,
  freeToday,
  balance,
  allDay,
  onProtect,
}: {
  name: string;
  date: string;
  now: number;
  /** the last two weeks of tasks */
  recent: Task[];
  focus: FocusSession[];
  /** free stretches left today */
  freeToday: Gap[];
  balance: BalanceRow[];
  allDay: DayEvent[];
  onProtect: (start: number, end: number) => void;
}) {
  const streak = streakDays(recent, date);
  const yesterday = recent.filter((t) => t.date === addDays(date, -1) && t.status !== "skipped");
  const yesterdayDone = yesterday.filter((t) => t.status === "done").length;
  const best = bestWindow(workRhythm(recent, focus).byHour);
  const bestStart = best ? toMinutes(best.start) : 0;
  const bestFree =
    !!best &&
    bestStart + 60 > now &&
    freeToday.some((g) => Math.min(g.end, bestStart + 120) - Math.max(g.start, bestStart) >= 60);
  const categories = useCategories();
  const goal =
    balance.find((r) => r.status === "behind") ?? [...balance].sort((a, b) => a.pct - b.pct)[0];

  return (
    <div className="space-y-3">
      <Intention date={date} name={name} />
      {allDay.length > 0 && (
        <p className="flex flex-wrap items-center gap-1.5 text-[13px]">
          <CalendarDays size={15} className="text-sky" aria-hidden />
          <span className="text-inksoft">All day:</span>
          {allDay.map((e) => (
            <span key={e.id} className="rounded-full bg-sky/15 px-2.5 py-0.5 font-semibold">
              {e.title}
            </span>
          ))}
        </p>
      )}
      <ul className="grid grid-cols-2 gap-2 lg:grid-cols-4" aria-label="About your days">
        <Tile
          icon={<Flame size={18} className={streak ? "text-rose" : "text-inksoft"} aria-hidden />}
          title={
            streak >= 2 ? `${streak}-day streak` : streak === 1 ? "Streak started" : "No streak yet"
          }
          note={
            streak >= 2
              ? "Something finished every day. Keep it going."
              : streak === 1
                ? "Finish something tomorrow to make it two."
                : "Finish one thing today to start one."
          }
        />
        {yesterday.length > 0 ? (
          <Tile
            icon={<Sparkles size={18} className="text-amber" aria-hidden />}
            title={`${yesterdayDone} of ${yesterday.length} done yesterday`}
            note={
              yesterdayDone === yesterday.length
                ? `A clean sweep${name ? `, ${name}` : ""}.`
                : yesterdayDone
                  ? "Progress is progress."
                  : "A fresh start today."
            }
          />
        ) : (
          <Tile
            icon={<Sparkles size={18} className="text-amber" aria-hidden />}
            title="A fresh page"
            note="Nothing was planned yesterday."
          />
        )}
        <Tile
          icon={<Zap size={18} className="text-olive" aria-hidden />}
          title={best ? `Best focus ${best.start}-${best.end}` : "Learning your rhythm"}
          note={
            best
              ? bestFree
                ? "It's free today."
                : bestStart + 120 <= now
                  ? "That window has passed for today."
                  : "It's booked today."
              : "Finish a few timed tasks and DayFlow will spot your best hours."
          }
          action={
            bestFree && (
              <button
                onClick={() => onProtect(bestStart, bestStart + 90)}
                className="mt-1 text-[12px] font-semibold text-olive underline"
              >
                Protect it
              </button>
            )
          }
        />
        <Tile
          icon={<Target size={18} className="text-sky" aria-hidden />}
          title={goal ? `${goal.actual} of ${goal.target} ${goal.unit}` : "No weekly goals"}
          note={
            goal
              ? `${categories.find(goal.categoryKey).name} this week${goal.status === "behind" ? ", behind pace" : ""}.`
              : "Set one on the Balance page."
          }
        />
      </ul>
    </div>
  );
}

/** One line you set for the day, shown under your greeting. */
function Intention({ date, name }: { date: string; name: string }) {
  const { ui } = useUi();
  const update = useUpdateUi();
  const today = ui.intention?.date === date ? ui.intention.text : "";
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");

  if (editing)
    return (
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          update.save({ intention: text.trim() ? { date, text: text.trim() } : null });
          setEditing(false);
        }}
      >
        <input
          autoFocus
          value={text}
          maxLength={120}
          onChange={(e) => setText(e.target.value)}
          aria-label="Today's intention"
          placeholder="Stay calm and finish the lab report"
          className="h-10 min-w-0 flex-1 rounded-xl border border-line bg-paper px-3 text-[14px] outline-none focus:border-ink"
        />
        <button className="h-10 rounded-full bg-ink px-4 text-[13px] font-semibold text-cream">
          Save
        </button>
      </form>
    );
  return today ? (
    <p className="flex items-baseline gap-2 text-[15px]">
      <span className="text-[11px] font-bold uppercase tracking-[0.16em] text-olive">
        Today's intention
      </span>
      <span className="min-w-0 flex-1 font-semibold">{today}</span>
      <button
        onClick={() => {
          setText(today);
          setEditing(true);
        }}
        className="text-[12px] text-inksoft underline"
      >
        Edit
      </button>
    </p>
  ) : (
    <button
      onClick={() => {
        setText("");
        setEditing(true);
      }}
      className="text-[14px] font-semibold text-olive underline"
    >
      Set an intention for today{name ? `, ${name}` : ""}
    </button>
  );
}
