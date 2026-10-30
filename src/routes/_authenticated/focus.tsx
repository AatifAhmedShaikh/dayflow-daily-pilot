import { Link, createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { AppShell, PageHeader } from "@/components/dayflow/AppShell";
import { DFButton } from "@/components/dayflow/Button";
import { AlarmsPanel, StopwatchPanel } from "@/components/dayflow/Clock";
import { useFocusSessions, useSaveFocusSession, useTasks } from "@/lib/api";
import { Stepper } from "@/components/dayflow/Stepper";
import { CategoryLabel, CategoryPicker } from "@/components/dayflow/Categories";
import { secondsLeft, useFocusState, writeFocus } from "@/lib/focus-timer";
import { enableNotifications, notificationPermission } from "@/lib/notify";
import { isoDate } from "@/lib/time";
import { haptic } from "@/lib/haptics";

const TABS = [
  { key: "focus", label: "Focus timer" },
  { key: "stopwatch", label: "Stopwatch" },
  { key: "alarms", label: "Alarms" },
] as const;
type Tab = (typeof TABS)[number]["key"];

export const Route = createFileRoute("/_authenticated/focus")({
  validateSearch: (search: Record<string, unknown>): { tab?: Tab } =>
    TABS.some((t) => t.key === search["tab"]) ? { tab: search["tab"] as Tab } : {},
  head: () => ({
    meta: [
      { title: "Focus and alarms | DayFlow" },
      { name: "description", content: "Focus timer, stopwatch and alarms." },
      { property: "og:title", content: "Focus and alarms | DayFlow" },
      { property: "og:description", content: "Focus timer, stopwatch and alarms." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: FocusPage,
});

const LENGTHS = [25, 45, 60];

function FocusPage() {
  const tab = Route.useSearch().tab ?? "focus";
  const today = isoDate();
  const tasks = useTasks(today);
  const sessions = useFocusSessions(8);
  const save = useSaveFocusSession();
  const timer = useFocusState();

  const [minutes, setMinutes] = useState(25);
  const [taskId, setTaskId] = useState<string>("");
  const [category, setCategory] = useState("study");
  const [, tick] = useState(0);

  // the countdown lives in the browser (see focus-timer.ts); this only redraws it
  useEffect(() => {
    if (!timer || timer.endsAt === null) return;
    const id = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [timer]);

  const chosen = (tasks.data ?? []).find((x) => x.id === taskId);
  const left = timer ? secondsLeft(timer) : minutes * 60;

  function start() {
    haptic();
    writeFocus({
      label: chosen?.title ?? "Focus session",
      taskId: chosen?.id ?? null,
      categoryKey: chosen ? (chosen.category_key ?? chosen.category) : category,
      minutes,
      startedAt: new Date().toISOString(),
      endsAt: Date.now() + minutes * 60_000,
      remaining: minutes * 60,
    });
    if (notificationPermission() === "default") void enableNotifications();
  }

  function stop() {
    if (!timer) return;
    haptic([12, 50, 20]);
    const done = timer.minutes * 60 - secondsLeft(timer);
    writeFocus(null);
    if (done < 60) return;
    save.mutate(
      {
        label: timer.label,
        task_id: timer.taskId,
        category_key: timer.categoryKey,
        started_at: timer.startedAt,
        duration_seconds: done,
      },
      {
        onSuccess: () => toast.success(`${Math.round(done / 60)} minutes logged. Take a break.`),
        onError: (e) => toast.error(e.message),
      },
    );
  }

  const mm = String(Math.floor(left / 60)).padStart(2, "0");
  const ss = String(left % 60).padStart(2, "0");

  return (
    <AppShell>
      <div className="space-y-8">
        <PageHeader eyebrow="Clock" title={TABS.find((t) => t.key === tab)!.label} />

        <div
          role="tablist"
          aria-label="Clock"
          className="flex gap-1 rounded-full border border-line bg-cream p-1"
        >
          {TABS.map((t) => (
            <Link
              key={t.key}
              to="/focus"
              search={t.key === "focus" ? {} : { tab: t.key }}
              role="tab"
              aria-selected={tab === t.key}
              className={`flex-1 rounded-full px-3 py-2 text-center text-[14px] font-semibold transition-colors ${
                tab === t.key ? "bg-ink text-cream" : "text-inksoft hover:bg-ink/5"
              }`}
            >
              {t.label}
            </Link>
          ))}
        </div>

        {tab === "stopwatch" && <StopwatchPanel />}
        {tab === "alarms" && <AlarmsPanel />}
        {tab === "focus" && (
          <>
            <section className="rounded-3xl border border-line shadow-sm bg-cream p-7 text-center">
              <p className="text-[13px] font-semibold uppercase tracking-[0.16em] text-inksoft">
                {timer
                  ? timer.endsAt === null
                    ? `Paused · ${timer.label}`
                    : timer.label
                  : "Ready when you are"}
              </p>
              <p
                className="mt-3 text-[68px] font-extrabold leading-none tnum sm:text-[92px]"
                role="timer"
                aria-live="off"
              >
                {mm}:{ss}
              </p>

              {!timer && (
                <>
                  <div className="mt-5 flex flex-wrap justify-center gap-2">
                    {LENGTHS.map((m) => (
                      <button
                        key={m}
                        onClick={() => setMinutes(m)}
                        aria-pressed={minutes === m}
                        className={`rounded-xl border px-4 py-2 text-[15px] font-semibold ${minutes === m ? "border-ink bg-ink text-cream" : "border-line bg-paper"}`}
                      >
                        {m} min
                      </button>
                    ))}
                  </div>
                  <div className="mx-auto mt-4 max-w-sm">
                    <Stepper
                      label="Focus length"
                      value={minutes}
                      step={5}
                      min={5}
                      max={180}
                      unit="min"
                      onChange={setMinutes}
                    />
                  </div>
                  <label className="mx-auto mt-5 block max-w-sm text-left">
                    <span className="mb-1.5 block text-[12px] font-semibold uppercase tracking-[0.14em] text-inksoft">
                      Working on
                    </span>
                    <select
                      value={taskId}
                      onChange={(e) => setTaskId(e.target.value)}
                      className="h-11 w-full rounded-xl border border-line bg-paper px-3 text-[15px]"
                    >
                      <option value="">Something else</option>
                      {(tasks.data ?? [])
                        .filter((t) => t.status !== "done")
                        .map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.title}
                          </option>
                        ))}
                    </select>
                  </label>
                  <div className="mx-auto mt-3 max-w-sm text-left">
                    {chosen ? (
                      <p className="text-[13px] text-inksoft">
                        <CategoryLabel categoryKey={chosen.category_key ?? chosen.category} />
                      </p>
                    ) : (
                      <CategoryPicker value={category} onChange={setCategory} />
                    )}
                  </div>
                </>
              )}

              <div className="mt-6 flex justify-center gap-2">
                {timer ? (
                  <>
                    <DFButton
                      variant="outline"
                      onClick={() => {
                        haptic(10);
                        writeFocus(
                          timer.endsAt === null
                            ? { ...timer, endsAt: Date.now() + timer.remaining * 1000 }
                            : { ...timer, endsAt: null, remaining: secondsLeft(timer) },
                        );
                      }}
                    >
                      {timer.endsAt === null ? "Resume" : "Pause"}
                    </DFButton>
                    <DFButton onClick={stop}>Complete and log</DFButton>
                  </>
                ) : (
                  <DFButton onClick={start}>Start</DFButton>
                )}
              </div>
              <p className="mt-4 text-[13px] text-inksoft">
                A countdown for deep work. It keeps running if you switch pages, and you'll get a
                notification when the time is up. To time a task until you finish it instead, tap
                Start on the task, or Start at the top.
              </p>
            </section>

            <section>
              <h2 className="mb-2 text-[13px] font-bold uppercase tracking-[0.16em] text-inksoft">
                Recent sessions
              </h2>
              {!(sessions.data ?? []).length && (
                <p className="text-[15px] text-inksoft">No sessions logged yet.</p>
              )}
              <ul className="divide-y divide-line">
                {(sessions.data ?? []).map((s) => (
                  <li key={s.id} className="flex items-center justify-between gap-3 py-3">
                    <span className="min-w-0">
                      <span className="block truncate text-[15px] font-semibold">
                        {s.label ?? "Focus session"}
                      </span>
                      {s.category_key && (
                        <span className="text-[12px] text-inksoft">
                          <CategoryLabel categoryKey={s.category_key} />
                        </span>
                      )}
                    </span>
                    <span className="shrink-0 text-[13px] text-inksoft tnum">
                      {Math.round(s.duration_seconds / 60)} min ·{" "}
                      {new Date(s.started_at).toLocaleDateString(undefined, {
                        day: "numeric",
                        month: "short",
                      })}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          </>
        )}
      </div>
    </AppShell>
  );
}
