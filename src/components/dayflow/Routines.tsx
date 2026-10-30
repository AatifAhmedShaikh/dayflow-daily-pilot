import { useState } from "react";
import { toast } from "sonner";

import {
  checklistItems,
  useChecklistMutations,
  useChecklistRuns,
  useChecklists,
  useUi,
  useUpdateUi,
  type Checklist,
} from "@/lib/api";
import { haptic } from "@/lib/haptics";
import { partOfDay, type Routine } from "@/lib/modes";
import { weekdayOf } from "@/lib/time";

const LABEL = { morning: "Morning", afternoon: "Afternoon", evening: "Evening" } as const;
const DAYS = {
  every: [0, 1, 2, 3, 4, 5, 6],
  weekdays: [1, 2, 3, 4, 5],
  weekends: [0, 6],
} as const;

/** Today's ticks for one checklist. */
export function useRun(list: Checklist, date: string) {
  const m = useChecklistMutations();
  const runs = useChecklistRuns(date);
  const items = checklistItems(list);
  const run = (runs.data ?? []).find((r) => r.checklist_id === list.id);
  const done = new Set(Array.isArray(run?.done) ? (run.done as number[]) : []);
  const save = (next: Set<number>) =>
    m.tick.mutate(
      { checklist_id: list.id, date, done: [...next].sort((a, b) => a - b) },
      {
        onSuccess: () => {
          if (next.size === items.length && items.length) toast.success(`${list.title}: all done.`);
        },
      },
    );
  const tick = (i: number) => {
    const next = new Set(done);
    if (next.has(i)) next.delete(i);
    else next.add(i);
    haptic(next.has(i) ? [12, 40, 16] : 8);
    save(next);
  };
  return { items, done, tick, reset: () => save(new Set()) };
}

/** The progress bar and the tick list. */
export function RoutineTicks({ list, date }: { list: Checklist; date: string }) {
  const { items, done, tick } = useRun(list, date);
  return (
    <>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-line">
        <div
          className="h-full rounded-full bg-olive transition-[width]"
          style={{ width: `${items.length ? (done.size / items.length) * 100 : 0}%` }}
        />
      </div>
      <ul className="mt-3 space-y-1">
        {items.map((item, i) => (
          <li key={`${i}-${item}`}>
            <label className="flex cursor-pointer items-center gap-3 rounded-lg px-1 py-1.5 text-body hover:bg-ink/5">
              <input
                type="checkbox"
                checked={done.has(i)}
                onChange={() => tick(i)}
                className="size-4 accent-[var(--olive)]"
              />
              <span className={done.has(i) ? "text-inksoft line-through" : ""}>{item}</span>
            </label>
          </li>
        ))}
      </ul>
    </>
  );
}

/** "Show on Today" for a checklist: which part of the day, and which days. */
export function RoutineSchedule({ title }: { title: string }) {
  const { ui } = useUi();
  const updateUi = useUpdateUi();
  const mine = ui.routines.find((r) => r.title === title);
  const days =
    (Object.keys(DAYS) as (keyof typeof DAYS)[]).find(
      (k) => mine && [...mine.days].sort().join() === [...DAYS[k]].sort().join(),
    ) ?? "every";
  const save = (when: string, d: keyof typeof DAYS) =>
    updateUi.save((cur) => ({
      routines: [
        ...cur.routines.filter((r) => r.title !== title),
        ...(when === "off" ? [] : [{ title, when: when as Routine["when"], days: [...DAYS[d]] }]),
      ],
    }));
  return (
    <div className="mt-4 flex flex-wrap items-center gap-2 text-meta">
      <label className="flex items-center gap-2">
        <span className="font-semibold">Show on Today</span>
        <select
          value={mine?.when ?? "off"}
          onChange={(e) => save(e.target.value, days)}
          className="field-sm"
        >
          <option value="off">No</option>
          <option value="morning">Mornings</option>
          <option value="afternoon">Afternoons</option>
          <option value="evening">Evenings</option>
        </select>
      </label>
      {mine && (
        <select
          aria-label="Which days"
          value={days}
          onChange={(e) => save(mine.when, e.target.value as keyof typeof DAYS)}
          className="field-sm"
        >
          <option value="every">every day</option>
          <option value="weekdays">on weekdays</option>
          <option value="weekends">at weekends</option>
        </select>
      )}
    </div>
  );
}

/** The routines meant for right now, ready to tick through from Today. */
export function TodayRoutines({
  date,
  minute,
  wake,
  sleep,
}: {
  date: string;
  minute: number;
  wake: string;
  sleep: string;
}) {
  const { ui } = useUi();
  const lists = useChecklists();
  const part = partOfDay(minute, wake, sleep);
  const due = ui.routines
    .filter((r) => r.when === part && r.days.includes(weekdayOf(date)))
    .flatMap((r) => {
      const list = (lists.data ?? []).find((c) => c.title === r.title && c.active);
      return list ? [{ r, list }] : [];
    });
  if (!due.length) return null;
  return (
    <>
      {due.map(({ r, list }) => (
        <RoutineCard key={list.id} label={`${LABEL[r.when]} routine`} list={list} date={date} />
      ))}
    </>
  );
}

function RoutineCard({ label, list, date }: { label: string; list: Checklist; date: string }) {
  const { items, done } = useRun(list, date);
  const [open, setOpen] = useState(false);
  const finished = items.length > 0 && done.size === items.length;
  return (
    <section aria-label={`${label}: ${list.title}`} className="card p-5">
      <div className="flex flex-wrap items-center gap-3">
        <span className="min-w-0 flex-1">
          <span className="caps block text-olive">{label}</span>
          <span className="block text-lead font-bold">{list.title}</span>
          <span className="block text-meta text-inksoft tnum">
            {finished ? "All done for today." : `${done.size} of ${items.length} done`}
          </span>
        </span>
        {!finished && (
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className="h-9 rounded-full border border-line px-4 text-body-sm font-semibold hover:bg-ink/5"
          >
            {open ? "Hide" : done.size ? "Continue" : "Start"}
          </button>
        )}
      </div>
      {open && !finished && <RoutineTicks list={list} date={date} />}
    </section>
  );
}
