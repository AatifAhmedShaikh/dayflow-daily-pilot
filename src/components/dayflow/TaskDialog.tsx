import { useEffect, useState } from "react";
import { Plus, X } from "lucide-react";
import { toast } from "sonner";
import { DFButton } from "@/components/dayflow/Button";
import { CategoryPicker } from "./Categories";
import { categoryPayload } from "@/lib/categories";
import { usePrefs, useTaskMutations, type Category, type Task } from "@/lib/api";
import { readReminderSettings } from "@/lib/notifications";
import {
  addDays,
  fmtTime,
  fromMinutes,
  isoDate,
  longDate,
  nowMinutes,
  readWhen,
  toMinutes,
} from "@/lib/time";

export type TaskDraft = {
  id?: string;
  title: string;
  description: string;
  date: string;
  start_time: string;
  end_time: string;
  category: Category;
  category_key?: string;
  priority: number;
  /** null = default lead from settings, -1 = no reminder */
  remind_before: number | null;
};

/** Columns to write for a draft, shared by every screen that adds or edits tasks. */
export function draftPayload(d: TaskDraft) {
  return {
    title: d.title.trim(),
    description: d.description.trim() || null,
    date: d.date,
    start_time: d.start_time,
    end_time: d.end_time,
    category: d.category,
    category_key: d.category_key ?? d.category,
    priority: d.priority,
    remind_before: d.remind_before,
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

export function emptyDraft(date: string, start = "18:00", end = "19:00"): TaskDraft {
  return {
    title: "",
    description: "",
    date,
    start_time: start,
    end_time: end,
    category: "personal",
    priority: 2,
    remind_before: null,
  };
}

export function draftFromTask(t: Task): TaskDraft {
  return {
    id: t.id,
    title: t.title,
    description: t.description ?? "",
    date: t.date,
    start_time: fmtTime(t.start_time) || "18:00",
    end_time: fmtTime(t.end_time) || "19:00",
    category: t.category,
    category_key: t.category_key ?? t.category,
    priority: t.priority,
    remind_before: t.remind_before,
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
  const lead = readReminderSettings(usePrefs().data).lead_minutes;

  useEffect(() => {
    setValue(draft);
    setNotesOpen(false);
  }, [draft]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    if (draft) document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [draft, onClose]);

  if (!draft || !value) return null;

  const set = <K extends keyof TaskDraft>(key: K, v: TaskDraft[K]) =>
    setValue({ ...value, [key]: v });

  // "Gym tomorrow at 6pm" offers to fill the date and time; one tap applies it
  const today = isoDate();
  const when = value.id ? null : readWhen(value.title, today);
  const picked = when && {
    ...value,
    title: when.title,
    date: when.date ?? value.date,
    start_time: when.start ?? value.start_time,
    end_time: fromMinutes(
      toMinutes(when.start ?? value.start_time) +
        (when.minutes ??
          Math.max(15, toMinutes(value.end_time) - toMinutes(value.start_time) || 60)),
    ),
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-end justify-center bg-ink/30 p-0 sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={value.id ? "Edit task" : "Add task"}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="max-h-[92dvh] w-full max-w-lg overflow-y-auto overscroll-contain rounded-t-3xl border-t-[3px] border-ink bg-cream sm:rounded-3xl sm:border-2">
        <div className="sticky top-0 z-10 bg-cream px-5 pb-2 pt-3 sm:px-6 sm:pt-5">
          <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-line sm:hidden" aria-hidden />
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-[20px] font-extrabold">{value.id ? "Edit" : "Add to your day"}</h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="grid size-9 shrink-0 place-items-center rounded-full bg-ink/5 text-ink transition-colors hover:bg-ink/10"
            >
              <X size={18} aria-hidden />
            </button>
          </div>
        </div>
        <form
          className="space-y-5 px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-2 sm:px-6 sm:pb-6"
          onSubmit={(e) => {
            e.preventDefault();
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
              className="-mt-3 inline-flex min-h-9 items-center rounded-full border border-olive/40 bg-olive/8 px-3.5 text-[13px] font-semibold text-ink hover:bg-olive/15"
            >
              Set to{" "}
              {picked.date === today
                ? "today"
                : picked.date === addDays(today, 1)
                  ? "tomorrow"
                  : longDate(picked.date)}
              , {picked.start_time} to {picked.end_time}
            </button>
          )}

          <div>
            <span className={labelClass}>Kind</span>
            <CategoryPicker
              value={value.category_key ?? value.category}
              onChange={(key) => setValue({ ...value, ...categoryPayload(key) })}
              className="h-11 rounded-xl px-3 text-[15px]"
            />
          </div>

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
            <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
              <input
                type="time"
                required
                aria-label="Starts"
                value={value.start_time}
                onChange={(e) => set("start_time", e.target.value)}
                className={inputClass}
              />
              <span className="text-[13px] text-inksoft">to</span>
              <input
                type="time"
                required
                aria-label="Ends"
                value={value.end_time}
                onChange={(e) => set("end_time", e.target.value)}
                className={inputClass}
              />
            </div>
          </fieldset>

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
              className="text-[14px] font-semibold text-inksoft underline"
            >
              + Add a note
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
      </div>
    </div>
  );
}

const leadText = (m: number) =>
  m === 0 ? "at start" : m === 60 ? "1 hour before" : `${m} min before`;

const labelClass =
  "mb-1.5 block text-[12px] font-semibold uppercase tracking-[0.14em] text-inksoft";
const inputClass =
  "h-11 w-full rounded-xl border border-line bg-paper px-3 text-[15px] text-ink outline-none focus:border-ink";

/** "+ Add" that works from any screen: defaults to the next full hour today. */
export function QuickAddButton({ compact = false }: { compact?: boolean }) {
  const [draft, setDraft] = useState<TaskDraft | null>(null);
  const taskM = useTaskMutations();
  const open = () => {
    const start = Math.min(22 * 60, (Math.floor(nowMinutes() / 60) + 1) * 60);
    setDraft(emptyDraft(isoDate(), fromMinutes(start), fromMinutes(start + 60)));
  };
  const save = (d: TaskDraft) => {
    if (d.start_time >= d.end_time) {
      toast.error("The end time needs to be after the start time.");
      return;
    }
    taskM.create.mutate(
      { ...draftPayload(d), source: "manual", status: "planned" },
      {
        onSuccess: () => {
          setDraft(null);
          toast.success(
            d.date === isoDate() ? `Added at ${d.start_time}.` : `Added to ${longDate(d.date)}.`,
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
        className={compact ? "max-sm:w-9 max-sm:px-0" : ""}
        onClick={open}
      >
        <Plus size={15} aria-hidden />
        <span className={compact ? "max-sm:sr-only" : ""}>Add</span>
      </DFButton>
      <TaskDialog draft={draft} onClose={() => setDraft(null)} onSave={save} />
    </>
  );
}
