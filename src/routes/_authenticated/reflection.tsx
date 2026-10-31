import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";

import { AppShell, PageHeader } from "@/components/dayflow/AppShell";
import { DFButton } from "@/components/dayflow/Button";
import {
  useBlocks,
  useHabits,
  useHistory,
  useMoods,
  useOwn,
  useOwnMutations,
  useProfile,
  useTasks,
} from "@/lib/api";
import {
  REVIEW_QUESTIONS,
  periodEnd,
  periodLabel,
  periodStart,
  reviewStats,
  shiftPeriod,
  type ReviewPeriod,
} from "@/lib/reviews";
import { callName } from "@/lib/personal";
import { weeklyReflection } from "@/lib/scheduler";
import { addDays, isoDate, longDate, weekDates, weekRange, weekStart } from "@/lib/time";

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
  const [period, setPeriod] = useState<"week" | ReviewPeriod>("week");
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
      <div className="space-y-6 sm:space-y-8">
        <PageHeader
          eyebrow={name ? `Looking back, ${name}` : "Looking back"}
          title={
            period === "week"
              ? weekRange(start)
              : period === "month"
                ? "Monthly review"
                : "Quarterly review"
          }
        />

        <div
          role="tablist"
          aria-label="Look back over"
          className="flex w-fit gap-1 rounded-full bg-ink/6 p-1"
        >
          {(
            [
              ["week", "Week"],
              ["month", "Month"],
              ["quarter", "Quarter"],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              role="tab"
              aria-selected={period === k}
              onClick={() => setPeriod(k)}
              className={`h-9 rounded-full px-4 text-body-sm font-semibold ${
                period === k ? "bg-cream text-ink shadow-sm" : "text-inksoft"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        {period !== "week" ? (
          <LongReview key={period} period={period} />
        ) : (
          <>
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

            <section className="card rounded-3xl p-6">
              <p className="caps text-olive">Your week, plainly</p>
              <ul className="mt-4 space-y-3">
                {lines.map((line, i) => (
                  <li key={i} className="text-lead leading-snug">
                    {line}
                  </li>
                ))}
              </ul>
              <p className="mt-5 text-meta text-inksoft tnum">
                {done} things finished across {days.length} days.
              </p>
            </section>

            <p className="text-body-sm text-inksoft">
              No scores, no streaks. This is here so next week can be planned a bit more honestly.
            </p>
          </>
        )}
      </div>
    </AppShell>
  );
}

/** A month or a quarter: the numbers, then three questions answered in your own words. */
function LongReview({ period }: { period: ReviewPeriod }) {
  const today = isoDate();
  // early in a month or quarter, it's the one just finished that wants reviewing
  const [start, setStart] = useState(() =>
    shiftPeriod(
      period,
      periodStart(period, today),
      addDays(today, -7) < periodStart(period, today) ? -1 : 0,
    ),
  );
  const end = periodEnd(period, start);
  const until = end < today ? end : today;
  const history = useHistory(start, until);
  const moods = useMoods(start, until);
  const workouts = useOwn("workouts", { column: "date", from: start, to: until });
  const saved = useOwn("reviews", { column: "starts", from: start, to: start });
  const m = useOwnMutations("reviews", "user_id,period,starts");
  const row = (saved.data ?? []).find((r) => r.period === period);
  const answers = (row?.answers ?? {}) as Record<string, string>;
  const [draft, setDraft] = useState<Record<string, string>>({});
  const stats = useMemo(
    () =>
      reviewStats({
        tasks: history.data?.tasks ?? [],
        focus: history.data?.focus ?? [],
        moods: moods.data ?? [],
        workouts: workouts.data ?? [],
        today,
      }),
    [history.data, moods.data, workouts.data, today],
  );
  const save = (key: string, value: string) => {
    const next = { ...answers, ...draft, [key]: value.trim() };
    if ((answers[key] ?? "") === value.trim()) return;
    m.save.mutate({ period, starts: start, answers: next, updated_at: new Date().toISOString() });
  };
  const facts: [string, string][] = [
    ["Finished", `${stats.done} tasks (${stats.pct}% of planned)`],
    ["Focused", `${stats.focusHours} hours`],
    ["Workouts", String(stats.workouts)],
    ["Mood", stats.moodAvg === null ? "No check-ins" : `${stats.moodAvg} out of 5 on average`],
  ];
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <DFButton
          variant="quiet"
          size="sm"
          onClick={() => setStart(shiftPeriod(period, start, -1))}
        >
          ← Earlier
        </DFButton>
        <span className="text-lead font-bold">{periodLabel(period, start)}</span>
        {shiftPeriod(period, start, 1) <= today && (
          <DFButton
            variant="quiet"
            size="sm"
            onClick={() => setStart(shiftPeriod(period, start, 1))}
          >
            Later →
          </DFButton>
        )}
      </div>
      <section className="card rounded-3xl p-6" aria-label="The numbers">
        <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {facts.map(([k, v]) => (
            <div key={k}>
              <dt className="text-meta text-inksoft">{k}</dt>
              <dd className="text-lead font-bold tnum">{v}</dd>
            </div>
          ))}
        </dl>
        {stats.top.length > 0 && (
          <p className="mt-4 text-body-sm text-inksoft">
            Most of it went to {stats.top.map((t) => `${t.name} (${t.n})`).join(", ")}.
          </p>
        )}
      </section>
      <section className="card space-y-4 p-6" aria-label="Your answers">
        {REVIEW_QUESTIONS.map(([key, q]) => (
          <label key={key} className="block">
            <span className="field-label">{q}</span>
            <textarea
              rows={3}
              maxLength={2000}
              value={draft[key] ?? answers[key] ?? ""}
              onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
              onBlur={(e) => save(key, e.target.value)}
              className="field h-auto w-full py-2"
            />
          </label>
        ))}
        <p className="text-meta text-inksoft">Saved as you go, and kept for each {period}.</p>
      </section>
    </div>
  );
}
