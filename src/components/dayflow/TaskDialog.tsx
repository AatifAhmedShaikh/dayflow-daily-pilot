import { useEffect, useState } from "react";
import { DFButton } from "@/components/dayflow/Button";
import { CATEGORIES, type Category, type Task } from "@/lib/api";
import { fmtTime } from "@/lib/time";

export type TaskDraft = {
  id?: string;
  title: string;
  description: string;
  date: string;
  start_time: string;
  end_time: string;
  category: Category;
  priority: number;
};

export function emptyDraft(date: string, start = "18:00", end = "19:00"): TaskDraft {
  return {
    title: "",
    description: "",
    date,
    start_time: start,
    end_time: end,
    category: "personal",
    priority: 2,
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
    priority: t.priority,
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
      <div className="w-full max-w-lg rounded-t-3xl border-t-[3px] border-ink bg-cream p-5 sm:rounded-3xl sm:border-2 sm:p-6">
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

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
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
              <span className={labelClass}>Kind</span>
              <select
                value={value.category}
                onChange={(e) => set("category", e.target.value as Category)}
                className={inputClass}
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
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
              <DFButton variant="danger" onClick={() => onDelete(value.id!)}>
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
