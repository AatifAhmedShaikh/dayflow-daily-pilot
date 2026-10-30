import { ArrowUp, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { useTaskMutations, useUi, useUpdateUi } from "@/lib/api";
import { parseQuickAdd } from "@/lib/quick-add";
import { repeatLabel } from "@/lib/repeat";
import { addDays, longDate } from "@/lib/time";
import { toastUndo } from "@/lib/undo";

const when = (date: string | null, start: string | null, end: string | null, today: string) => {
  if (date === null) return "Someday list";
  const day = date === today ? "Today" : date === addDays(today, 1) ? "Tomorrow" : longDate(date);
  return start ? `${day}, ${start} to ${end}` : `${day}, any time`;
};

/** One line to add a task: "Gym 6pm", "Call mum tomorrow at 7", "Learn Docker someday". */
export function QuickCapture({ date, today }: { date: string; today: string }) {
  const [text, setText] = useState("");
  const taskM = useTaskMutations();
  const ui = useUpdateUi();
  const parsed = text.trim() ? parseQuickAdd(text, date) : null;

  function add() {
    if (!parsed?.title) return;
    const { title, date: day, start, end, repeat } = parsed;
    setText("");
    if (day === null) {
      const id = crypto.randomUUID();
      ui.save((cur) => ({ someday: [...cur.someday, { id, title }] }));
      toastUndo(`${title} is on your Someday list.`, () =>
        ui.save((cur) => ({ someday: cur.someday.filter((x) => x.id !== id) })),
      );
      return;
    }
    taskM.create.mutate(
      {
        title,
        date: day,
        start_time: start,
        end_time: end,
        category: "personal",
        category_key: "personal",
        priority: 2,
        source: "manual",
        status: "planned",
        repeat,
      },
      {
        onSuccess: (row) =>
          repeat.length
            ? toast.success(
                `${title}: ${repeatLabel(repeat).toLowerCase()}. Edit a copy to stop it.`,
              )
            : toastUndo(`Added: ${when(day, start, end, today).toLowerCase()}.`, () =>
                taskM.remove.mutate(row.id),
              ),
        onError: (e) => {
          setText(text);
          toast.error(e.message);
        },
      },
    );
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        add();
      }}
    >
      <div className="flex items-center gap-2 rounded-2xl border border-line bg-cream py-1.5 pl-4 pr-1.5 focus-within:border-ink/40">
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={160}
          aria-label="Add a task"
          placeholder='Add a task, like "Gym 6pm"'
          className="h-9 min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-inksoft"
        />
        <button
          type="submit"
          aria-label="Add"
          disabled={!parsed?.title || taskM.create.isPending}
          className="grid size-9 shrink-0 place-items-center rounded-xl bg-ink text-cream disabled:opacity-30"
        >
          <ArrowUp size={18} aria-hidden />
        </button>
      </div>
      <p className="mt-1 min-h-[18px] px-1 text-[12px] text-inksoft" aria-live="polite">
        {parsed?.title
          ? `${parsed.title} → ${
              parsed.repeat.length
                ? `${repeatLabel(parsed.repeat)}${parsed.start ? `, ${parsed.start} to ${parsed.end}` : ""}`
                : when(parsed.date, parsed.start, parsed.end, today)
            }`
          : ""}
      </p>
    </form>
  );
}

/** Things to do one day: park them here, pull one into today when there's room. */
export function SomedayList({ date }: { date: string }) {
  const { ui } = useUi();
  const save = useUpdateUi().save;
  const taskM = useTaskMutations();
  const [open, setOpen] = useState(false);
  if (!ui.someday.length) return null;

  const drop = (id: string) => save((cur) => ({ someday: cur.someday.filter((x) => x.id !== id) }));

  return (
    <section className="rounded-2xl border border-line bg-cream">
      <button
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="flex w-full items-center justify-between px-5 py-3.5 text-left"
      >
        <span className="text-[15px] font-bold">Someday · {ui.someday.length}</span>
        <span className="text-[13px] font-semibold text-inksoft">{open ? "Hide" : "Show"}</span>
      </button>
      {open && (
        <ul className="divide-y divide-line border-t border-line px-5">
          {ui.someday.map((x) => (
            <li key={x.id} className="flex items-center gap-2 py-2.5">
              <span className="min-w-0 flex-1 text-[14px]">{x.title}</span>
              <button
                onClick={() =>
                  taskM.create.mutate(
                    {
                      title: x.title,
                      date,
                      start_time: null,
                      end_time: null,
                      category: "personal",
                      category_key: "personal",
                      priority: 2,
                      source: "manual",
                      status: "planned",
                    },
                    {
                      onSuccess: () => {
                        drop(x.id);
                        toast.success(`${x.title} is on ${longDate(date)}.`);
                      },
                      onError: (e) => toast.error(e.message),
                    },
                  )
                }
                className="h-8 rounded-full border border-line px-3 text-[12px] font-semibold"
              >
                Do it on this day
              </button>
              <button
                onClick={() => {
                  drop(x.id);
                  toastUndo(`Removed ${x.title}.`, () =>
                    save((cur) => ({ someday: [...cur.someday, x] })),
                  );
                }}
                aria-label={`Remove ${x.title}`}
                className="grid size-8 place-items-center rounded-full text-inksoft hover:bg-ink/5"
              >
                <X size={15} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
