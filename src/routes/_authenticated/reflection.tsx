import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";

import { AppShell, PageHeader } from "@/components/dayflow/AppShell";
import { DFButton } from "@/components/dayflow/Button";
import { useBlocks, useHabits, useMoods, useProfile, useTasks } from "@/lib/api";
import { callName } from "@/lib/personal";
import { weeklyReflection } from "@/lib/scheduler";
import { addDays, isoDate, longDate, weekDates, weekStart } from "@/lib/time";

export const Route = createFileRoute("/_authenticated/reflection")({
  head: () => ({
    meta: [
      { title: "Weekly reflection | DayFlow" },
      { name: "description", content: "A plain look back at the week you actually had." },
      { property: "og:title", content: "Weekly reflection | DayFlow" },
      { property: "og:description", content: "A plain look back at the week you actually had." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: ReflectionPage,
});

function ReflectionPage() {
  const [start, setStart] = useState(weekStart(addDays(isoDate(), -7)));
  const days = useMemo(() => weekDates(start), [start]);
  const tasks = useTasks(start, addDays(start, 6));
  const blocks = useBlocks();
  const name = callName(useProfile().data);
  const moods = useMoods(start, addDays(start, 6));
  const habits = useHabits(start, addDays(start, 6));

  const exercise = (habits.data ?? [])
    .filter((h) => h.type === "exercise")
    .reduce((sum, h) => sum + Number(h.value), 0);

  const lines = useMemo(
    () => weeklyReflection(days, tasks.data ?? [], blocks.data ?? [], moods.data ?? [], exercise),
    [days, tasks.data, blocks.data, moods.data, exercise],
  );

  const done = (tasks.data ?? []).filter((t) => t.status === "done").length;

  return (
    <AppShell>
      <div className="space-y-7">
        <PageHeader
          eyebrow={name ? `Looking back, ${name}` : "Looking back"}
          title={`${longDate(start)} to ${longDate(addDays(start, 6))}`}
        />

        <div className="flex flex-wrap items-center gap-2">
          <DFButton variant="quiet" size="sm" onClick={() => setStart(addDays(start, -7))}>
            ← Earlier week
          </DFButton>
          <DFButton
            variant="quiet"
            size="sm"
            onClick={() => setStart(weekStart(addDays(isoDate(), -7)))}
          >
            Last week
          </DFButton>
          <DFButton variant="quiet" size="sm" onClick={() => setStart(addDays(start, 7))}>
            Later week →
          </DFButton>
        </div>

        <section className="rounded-3xl border border-line bg-cream shadow-card p-6">
          <p className="text-[13px] font-semibold uppercase tracking-[0.16em] text-olive">
            Your week, plainly
          </p>
          <ul className="mt-4 space-y-3">
            {lines.map((line, i) => (
              <li key={i} className="text-[17px] leading-snug">
                {line}
              </li>
            ))}
          </ul>
          <p className="mt-5 text-[13px] text-inksoft tnum">
            {done} things finished across {days.length} days.
          </p>
        </section>

        <p className="text-[14px] text-inksoft">
          No scores, no streaks. This is here so next week can be planned a bit more honestly.
        </p>
      </div>
    </AppShell>
  );
}
