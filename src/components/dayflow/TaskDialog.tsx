import { useEffect, useState } from "react";
import { Plus, X } from "lucide-react";
import { Sheet } from "./Sheet";
import { toast } from "sonner";
import { DFButton } from "@/components/dayflow/Button";
import { CategoryPicker } from "./Categories";
import { categoryPayload, useCategories } from "@/lib/categories";
import { usePrefs, useTaskMutations, useTasks, type Category, type Task } from "@/lib/api";
import { readReminderSettings } from "@/lib/notifications";
import {
  WEEKDAY_FULL,
  addDays,
  fmtTime,
  fromMinutes,
  isoDate,
  longDate,
  nowMinutes,
  readWhen,
  toMinutes,
  weekdayOf,
} from "@/lib/time";
import { DAY_SHORT, repeatLabel, stopSeries } from "@/lib/repeat";
import { readSteps, type Step } from "@/lib/steps";
import { useQueryClient } from "@tanstack/react-query";

export type TaskDraft = {
  id?: string;
  title: string;
  description: string;
  date: string;
  /** "" = any time that day */
  start_time: string;
  end_time: string;
  category: Category;
  category_key?: string;
  priority: number;
  /** null = default lead from settings, -1 = no reminder */
  remind_before: number | null;
  /** weekdays (0 = Sunday) a new task repeats on; empty = once */
  repeat: number[];
  /** set when this is one copy of a repeating task */
  series_id?: string | null;
  steps: Step[];
  /** minutes it takes when it has no set time; "" = not said */
  estimate?: string;
  /** space-separated words, without the # */
  tags?: string;
  /** the task this one waits for; "" = none */
  depends_on?: string;
};

