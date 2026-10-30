import { Link } from "@tanstack/react-router";
import { Check, X } from "lucide-react";
import { useEffect, useState } from "react";

const KEY = "dayflow:getting-started-hidden";

/** The first three things worth doing, shown until they're done or put away. */
export function GettingStarted({
  hasTimetable,
  hasTask,
  hasCalendar,
  onAddTask,
}: {
  hasTimetable: boolean;
  hasTask: boolean;
  hasCalendar: boolean;
  onAddTask: () => void;
}) {
  const [hidden, setHidden] = useState(true);
  useEffect(() => {
    try {
      setHidden(localStorage.getItem(KEY) === "1");
    } catch {
      setHidden(false);
    }
  }, []);
  const steps = [
    {
      done: hasTimetable,
      text: "Add your classes or fixed hours",
      note: "DayFlow plans everything else around them.",
      action: (
        <Link to="/settings" search={{ tab: "timetable" }} className={button}>
          Add
        </Link>
      ),
    },
    {
      done: hasTask,
      text: "Add your first task",
      note: 'Type it in one line, like "Gym 6pm".',
      action: (
        <button onClick={onAddTask} className={button}>
          Add
        </button>
      ),
    },
    {
      done: hasCalendar,
      text: "Bring in your calendar",
      note: "Google or Outlook, so your events show up here.",
      action: (
        <Link to="/connect" className={button}>
          How
        </Link>
      ),
    },
  ];
  // once the timetable and a first task are in, the rest is optional
  if (hidden || (hasTimetable && hasTask)) return null;
  return (
    <section aria-label="Getting started" className="rounded-2xl border border-line bg-cream p-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[17px] font-extrabold">Getting started</h2>
        <button
          aria-label="Hide getting started"
          onClick={() => {
            try {
              localStorage.setItem(KEY, "1");
            } catch {
              /* private mode */
            }
            setHidden(true);
          }}
          className="grid size-8 place-items-center rounded-full text-inksoft hover:bg-ink/5"
        >
          <X size={16} aria-hidden />
        </button>
      </div>
      <ol className="mt-3 space-y-3">
        {steps.map((s) => (
          <li key={s.text} className="flex items-center gap-3">
            <span
              className={`grid size-7 shrink-0 place-items-center rounded-full border ${s.done ? "border-olive bg-olive text-cream" : "border-line"}`}
            >
              {s.done && <Check size={14} aria-label="Done" />}
            </span>
            <span className="min-w-0 flex-1">
              <span
                className={`block text-[15px] font-semibold ${s.done ? "text-inksoft line-through" : ""}`}
              >
                {s.text}
              </span>
              <span className="block text-[13px] text-inksoft">{s.note}</span>
            </span>
            {!s.done && s.action}
          </li>
        ))}
      </ol>
    </section>
  );
}

const button =
  "inline-flex h-8 shrink-0 items-center rounded-full border border-ink/25 px-3 text-[13px] font-semibold hover:bg-ink/5";
