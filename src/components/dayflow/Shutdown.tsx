import { useEffect, useState } from "react";
import { toast } from "sonner";

import { DFButton } from "@/components/dayflow/Button";
import { useTaskMutations, type Block, type Task } from "@/lib/api";
import { nextFreeSlot, taskSpan, type Gap } from "@/lib/scheduler";
import { addDays, fmtTime, toMinutes } from "@/lib/time";
import { haptic } from "@/lib/haptics";
import { toastUndo } from "@/lib/undo";

type Choice = "keep" | "tomorrow" | "date" | "drop";

export const closedKey = (date: string) => `dayflow:closed:${date}`;

/**
 * End-of-day review: see what got done, send what didn't somewhere sensible,
 * name tomorrow's top 3 and close the day. Everything has a default, so one
 * click is enough, and anything still ahead today stays where it is.
 */
export function Shutdown({
  open,
  onClose,
  date,
  now,
  name,
  tasks,
  tomorrowBlocks,
  tomorrowTasks,
  wake,
  sleep,
}: {
  open: boolean;
  onClose: () => void;
  date: string;
  /** minutes past midnight when closing today, otherwise null */
  now: number | null;
  name: string;
  tasks: Task[];
  tomorrowBlocks: Block[];
  tomorrowTasks: Task[];
  wake: string;
  sleep: string;
}) {
  const taskM = useTaskMutations();
  const tomorrow = addDays(date, 1);
  const done = tasks.filter((t) => t.status === "done");
  const running = tasks.filter((t) => t.status === "in_progress");
  const open_ = tasks.filter((t) => t.status === "planned" || t.status === "paused");
  const [choice, setChoice] = useState<Record<string, Choice>>({});
  const [pickDate, setPickDate] = useState<Record<string, string>>({});
  const [priorities, setPriorities] = useState(["", "", ""]);
  const [busy, setBusy] = useState(false);
  const ahead = (t: Task) => now !== null && !!t.start_time && toMinutes(t.start_time) > now;
  // a repeating task comes back on its next day by itself, so leaving it is the default
  const choiceOf = (t: Task): Choice =>
    choice[t.id] ?? (ahead(t) ? "keep" : t.series_id ? "drop" : "tomorrow");

  useEffect(() => {
    if (!open) return;
    setChoice({});
    setPickDate({});
    setPriorities(["", "", ""]);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  async function closeDay() {
    haptic([12, 50, 20]);
    setBusy(true);
    // tomorrow fills up as we go, so moved tasks and new priorities never overlap
    const taken: Gap[] = [];
    const place = (minutes: number, preferred: number | null) => {
      const slot =
        nextFreeSlot(
          tomorrowBlocks,
          tomorrowTasks,
          wake,
          sleep,
          minutes,
          preferred === null ? null : preferred - 5,
          taken,
        ) ?? nextFreeSlot(tomorrowBlocks, tomorrowTasks, wake, sleep, minutes, null, taken);
      if (slot) taken.push({ start: toMinutes(slot.start), end: toMinutes(slot.end) + 10 });
      return slot;
    };

    const jobs: Promise<unknown>[] = [];
    let moved = 0;
    for (const t of open_) {
      const c = choiceOf(t);
      if (c === "keep") continue;
      const to = pickDate[t.id];
      if (c === "drop") {
        jobs.push(taskM.update.mutateAsync({ id: t.id, status: "skipped" }));
      } else if (c === "date" && to && to > tomorrow) {
        jobs.push(taskM.update.mutateAsync({ id: t.id, date: to }));
        moved++;
      } else {
        const span = taskSpan(t);
        const slot = span ? place(span.end - span.start, span.start) : null;
        jobs.push(
          taskM.update.mutateAsync({
            id: t.id,
            date: tomorrow,
            ...(slot ? { start_time: slot.start, end_time: slot.end } : {}),
          }),
        );
        moved++;
      }
    }
    const named = priorities.map((p) => p.trim()).filter(Boolean);
    for (const title of named) {
      const slot = place(45, null);
      jobs.push(
        taskM.create.mutateAsync({
          title,
          date: tomorrow,
          start_time: slot?.start ?? null,
          end_time: slot?.end ?? null,
          category: "personal",
          category_key: "personal",
          priority: 1,
          source: "manual",
          status: "planned",
        }),
      );
    }

    try {
      const results = await Promise.all(jobs);
      const created = results.slice(results.length - named.length) as { id: string }[];
      const before = open_.map((t) => ({
        id: t.id,
        date: t.date,
        start_time: t.start_time,
        end_time: t.end_time,
        status: t.status,
      }));
      try {
        localStorage.setItem(closedKey(date), "1");
      } catch {
        /* private mode */
      }
      const parts = [
        `${done.length} done`,
        moved && `${moved} moved on`,
        named.length && `top ${named.length} set for tomorrow`,
      ].filter(Boolean);
      toastUndo(
        `Day closed: ${parts.join(", ")}. Rest well${name ? `, ${name}` : ""}.`,
        async () => {
          try {
            localStorage.removeItem(closedKey(date));
          } catch {
            /* private mode */
          }
          await Promise.all([
            ...before.map(({ id, ...was }) => taskM.update.mutateAsync({ id, ...was })),
            ...created.map((c) => taskM.remove.mutateAsync(c.id)),
          ]);
          toast("Back as it was.");
        },
      );
      onClose();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-40 flex items-end justify-center bg-ink/30 sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Daily shutdown"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-cream p-5 shadow-2xl sm:rounded-3xl sm:p-6">
        <h2 className="text-[22px] font-extrabold">Close the day</h2>

        <p className="mt-4 text-[11px] font-bold uppercase tracking-[0.16em] text-olive">
          Done today · {done.length}
        </p>
        {done.length ? (
          <ul className="mt-1 space-y-0.5 text-[14px]">
            {done.map((t) => (
              <li key={t.id}>✓ {t.title}</li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-[14px] text-inksoft">
            Nothing ticked off. Tomorrow's a fresh go.
          </p>
        )}

        {running.length > 0 && (
          <p className="mt-3 rounded-lg bg-amber/15 px-3 py-2 text-[13px]">
            {running.map((t) => t.title).join(", ")} is still running. Finish or pause it from the
            card at the top.
          </p>
        )}

        {open_.length > 0 && (
          <>
            <p className="mt-5 text-[11px] font-bold uppercase tracking-[0.16em] text-inksoft">
              Not finished · {open_.length}
            </p>
            <ul className="mt-1 divide-y divide-line">
              {open_.map((t) => {
                const c = choiceOf(t);
                return (
                  <li key={t.id} className="py-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="min-w-0 flex-1 text-[14px] font-semibold">
                        {t.title}
                        {t.start_time && (
                          <span className="ml-1.5 font-normal text-inksoft tnum">
                            {fmtTime(t.start_time)}
                          </span>
                        )}
                      </span>
                      <select
                        aria-label={`What to do with ${t.title}`}
                        value={c}
                        onChange={(e) => setChoice({ ...choice, [t.id]: e.target.value as Choice })}
                        className="h-9 rounded-lg border border-line bg-paper px-2 text-[13px]"
                      >
                        <option value="keep">Keep today</option>
                        <option value="tomorrow">Tomorrow</option>
                        <option value="date">Pick a day</option>
                        <option value="drop">Drop it</option>
                      </select>
                    </div>
                    {c === "date" && (
                      <input
                        type="date"
                        aria-label={`New day for ${t.title}`}
                        min={addDays(date, 1)}
                        value={pickDate[t.id] ?? ""}
                        onChange={(e) => setPickDate({ ...pickDate, [t.id]: e.target.value })}
                        className="mt-2 h-9 rounded-lg border border-line bg-paper px-2 text-[13px]"
                      />
                    )}
                  </li>
                );
              })}
            </ul>
          </>
        )}

        <p className="mt-5 text-[11px] font-bold uppercase tracking-[0.16em] text-inksoft">
          Tomorrow's top 3
        </p>
        <div className="mt-1.5 space-y-2">
          {priorities.map((p, i) => (
            <input
              key={i}
              value={p}
              maxLength={120}
              aria-label={`Top ${i + 1} for tomorrow`}
              placeholder={["The one thing that matters most", "Second", "Third"][i]}
              onChange={(e) =>
                setPriorities(priorities.map((x, j) => (j === i ? e.target.value : x)))
              }
              className="h-10 w-full rounded-lg border border-line bg-paper px-3 text-[14px]"
            />
          ))}
        </div>

        <div className="mt-6 flex gap-2">
          <DFButton block disabled={busy} onClick={closeDay}>
            {busy ? "Closing…" : "Close the day"}
          </DFButton>
          <DFButton variant="quiet" onClick={onClose}>
            Not yet
          </DFButton>
        </div>
      </div>
    </div>
  );
}
