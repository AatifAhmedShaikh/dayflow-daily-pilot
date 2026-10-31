import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";

import { AppShell, PageHeader } from "@/components/dayflow/AppShell";
import { DFButton } from "@/components/dayflow/Button";
import { LoadingRows } from "@/components/dayflow/States";
import { useOwn, useOwnMutations, type Row } from "@/lib/api";
import {
  WEEKDAY_FULL,
  addDays,
  isoDate,
  weekDates,
  weekRange,
  weekStart,
  weekdayOf,
} from "@/lib/time";

export const Route = createFileRoute("/_authenticated/meals")({
  head: () => ({ meta: [{ title: "Meals | DayFlow" }] }),
  component: MealsPage,
});

const SLOTS = [
  ["breakfast", "Breakfast"],
  ["lunch", "Lunch"],
  ["dinner", "Dinner"],
] as const;

function MealsPage() {
  const today = isoDate();
  const [start, setStart] = useState(weekStart(today));
  const end = addDays(start, 6);
  const meals = useOwn("meals", { column: "date", from: addDays(start, -7), to: end });
  const m = useOwnMutations("meals", "user_id,date,slot");
  const find = (date: string, slot: string) =>
    (meals.data ?? []).find((x) => x.date === date && x.slot === slot);
  const save = (date: string, slot: Row<"meals">["slot"], value: string) => {
    const was = find(date, slot);
    const title = value.trim();
    if ((was?.title ?? "") === title) return;
    if (!title) {
      if (was) m.remove.mutate(was.id);
      return;
    }
    m.save.mutate({ date, slot, title });
  };
  const lastWeek = (meals.data ?? []).filter((x) => x.date < start);
  const copyLastWeek = () =>
    Promise.all(
      lastWeek
        .filter((x) => !find(addDays(x.date, 7), x.slot))
        .map((x) => m.save.mutateAsync({ date: addDays(x.date, 7), slot: x.slot, title: x.title })),
    ).then((done) =>
      toast.success(
        done.length ? `Copied ${done.length} meals from last week.` : "Nothing new to copy.",
      ),
    );
  return (
    <AppShell>
      <div className="space-y-6 sm:space-y-8">
        <PageHeader
          eyebrow="Life"
          title="Meals"
          subtitle="Plan the week's meals once, so the daily what-to-eat question is already answered."
        />
        <div className="flex flex-wrap items-center gap-2">
          <DFButton variant="quiet" size="sm" onClick={() => setStart(addDays(start, -7))}>
            ← Earlier
          </DFButton>
          <span className="text-lead font-bold">{weekRange(start)}</span>
          <DFButton variant="quiet" size="sm" onClick={() => setStart(addDays(start, 7))}>
            Later →
          </DFButton>
          {lastWeek.length > 0 && (
            <DFButton variant="outline" size="sm" className="ml-auto" onClick={copyLastWeek}>
              Same as last week
            </DFButton>
          )}
        </div>
        {meals.isLoading ? (
          <LoadingRows label="Loading your meals" rows={4} />
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {weekDates(start).map((date) => (
              <section
                key={date}
                aria-label={WEEKDAY_FULL[weekdayOf(date)]}
                className={`card p-4 ${date === today ? "border-olive/50" : ""}`}
              >
                <h2 className="text-body font-bold">
                  {WEEKDAY_FULL[weekdayOf(date)]}
                  {date === today && (
                    <span className="ml-2 text-meta font-semibold text-olive">Today</span>
                  )}
                </h2>
                <div className="mt-2 space-y-2">
                  {SLOTS.map(([slot, label]) => (
                    <label
                      key={`${date}-${slot}-${find(date, slot)?.title ?? ""}`}
                      className="flex items-center gap-2"
                    >
                      <span className="w-20 shrink-0 text-meta text-inksoft">{label}</span>
                      <input
                        defaultValue={find(date, slot)?.title ?? ""}
                        maxLength={120}
                        onBlur={(e) => save(date, slot, e.target.value)}
                        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                        placeholder="Nothing planned"
                        aria-label={`${label}, ${WEEKDAY_FULL[weekdayOf(date)]}`}
                        className="field-sm min-w-0 flex-1"
                      />
                    </label>
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
