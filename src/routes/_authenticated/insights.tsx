import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";

import { AppShell, PageHeader } from "@/components/dayflow/AppShell";
import { DFButton } from "@/components/dayflow/Button";
import { Columns, Stat } from "@/components/dayflow/Charts";
import { useGoals, useHistory, usePostponedTasks, useProfile, useUi, useUpdateUi } from "@/lib/api";
import {
  activitySeries,
  bestWindow,
  completionRate,
  goalTrend,
  heatmapCells,
  plannedVsActual,
  realDurations,
  recommendations,
  workRhythm,
  type HeatmapActivity,
} from "@/lib/analytics";
import { COLOURS, useCategories } from "@/lib/categories";
import type { HeatmapConfig } from "@/lib/modes";
import { callName } from "@/lib/personal";
import {
  WEEKDAY_LABELS,
  addDays,
  fmtDuration,
  isoDate,
  longDate,
  shortDate,
  weekStart,
} from "@/lib/time";

export const Route = createFileRoute("/_authenticated/insights")({
  head: () => ({
    meta: [
      { title: "Insights | DayFlow" },
      { name: "description", content: "How you actually spend your time, and what to change." },
      { property: "og:title", content: "Insights | DayFlow" },
      {
        property: "og:description",
        content: "How you actually spend your time, and what to change.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: InsightsPage,
});

const RANGES = [4, 8, 12, 26, 52];
const ACTIVITIES: { key: HeatmapActivity; label: string }[] = [
  { key: "tasks", label: "Tasks done" },
  { key: "study", label: "Study and work minutes" },
  { key: "workouts", label: "Workouts" },
  { key: "focus", label: "Focus minutes" },
];
const DEFAULT_HEATMAP: HeatmapConfig = {
  id: "default",
  activity: "tasks",
  colour: "olive",
  weeks: 26,
};
const heading = "caps text-inksoft";

function InsightsPage() {
  const today = isoDate();
  const [range, setRange] = useState(8);
  const { ui } = useUi();
  const updateUi = useUpdateUi();
  const heatmaps = ui.heatmaps.length ? ui.heatmaps : [DEFAULT_HEATMAP];
  const longest = Math.max(range, ...heatmaps.map((h) => h.weeks));
  const from = addDays(weekStart(today), -7 * (longest - 1));
  const rangeFrom = addDays(weekStart(today), -7 * (range - 1));

  const history = useHistory(from, today);
  const tasks = { data: history.data?.tasks };
  const habits = { data: history.data?.habits };
  const focus = { data: history.data?.focus };
  const goals = useGoals(weekStart(today));
  const postponed = usePostponedTasks();
  const profile = useProfile();
  const categories = useCategories();
  const label = (key: string) => categories.find(key).name;

  const inRange = useMemo(
    () => ({
      tasks: (tasks.data ?? []).filter((t) => t.date >= rangeFrom),
      focus: (focus.data ?? []).filter((f) => isoDate(new Date(f.started_at)) >= rangeFrom),
    }),
    [tasks.data, focus.data, rangeFrom],
  );
  const rhythm = useMemo(() => workRhythm(inRange.tasks, inRange.focus), [inRange]);
  const best = bestWindow(rhythm.byHour);
  const pva = useMemo(() => plannedVsActual(inRange.tasks, inRange.focus), [inRange]);
  const lengths = useMemo(() => realDurations(inRange.tasks), [inRange]);
  const rate = completionRate(inRange.tasks, today);
  const weeks = Array.from({ length: Math.min(range, 8) }, (_, i) =>
    addDays(weekStart(today), -7 * (Math.min(range, 8) - 1 - i)),
  );
  const trend = useMemo(
    () =>
      goalTrend(
        goals.data ?? [],
        tasks.data ?? [],
        habits.data ?? [],
        focus.data ?? [],
        weeks,
        today,
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [goals.data, tasks.data, habits.data, focus.data, range, today],
  );
  const advice = recommendations({
    window: best,
    byWeekday: rhythm.byWeekday,
    pva,
    rate,
    postponed: postponed.data ?? [],
    trend,
    name: label,
  });
  const goalKeys = [...new Set(trend.flatMap((w) => w.rows.map((r) => r.categoryKey)))];
  const goalWeeks = trend.filter((w) =>
    goalKeys.some((k) => w.rows.some((r) => r.categoryKey === k)),
  );
  const peakPva = Math.max(1, ...pva.flatMap((r) => [r.planned, r.actual]));
  const name = callName(profile.data);
  const loading = history.isLoading;

  return (
    <AppShell>
      <div className="space-y-6 sm:space-y-8">
        <PageHeader
          eyebrow="Personal analytics"
          title="Insights"
          subtitle={`Built only from what you've actually done${name ? `, ${name}` : ""}. The more you use DayFlow, the sharper it gets.`}
        />

        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Time range">
          {RANGES.map((r) => (
            <button
              key={r}
              role="radio"
              aria-checked={range === r}
              onClick={() => setRange(r)}
              className={`h-8 rounded-full px-3 text-meta font-semibold ${
                range === r ? "bg-ink text-cream" : "border border-line text-inksoft"
              }`}
            >
              {r === 26 ? "6 months" : r === 52 ? "A year" : `Last ${r} weeks`}
            </button>
          ))}
          <button
            type="button"
            onClick={() => downloadCsv(inRange.tasks, inRange.focus, label, rangeFrom, today)}
            className="ml-auto h-8 rounded-full border border-line px-3 text-meta font-semibold text-inksoft hover:text-ink"
          >
            Download as CSV
          </button>
        </div>

        {loading ? (
          <p className="text-body-sm text-inksoft">Crunching your history…</p>
        ) : (
          <>
            <section className="hero p-5 sm:p-6" aria-label="At a glance">
              <div className="grid grid-cols-2 gap-x-5 gap-y-6 lg:grid-cols-4">
                <Stat
                  label="Finished"
                  value={`${rate.pct}%`}
                  note={`${rate.done} of ${rate.planned} planned tasks`}
                />
                <Stat
                  label="Best time"
                  value={best ? best.start : "Learning"}
                  note={
                    best ? `${best.share}% of finished work` : "Needs about two hours of timed work"
                  }
                />
                <Stat
                  label="Strongest day"
                  value={
                    Math.max(...rhythm.byWeekday) > 0
                      ? WEEKDAY_LABELS[rhythm.byWeekday.indexOf(Math.max(...rhythm.byWeekday))]
                      : "None yet"
                  }
                  note={
                    Math.max(...rhythm.byWeekday) > 0
                      ? `${fmtDuration(Math.round(Math.max(...rhythm.byWeekday)))} of work`
                      : "Finish some timed work"
                  }
                />
                <Stat
                  label="Keeps slipping"
                  value={String((postponed.data ?? []).length)}
                  tone={(postponed.data ?? []).length > 3 ? "bad" : undefined}
                  note="Tasks moved twice or more"
                />
              </div>
            </section>

            <section className="card space-y-2 p-5" aria-label="What to change">
              <h2 className="text-lead font-bold">What to change</h2>
              {advice.length ? (
                advice.map((a) => (
                  <p key={a} className="text-body leading-snug">
                    {a}
                  </p>
                ))
              ) : (
                <p className="text-body text-inksoft">
                  Not enough history yet. Finish a few timed tasks or focus sessions and this fills
                  in.
                </p>
              )}
            </section>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <section className="card p-5">
                <h2 className={heading}>When you do your best work</h2>
                <p className="mt-1.5 text-title font-bold">
                  {best ? `${best.start}-${best.end}` : "Still learning your rhythm"}
                </p>
                <p className="text-meta text-inksoft">
                  {best
                    ? `${best.share}% of finished work happens here.`
                    : "It needs about two hours of finished, timed work."}
                </p>
                <div className="mt-4">
                  <Columns
                    label="Work by hour of day"
                    height="h-24"
                    format={(m) => fmtDuration(Math.round(m))}
                    highlight={
                      best
                        ? [
                            best.start.slice(0, 2),
                            String((Number(best.start.slice(0, 2)) + 1) % 24).padStart(2, "0"),
                          ]
                        : undefined
                    }
                    columns={rhythm.byHour.map((m, h) => ({
                      key: String(h).padStart(2, "0"),
                      label: `${String(h).padStart(2, "0")}:00`,
                      value: m,
                      tick: h % 6 === 0 ? String(h).padStart(2, "0") : undefined,
                    }))}
                  />
                </div>
                <div className="mt-4 grid grid-cols-7 gap-1 text-center text-label">
                  {[1, 2, 3, 4, 5, 6, 0].map((d) => (
                    <div key={d}>
                      <div
                        className="mx-auto mb-1 h-8 rounded"
                        style={{
                          background: `color-mix(in oklch, var(--olive) ${Math.round((rhythm.byWeekday[d]! / Math.max(1, ...rhythm.byWeekday)) * 85)}%, var(--line))`,
                        }}
                      />
                      {WEEKDAY_LABELS[d]}
                    </div>
                  ))}
                </div>
              </section>

              <section className="card p-5">
                <h2 className={heading}>Planned versus actual</h2>
                <p className="mt-1.5 text-title font-bold tnum">
                  {rate.pct}% of planned tasks finished
                </p>
                <p className="text-meta text-inksoft tnum">
                  {rate.done} of {rate.planned} over the last {range} weeks.
                </p>
                {pva.length ? (
                  <ul className="mt-3 space-y-2.5">
                    {pva.slice(0, 7).map((r) => (
                      <li key={r.key}>
                        <div className="flex justify-between text-meta">
                          <span className="font-semibold">{label(r.key)}</span>
                          <span className="text-inksoft tnum">
                            {r.actual}h of {r.planned}h
                          </span>
                        </div>
                        <div className="relative mt-1 h-2 rounded-full bg-line">
                          <div
                            className="absolute inset-y-0 left-0 rounded-full bg-ink/20"
                            style={{ width: `${(r.planned / peakPva) * 100}%` }}
                          />
                          <div
                            className={`absolute inset-y-0 left-0 rounded-full ${r.actual < r.planned * 0.6 ? "bg-rose" : "bg-olive"}`}
                            style={{ width: `${(r.actual / peakPva) * 100}%` }}
                          />
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-3 text-body-sm text-inksoft">Nothing timed in this range yet.</p>
                )}
              </section>
            </div>

            <section className="card p-5">
              <h2 className={heading}>How long things really take</h2>
              {lengths.length ? (
                <ul className="mt-3 space-y-2">
                  {lengths.slice(0, 6).map((r) => (
                    <li key={r.key} className="text-body-sm">
                      <span className="font-semibold">{label(r.key)}</span>: you plan about{" "}
                      {fmtDuration(r.planned)} and it takes about {fmtDuration(r.actual)}
                      {r.ratio > 1.2
                        ? ". Give it a little more time."
                        : r.ratio < 0.8
                          ? ". You're quicker than you think."
                          : ", spot on."}
                      <span className="text-inksoft tnum"> ({r.n} timed)</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-body-sm text-inksoft">
                  Start tasks with the Start button and finish them, and after three of a kind
                  DayFlow shows how long they really take.
                </p>
              )}
            </section>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <section className="card p-5">
                <h2 className={heading}>Repeatedly postponed</h2>
                {(postponed.data ?? []).length ? (
                  <ul className="mt-2 divide-y divide-line">
                    {(postponed.data ?? []).slice(0, 6).map((t) => (
                      <li key={t.id} className="flex items-center justify-between gap-3 py-2">
                        <span className="min-w-0">
                          <span className="block truncate text-body-sm font-semibold">
                            {t.title}
                          </span>
                          <span className="block text-caption text-inksoft">
                            now on {longDate(t.date)}
                          </span>
                        </span>
                        <span className="shrink-0 rounded-full bg-rose/8 px-2 py-0.5 text-caption font-bold text-rose">
                          moved {t.postpone_count}×
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 text-body-sm text-inksoft">
                    Nothing keeps slipping. Tasks you move twice or more show up here.
                  </p>
                )}
              </section>

              <section className="card p-5">
                <h2 className={heading}>Weekly progress on your goals</h2>
                {/* only the weeks that had goals, so it isn't a grid of empty dots */}
                {goalKeys.length ? (
                  <div className="mt-2 overflow-x-auto">
                    <table className="w-full text-caption tnum">
                      <thead>
                        <tr className="text-inksoft">
                          <th className="py-1 text-left font-medium">Goal</th>
                          {goalWeeks.map((w) => (
                            <th key={w.week} className="px-0.5 font-medium">
                              {shortDate(w.week)}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {goalKeys.map((k) => (
                          <tr key={k}>
                            <td className="truncate py-1 pr-2 font-semibold">{label(k)}</td>
                            {goalWeeks.map((w) => {
                              const row = w.rows.find((r) => r.categoryKey === k);
                              return (
                                <td key={w.week} className="px-0.5 py-1 text-center">
                                  {row ? (
                                    <span
                                      className="block rounded px-1 py-0.5"
                                      style={{
                                        background: `color-mix(in oklch, var(--${row.pct >= 100 ? "olive" : row.pct >= 50 ? "amber" : "rose"}) 28%, var(--cream))`,
                                      }}
                                    >
                                      {row.pct}%
                                    </span>
                                  ) : (
                                    <span className="text-inksoft">·</span>
                                  )}
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="mt-2 text-body-sm text-inksoft">
                    Set weekly goals under Progress, then Goals, to see your trend here.
                  </p>
                )}
              </section>
            </div>
          </>
        )}

        <section className="space-y-4">
          <h2 className={heading}>Activity heatmaps</h2>
          {heatmaps.map((h) => (
            <Heatmap
              key={h.id}
              config={h}
              values={activitySeries(
                h.activity,
                tasks.data ?? [],
                habits.data ?? [],
                focus.data ?? [],
              )}
              today={today}
              title={
                h.activity.startsWith("category:")
                  ? `${label(h.activity.slice(9))} minutes`
                  : (ACTIVITIES.find((a) => a.key === h.activity)?.label ?? h.activity)
              }
              onRemove={
                h.id === "default"
                  ? undefined
                  : () => updateUi.save({ heatmaps: ui.heatmaps.filter((x) => x.id !== h.id) })
              }
            />
          ))}
          <details className="rounded-2xl border border-dashed border-line px-4 py-3">
            <summary className="cursor-pointer text-body-sm font-semibold">
              Make your own heatmap
            </summary>
            <div className="mt-3">
              <HeatmapBuilder
                categories={categories.items.map((c) => ({ key: c.key, name: c.name }))}
                onAdd={(c) =>
                  // keep the starter heatmap once you start adding your own
                  updateUi.save({
                    heatmaps: [
                      ...(ui.heatmaps.length
                        ? ui.heatmaps
                        : [{ ...DEFAULT_HEATMAP, id: crypto.randomUUID() }]),
                      c,
                    ],
                  })
                }
              />
            </div>
          </details>
        </section>
      </div>
    </AppShell>
  );
}

/** Logged time in the chosen range as a spreadsheet: finished tasks and focus sessions. */
function downloadCsv(
  tasks: {
    date: string;
    title: string;
    status: string;
    category: string;
    category_key: string | null;
    start_time: string | null;
    end_time: string | null;
    elapsed_seconds: number;
  }[],
  focus: { started_at: string; duration_seconds: number; category_key?: string | null }[],
  label: (key: string) => string,
  from: string,
  to: string,
) {
  const cell = (v: string | number) => {
    const t = String(v);
    // quoted, and never read as a formula by a spreadsheet
    return `"${(/^[=+\-@]/.test(t) ? `'${t}` : t).replace(/"/g, '""')}"`;
  };
  const minutes = (a: string | null, b: string | null) =>
    a && b
      ? Math.max(
          0,
          Number(b.slice(0, 2)) * 60 +
            Number(b.slice(3, 5)) -
            Number(a.slice(0, 2)) * 60 -
            Number(a.slice(3, 5)),
        )
      : "";
  const rows = [
    ["Date", "What", "Kind", "Category", "Planned minutes", "Actual minutes"],
    ...tasks
      .filter((t) => t.status === "done")
      .map((t) => [
        t.date,
        t.title,
        "Task",
        label(t.category_key ?? t.category),
        minutes(t.start_time, t.end_time),
        t.elapsed_seconds ? Math.round(t.elapsed_seconds / 60) : "",
      ]),
    ...focus.map((f) => [
      isoDate(new Date(f.started_at)),
      "Focus session",
      "Focus",
      f.category_key ? label(f.category_key) : "",
      "",
      Math.round(f.duration_seconds / 60),
    ]),
  ].sort((a, b) =>
    a[0] === "Date" ? -1 : b[0] === "Date" ? 1 : String(a[0]).localeCompare(String(b[0])),
  );
  const blob = new Blob([rows.map((r) => r.map(cell).join(",")).join("\r\n")], {
    type: "text/csv",
  });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `dayflow-time-${from}-to-${to}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function Heatmap({
  config,
  values,
  today,
  title,
  onRemove,
}: {
  config: HeatmapConfig;
  values: Map<string, number>;
  today: string;
  title: string;
  onRemove?: (() => void) | undefined;
}) {
  const from = addDays(weekStart(today), -7 * (config.weeks - 1));
  const cells = heatmapCells(values, from, today);
  const total = cells.reduce((s, c) => s + c.value, 0);
  const active = cells.filter((c) => c.value > 0).length;
  return (
    <div className="card p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-body font-bold">
          {title}{" "}
          <span className="text-caption font-normal text-inksoft">· {config.weeks} weeks</span>
        </p>
        <p className="text-caption text-inksoft tnum">
          {active} active day{active === 1 ? "" : "s"} · {Math.round(total)} total
          {onRemove && (
            <button className="ml-3 underline" onClick={onRemove}>
              Remove
            </button>
          )}
        </p>
      </div>
      <div className="mt-3 overflow-x-auto pb-1">
        <div className="grid w-max grid-flow-col grid-rows-7 gap-[3px]">
          {cells.map((c) => (
            <div
              key={c.date}
              title={`${longDate(c.date)}: ${Math.round(c.value)}`}
              className="size-[11px] rounded-[3px]"
              style={{
                background: c.level
                  ? `color-mix(in oklch, var(--${config.colour}) ${c.level * 25}%, var(--cream))`
                  : "var(--line)",
              }}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

function HeatmapBuilder({
  categories,
  onAdd,
}: {
  categories: { key: string; name: string }[];
  onAdd: (c: HeatmapConfig) => void;
}) {
  const [activity, setActivity] = useState<HeatmapActivity>("study");
  const [colour, setColour] = useState<string>("sky");
  const [weeks, setWeeks] = useState(12);
  const select = "h-9 rounded-lg border border-line bg-paper px-2 text-meta";
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-dashed border-line p-4">
      <span className="text-body-sm font-semibold">New heatmap:</span>
      <select
        aria-label="Activity"
        value={activity}
        onChange={(e) => setActivity(e.target.value as HeatmapActivity)}
        className={select}
      >
        {ACTIVITIES.map((a) => (
          <option key={a.key} value={a.key}>
            {a.label}
          </option>
        ))}
        <optgroup label="One category">
          {categories.map((c) => (
            <option key={c.key} value={`category:${c.key}`}>
              {c.name}
            </option>
          ))}
        </optgroup>
      </select>
      <div className="flex gap-1" role="radiogroup" aria-label="Colour">
        {COLOURS.map((c) => (
          <button
            key={c}
            role="radio"
            aria-checked={colour === c}
            aria-label={c}
            onClick={() => setColour(c)}
            className={`size-7 rounded-full border-2 ${colour === c ? "border-ink" : "border-transparent"}`}
            style={{ background: `var(--${c})` }}
          />
        ))}
      </div>
      <select
        aria-label="Time range"
        value={weeks}
        onChange={(e) => setWeeks(Number(e.target.value))}
        className={select}
      >
        {[4, 12, 26, 52].map((w) => (
          <option key={w} value={w}>
            {w} weeks
          </option>
        ))}
      </select>
      <DFButton
        size="sm"
        onClick={() => onAdd({ id: crypto.randomUUID(), activity, colour, weeks })}
      >
        Add
      </DFButton>
    </div>
  );
}
