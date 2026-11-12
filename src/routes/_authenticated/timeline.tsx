import { createFileRoute } from "@tanstack/react-router";
import {
  BookOpen,
  CheckCircle2,
  Dumbbell,
  History,
  ListChecks,
  Smile,
  Timer,
  Trophy,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { useMemo, useState } from "react";

import { useAchievements } from "@/components/dayflow/Achievements";
import { AppShell, PageHeader } from "@/components/dayflow/AppShell";
import { DFButton } from "@/components/dayflow/Button";
import { EmptyState, LoadingRows } from "@/components/dayflow/States";
import { activityFeed, type ActivityKind } from "@/lib/activity";
import {
  checklistItems,
  useChecklistHistory,
  useChecklists,
  useHistory,
  useMoods,
  useOwn,
  useUi,
} from "@/lib/api";
import { addDays, isoDate, longDate } from "@/lib/time";

export const Route = createFileRoute("/_authenticated/timeline")({
  head: () => ({
    meta: [
      { title: "Timeline | DayFlow" },
      { name: "description", content: "Everything you did, day by day." },
    ],
  }),
  component: TimelinePage,
});

const ICON: Record<ActivityKind, LucideIcon> = {
  task: CheckCircle2,
  focus: Timer,
  mood: Smile,
  workout: Dumbbell,
  journal: BookOpen,
  achievement: Trophy,
  expense: Wallet,
  routine: ListChecks,
};

function TimelinePage() {
  const today = isoDate();
  const [days, setDays] = useState(14);
  const from = addDays(today, -(days - 1));
  const { ui } = useUi();
  const history = useHistory(from, today);
  const moods = useMoods(from, today);
  const workouts = useOwn("workouts", { column: "date", from, to: today });
  const journal = useOwn("journal_entries", { column: "date", from, to: today });
  const expenses = useOwn("expenses", { column: "date", from, to: today });
  const runs = useChecklistHistory(from, today);
  const lists = useChecklists();
  const ach = useAchievements();

  const feed = useMemo(() => {
    const items = new Map((lists.data ?? []).map((c) => [c.id, c]));
    return activityFeed({
      tasks: history.data?.tasks ?? [],
      focus: history.data?.focus ?? [],
      moods: moods.data ?? [],
      workouts: workouts.data ?? [],
      journal: journal.data ?? [],
      expenses: expenses.data ?? [],
      currency: ui.money.currency,
      achievements: (ach.result?.list ?? []).flatMap((a) => {
        const at = ach.result?.unlockedAt.get(a.key);
        return at && at.slice(0, 10) >= from ? [{ title: a.title, at }] : [];
      }),
      routines: (runs.data ?? []).flatMap((r) => {
        const list = items.get(r.checklist_id);
        const n = list ? checklistItems(list).length : 0;
        return list && n && Array.isArray(r.done) && r.done.length >= n
          ? [{ title: list.title, date: r.date, at: `${r.date}T08:00:00` }]
          : [];
      }),
    }).filter((x) => isoDate(new Date(x.at)) >= from);
  }, [
    history.data,
    moods.data,
    workouts.data,
    journal.data,
    expenses.data,
    runs.data,
    lists.data,
    ach.result,
    ui.money.currency,
    from,
  ]);

  const byDay = useMemo(() => {
    const out = new Map<string, typeof feed>();
    for (const x of feed) {
      const d = isoDate(new Date(x.at));
      out.set(d, [...(out.get(d) ?? []), x]);
    }
    return [...out];
  }, [feed]);

  return (
    <AppShell>
      <div className="space-y-6 sm:space-y-8">
        <PageHeader
          eyebrow="Progress"
          title="Timeline"
          subtitle="Everything you've done, logged and written, newest first."
        />
        {history.isLoading ? (
          <LoadingRows label="Gathering your days" rows={4} />
        ) : !feed.length ? (
          <EmptyState icon={History} title="Nothing here yet">
            Finish a task, log a workout or check in, and it shows up here.
          </EmptyState>
        ) : (
          <div className="space-y-6">
            {byDay.map(([date, items]) => (
              <section key={date} aria-label={longDate(date)}>
                <h2 className="caps mb-2 text-inksoft">
                  {date === today
                    ? "Today"
                    : date === addDays(today, -1)
                      ? "Yesterday"
                      : longDate(date)}
                </h2>
                <ol className="card divide-y divide-line">
                  {items.map((x, i) => {
                    const Icon = ICON[x.kind];
                    return (
                      <li key={`${x.at}-${i}`} className="flex items-start gap-3 px-4 py-3">
                        <Icon size={17} className="mt-0.5 shrink-0 text-olive" aria-hidden />
                        <span className="min-w-0 flex-1">
                          <span className="block text-body-sm font-semibold">{x.text}</span>
                          {x.detail && (
                            <span className="block truncate text-meta text-inksoft">
                              {x.detail}
                            </span>
                          )}
                        </span>
                        <time className="shrink-0 text-meta text-inksoft tnum" dateTime={x.at}>
                          {new Date(x.at).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                            hour12: false,
                          })}
                        </time>
                      </li>
                    );
                  })}
                </ol>
              </section>
            ))}
          </div>
        )}
        <DFButton variant="quiet" onClick={() => setDays(days + 14)}>
          Show two more weeks
        </DFButton>
      </div>
    </AppShell>
  );
}