const readTags = (text: string) =>
  [
    ...new Set(
      text
        .toLowerCase()
        .split(/[\s,#@]+/)
        .filter((w) => /^[a-z0-9_-]{1,30}$/.test(w)),
    ),
  ].slice(0, 10);

/** Columns to write for a draft, shared by every screen that adds or edits tasks. */
export function draftPayload(d: TaskDraft) {
  return {
    title: d.title.trim(),
    description: d.description.trim() || null,
    date: d.date,
    start_time: d.start_time || null,
    end_time: d.start_time
      ? d.end_time || fromMinutes(Math.min(toMinutes(d.start_time) + 60, 23 * 60 + 59))
      : null,
    category: d.category,
    category_key: d.category_key ?? d.category,
    priority: d.priority,
    remind_before: d.remind_before,
    steps: d.steps.filter((s) => s.title.trim()),
    estimate_minutes:
      !d.start_time && Number(d.estimate) >= 5
        ? Math.min(1440, Math.round(Number(d.estimate)))
        : null,
    tags: readTags(d.tags ?? ""),
    depends_on: d.depends_on || null,
    ...(d.repeat.length && !d.id ? { repeat: d.repeat } : {}),
  };
}

const REMINDERS: [string, number | null][] = [
  ["Default", null],
  ["At start", 0],
  ["5 min before", 5],
  ["10 min before", 10],
  ["15 min before", 15],
  ["30 min before", 30],
  ["1 hour before", 60],
  ["No reminder", -1],
];

/** No times means "any time that day", which is what most to-dos are. */
export function emptyDraft(date: string, start = "", end = ""): TaskDraft {
  return {
    title: "",
    description: "",
    date,
    start_time: start,
    end_time: end,
    category: "personal",
    priority: 2,
    remind_before: null,
    repeat: [],
    steps: [],
  };
}

export function draftFromTask(t: Task): TaskDraft {
  return {
    id: t.id,
    title: t.title,
    description: t.description ?? "",
    date: t.date,
    start_time: fmtTime(t.start_time),
    end_time: fmtTime(t.end_time),
    category: t.category,
    category_key: t.category_key ?? t.category,
    priority: t.priority,
    remind_before: t.remind_before,
    repeat: [],
    series_id: t.series_id,
    steps: readSteps(t.steps),
    estimate: t.estimate_minutes ? String(t.estimate_minutes) : "",
    tags: (t.tags ?? []).join(" "),
    depends_on: t.depends_on ?? "",
  };
}

export function TaskDialog({
  draft,
  onClose,
  onSave,
  onDelete,
}: {
  draft: TaskDraft | null;
  onClose: () => void;
  onSave: (d: TaskDraft) => void;
  onDelete?: (id: string) => void;
}) {
  const [value, setValue] = useState<TaskDraft | null>(draft);
  const [notesOpen, setNotesOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const categories = useCategories();
  const lead = readReminderSettings(usePrefs().data).lead_minutes;

  useEffect(() => {
    setValue(draft);
    setNotesOpen(false);
    setMoreOpen(false);
  }, [draft]);

  if (!value) return null;

  const set = <K extends keyof TaskDraft>(key: K, v: TaskDraft[K]) =>
    setValue({ ...value, [key]: v });

  // "Gym tomorrow at 6pm" offers to fill the date and time; one tap applies it
  const today = isoDate();
  const when = value.id ? null : readWhen(value.title, today);
  const start = when?.start ?? value.start_time;
  const length =
    when?.minutes ??
    (value.start_time && value.end_time
      ? Math.max(15, toMinutes(value.end_time) - toMinutes(value.start_time))
      : 60);
  const picked = when && {
    ...value,
    title: when.title,
    date: when.date ?? value.date,
    // an any-time task stays any time unless a time was typed
    start_time: start,
    end_time: start ? fromMinutes(Math.min(toMinutes(start) + length, 23 * 60 + 59)) : "",
  };

  return (
    <Sheet open={!!draft} onClose={onClose} title={value.id ? "Edit" : "Add to your day"}>
      <form
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (value.start_time && value.end_time && value.start_time >= value.end_time) {
            toast.error("The end time needs to be after the start time.");
            return;
          }
          onSave(value);
        }}
      >
        <label className="block">
          <span className={labelClass}>What is it?</span>
          <input
            autoFocus
            required
            value={value.title}
            onChange={(e) => set("title", e.target.value)}
            placeholder="Revise graph algorithms tomorrow at 5pm"
            className={inputClass}
          />
        </label>
        {picked && (
          <button
            type="button"
            onClick={() => setValue(picked)}
            className="-mt-3 inline-flex min-h-9 items-center rounded-full border border-olive/40 bg-olive/8 px-3.5 text-meta font-semibold text-ink hover:bg-olive/15"
          >
            Set to{" "}
            {picked.date === today
              ? "today"
              : picked.date === addDays(today, 1)
                ? "tomorrow"
                : longDate(picked.date)}
            {picked.start_time && `, ${picked.start_time} to ${picked.end_time}`}
          </button>
        )}

        <fieldset className="space-y-2">
          <legend className={labelClass}>When</legend>
          <input
            type="date"
            required
            aria-label="Date"
            value={value.date}
            onChange={(e) => set("date", e.target.value)}
            className={inputClass}
          />
          <div role="radiogroup" aria-label="Time" className="flex gap-1 rounded-full bg-ink/6 p-1">
            {(["any", "set"] as const).map((k) => {
              const on = (k === "set") === !!value.start_time;
              return (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => {
                    if (k === "any") setValue({ ...value, start_time: "", end_time: "" });
                    else if (!value.start_time) {
                      const start = Math.min(22 * 60, (Math.floor(nowMinutes() / 60) + 1) * 60);
                      setValue({
                        ...value,
                        start_time: fromMinutes(start),
                        end_time: fromMinutes(start + 60),
                      });
                    }
                  }}
                  className={`h-9 flex-1 rounded-full text-body-sm font-semibold transition-colors ${
                    on ? "bg-cream text-ink shadow-sm" : "text-inksoft"
                  }`}
                >
                  {k === "any" ? "Any time" : "Set a time"}
                </button>
              );
            })}
          </div>
          {value.start_time && (
            <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
              <input
                type="time"
                required
                aria-label="Starts"
                value={value.start_time}
                onChange={(e) => set("start_time", e.target.value)}
                className={inputClass}
              />
              <span className="text-meta text-inksoft">to</span>
              <input
                type="time"
                aria-label="Ends"
                value={value.end_time}
                onChange={(e) => set("end_time", e.target.value)}
                className={inputClass}
              />
            </div>
          )}
        </fieldset>

        <StepsEditor steps={value.steps} onChange={(steps) => set("steps", steps)} />

        {moreOpen ? (
          <>
            <div>
              <span className={labelClass}>Kind</span>
              <CategoryPicker
                value={value.category_key ?? value.category}
                onChange={(key) => setValue({ ...value, ...categoryPayload(key) })}
                className="h-11 rounded-xl px-3 text-body"
              />
            </div>

            {!value.start_time && (
              <label className="block">
                <span className={labelClass}>How long it takes</span>
                <select
                  value={value.estimate ?? ""}
                  onChange={(e) => set("estimate", e.target.value)}
                  className={inputClass}
                >
                  <option value="">Not sure</option>
                  {[15, 30, 45, 60, 90, 120, 180, 240, 360].map((m) => (
                    <option key={m} value={m}>
                      {m < 60 ? `${m} min` : `${m / 60} ${m === 60 ? "hour" : "hours"}`}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <label className="block">
              <span className={labelClass}>Tags</span>
              <input
                value={value.tags ?? ""}
                onChange={(e) => set("tags", e.target.value)}
                placeholder="essay deep-work"
                className={inputClass}
              />
            </label>

            <WaitsOn
              id={value.id}
              date={value.date}
              value={value.depends_on ?? ""}
              onChange={(v) => set("depends_on", v)}
            />

            {value.start_time && (
              <label className="block">
                <span className={labelClass}>Remind me</span>
                <select
                  value={String(value.remind_before)}
                  onChange={(e) =>
                    set("remind_before", e.target.value === "null" ? null : Number(e.target.value))
                  }
                  className={inputClass}
                >
                  {REMINDERS.map(([text, minutes]) => (
                    <option key={text} value={String(minutes)}>
                      {minutes === null ? `${text} (${leadText(lead)})` : text}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {value.id ? (
              value.series_id && (
                <StopRepeating seriesId={value.series_id} from={value.date} onDone={onClose} />
              )
            ) : (
              <div>
                <span className={labelClass}>Repeat</span>
                <select
                  aria-label="Repeat"
                  value={repeatChoice(value.repeat, value.date)}
                  onChange={(e) => {
                    const c = e.target.value;
                    const wd = weekdayOf(value.date);
                    set(
                      "repeat",
                      c === "none"
                        ? []
                        : c === "daily"
                          ? [0, 1, 2, 3, 4, 5, 6]
                          : c === "weekdays"
                            ? [1, 2, 3, 4, 5]
                            : c === "weekly"
                              ? [wd]
                              : value.repeat.length
                                ? value.repeat
                                : [wd],
                    );
                  }}
                  className={inputClass}
                >
                  <option value="none">Doesn't repeat</option>
                  <option value="daily">Every day</option>
                  <option value="weekdays">Every weekday</option>
                  <option value="weekly">Every {WEEKDAY_FULL[weekdayOf(value.date)]}</option>
                  <option value="custom">Choose days</option>
                </select>
                {repeatChoice(value.repeat, value.date) === "custom" && (
                  <div role="group" aria-label="Days" className="mt-2 flex flex-wrap gap-1.5">
                    {[1, 2, 3, 4, 5, 6, 0].map((wd) => {
                      const on = value.repeat.includes(wd);
                      return (
                        <button
                          key={wd}
                          type="button"
                          aria-pressed={on}
                          onClick={() =>
                            set(
                              "repeat",
                              on ? value.repeat.filter((d) => d !== wd) : [...value.repeat, wd],
                            )
                          }
                          className={`h-9 min-w-[46px] rounded-full px-2.5 text-meta font-semibold ${
                            on ? "bg-ink text-cream" : "border border-line text-inksoft"
                          }`}
                        >
                          {DAY_SHORT[wd]}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {notesOpen || value.description ? (
              <label className="block">
                <span className={labelClass}>Notes</span>
                <textarea
                  autoFocus={notesOpen && !value.description}
                  value={value.description}
                  onChange={(e) => set("description", e.target.value)}
                  rows={2}
                  className={`${inputClass} h-auto py-2`}
                />
              </label>
            ) : (
              <button
                type="button"
                onClick={() => setNotesOpen(true)}
                className="text-body-sm font-semibold text-inksoft underline"
              >
                + Add a note
              </button>
            )}
          </>
        ) : (
          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            className="flex w-full items-center justify-between rounded-xl border border-line px-3 py-2.5 text-left text-body-sm"
          >
            <span>
              <span className="font-semibold">More options</span>
              <span className="block text-meta text-inksoft">
                {categories.find(value.category_key ?? value.category).name}
                {value.start_time &&
                  ` · ${value.remind_before === -1 ? "no reminder" : `reminder ${value.remind_before === null ? leadText(lead) : leadText(value.remind_before)}`}`}
                {value.repeat.length > 0 && ` · ${repeatLabel(value.repeat).toLowerCase()}`}
                {value.series_id && " · repeats"}
                {value.description && " · note"}
              </span>
            </span>
            <span className="text-inksoft" aria-hidden>
              ›
            </span>
          </button>
        )}

        <div className="flex items-center gap-2 pt-1">
          <DFButton type="submit" className="flex-1">
            Save
          </DFButton>
          <DFButton variant="quiet" onClick={onClose}>
            Cancel
          </DFButton>
          {value.id && onDelete && (
            <DFButton
              variant="danger"
              onClick={() => {
                if (value.id) onDelete(value.id);
              }}
            >
              Delete
            </DFButton>
          )}
        </div>
      </form>
    </Sheet>
  );
}

/** Break a task into smaller steps. Enter adds the next one. */
/** Another task this one can't start before: picked from what's open around its day. */
function WaitsOn({
  id,
  date,
  value,
  onChange,
}: {
  id: string | undefined;
  date: string;
  value: string;
  onChange: (v: string) => void;
}) {
  const tasks = useTasks(addDays(date, -14), date);
  const options = (tasks.data ?? [])
    .filter((t) => t.id !== id && (t.status !== "done" || t.id === value) && t.status !== "skipped")
    .sort((a, b) => b.date.localeCompare(a.date));
  return (
    <label className="block">
      <span className={labelClass}>Do this after</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} className={inputClass}>
        <option value="">Nothing, it can start any time</option>
        {options.map((t) => (
          <option key={t.id} value={t.id}>
            {t.title} ({t.date === date ? "same day" : longDate(t.date)})
          </option>
        ))}
      </select>
    </label>
  );
}

function StepsEditor({ steps, onChange }: { steps: Step[]; onChange: (s: Step[]) => void }) {
  const [open, setOpen] = useState(false);
  const [next, setNext] = useState("");
  if (!steps.length && !open)
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="text-body-sm font-semibold text-inksoft underline"
      >
        + Break it into steps
      </button>
    );
  const add = () => {
    const title = next.trim();
    if (!title) return;
    onChange([...steps, { id: crypto.randomUUID(), title, done: false }]);
    setNext("");
  };
  const put = (id: string, patch: Partial<Step>) =>
    onChange(steps.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  return (
    <fieldset>
      <legend className={labelClass}>
        Steps{steps.length > 0 && ` · ${steps.filter((s) => s.done).length} of ${steps.length}`}
      </legend>
      <ul className="space-y-1.5">
        {steps.map((s) => (
          <li key={s.id} className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={s.done}
              onChange={(e) => put(s.id, { done: e.target.checked })}
              aria-label={`Done: ${s.title}`}
              className="size-5 shrink-0 accent-olive"
            />
            <input
              value={s.title}
              onChange={(e) => put(s.id, { title: e.target.value })}
              aria-label="Step"
              className={`field-sm min-w-0 flex-1 ${s.done ? "text-inksoft line-through" : ""}`}
            />
            <button
              type="button"
              onClick={() => onChange(steps.filter((x) => x.id !== s.id))}
              aria-label={`Remove ${s.title}`}
              className="grid size-8 shrink-0 place-items-center rounded-full text-inksoft hover:bg-ink/5"
            >
              <X size={15} aria-hidden />
            </button>
          </li>
        ))}
      </ul>
      <input
        autoFocus={open && !steps.length}
        value={next}
        onChange={(e) => setNext(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          add();
        }}
        onBlur={add}
        placeholder={steps.length ? "Add another step" : "First step"}
        aria-label="New step"
        className="field-sm mt-1.5 w-full"
      />
    </fieldset>
  );
}

const leadText = (m: number) =>
  m === 0 ? "at start" : m === 60 ? "1 hour before" : `${m} min before`;

const labelClass = "field-label";
const inputClass = "field w-full";

/** "+ Add" that works from any screen: defaults to the next full hour today. */
export function QuickAddButton({ compact = false }: { compact?: boolean }) {
  const [draft, setDraft] = useState<TaskDraft | null>(null);
  const taskM = useTaskMutations();
  const open = () => setDraft(emptyDraft(isoDate()));
  // "c" anywhere outside a text box starts something new, like most planners
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "c" || e.metaKey || e.ctrlKey || e.altKey) return;
      if (
        (e.target as HTMLElement | null)?.closest?.(
          "input, textarea, select, [contenteditable], [role=dialog]",
        )
      )
        return;
      e.preventDefault();
      setDraft(emptyDraft(isoDate()));
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  const save = (d: TaskDraft) => {
    taskM.create.mutate(
      { ...draftPayload(d), source: "manual", status: "planned" },
      {
        onSuccess: () => {
          setDraft(null);
          toast.success(
            d.date !== isoDate()
              ? `Added to ${longDate(d.date)}.`
              : d.start_time
                ? `Added at ${d.start_time}.`
                : "Added to today.",
          );
        },
        onError: (e) => toast.error(e.message),
      },
    );
  };
  return (
    <>
      <DFButton
        size={compact ? "sm" : "md"}
        className={compact ? "max-sm:px-3 min-[900px]:h-10" : ""}
        onClick={open}
        aria-keyshortcuts="C"
        title="Add (C)"
      >
        <Plus size={16} strokeWidth={2.25} aria-hidden />
        Add
      </DFButton>
      <TaskDialog draft={draft} onClose={() => setDraft(null)} onSave={save} />
    </>
  );
}

function repeatChoice(days: number[], date: string) {
  const key = [...days].sort().join();
  if (!days.length) return "none";
  if (key === "0,1,2,3,4,5,6") return "daily";
  if (key === "1,2,3,4,5") return "weekdays";
  if (key === String(weekdayOf(date))) return "weekly";
  return "custom";
}

/** On a copy of a repeating task: end the repeat from this day on. */
function StopRepeating({
  seriesId,
  from,
  onDone,
}: {
  seriesId: string;
  from: string;
  onDone: () => void;
}) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl bg-paper px-3 py-2.5">
      <span className="text-body-sm">This task repeats.</span>
      <DFButton
        size="sm"
        variant="quiet"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await stopSeries(seriesId, from);
            await qc.invalidateQueries({ queryKey: ["tasks"] });
            toast.success("It won't repeat any more. Days already done stay as they are.");
            onDone();
          } catch (e) {
            toast.error((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        Stop repeating from here
      </DFButton>
    </div>
  );
}
