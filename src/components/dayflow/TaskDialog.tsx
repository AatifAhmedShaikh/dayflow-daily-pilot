import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { DFButton } from "@/components/dayflow/Button";
import { CategoryPicker } from "./Categories";
import { categoryPayload } from "@/lib/categories";
import { useTaskMutations, type Category, type Task } from "@/lib/api";
import { fmtTime, fromMinutes, isoDate, longDate, nowMinutes } from "@/lib/time";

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

  useEffect(() => setValue(draft), [draft]);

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
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-3xl border-t-[3px] border-ink bg-cream p-5 sm:rounded-3xl sm:border-2 sm:p-6">
        <h2 className="text-[22px] font-extrabold">{value.id ? "Edit" : "Add to your day"}</h2>
        <form
          className="mt-5 space-y-4"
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
              placeholder="Revise graph algorithms"
              className={inputClass}
            />
          </label>

          <div>
            <span className={labelClass}>Kind</span>
            <CategoryPicker
              value={value.category_key ?? value.category}
              onChange={(key) => setValue({ ...value, ...categoryPayload(key) })}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="col-span-2 block">
              <span className={labelClass}>Date</span>
              <input
                type="date"
                required
                value={value.date}
                onChange={(e) => set("date", e.target.value)}
                className={inputClass}
              />
            </label>
            <label className="block">
              <span className={labelClass}>Starts</span>
              <input
                type="time"
                required
                value={value.start_time}
                onChange={(e) => set("start_time", e.target.value)}
                className={inputClass}
              />
            </label>
            <label className="block">
              <span className={labelClass}>Ends</span>
              <input
                type="time"
                required
                value={value.end_time}
                onChange={(e) => set("end_time", e.target.value)}
                className={inputClass}
              />
            </label>
          </div>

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
                  {text}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className={labelClass}>Notes (optional)</span>
            <textarea
              value={value.description}
              onChange={(e) => set("description", e.target.value)}
              rows={2}
              className={`${inputClass} h-auto py-2`}
            />
          </label>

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
