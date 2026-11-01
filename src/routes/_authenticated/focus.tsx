import { Link, createFileRoute } from "@tanstack/react-router";
import { Timer } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { AppShell, PageHeader } from "@/components/dayflow/AppShell";
import { DFButton } from "@/components/dayflow/Button";
import { EmptyState } from "@/components/dayflow/States";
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
  const [what, setWhat] = useState("");
  const [category, setCategory] = useState("study");
  const [, tick] = useState(0);

  // the countdown lives in the browser (see focus-timer.ts); this only redraws it
  useEffect(() => {
    if (!timer || timer.endsAt === null) return;
    const id = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [timer]);

  const open = (tasks.data ?? []).filter((t) => t.status !== "done");
  const chosen = open.find((x) => x.id === taskId);
  const left = timer ? secondsLeft(timer) : minutes * 60;

  function start() {
    haptic();
    writeFocus({
      label: chosen?.title ?? (what.trim() || "Focus session"),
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

  const progress = timer ? 1 - left / (timer.minutes * 60) : 0;
  const mm = String(Math.floor(left / 60)).padStart(2, "0");
  const ss = String(left % 60).padStart(2, "0");

  return (
    <AppShell>
      <div className="space-y-6 sm:space-y-8">
        <PageHeader eyebrow="Clock" title={TABS.find((t) => t.key === tab)!.label} />

        <div role="tablist" aria-label="Clock" className="flex gap-1 rounded-full bg-ink/6 p-1">
          {TABS.map((t) => (
            <Link
              key={t.key}
              to="/focus"
              search={t.key === "focus" ? {} : { tab: t.key }}
              role="tab"
              aria-selected={tab === t.key}
              className={`flex-1 rounded-full px-3 py-2 text-center text-body-sm font-semibold transition-colors ${
                tab === t.key ? "bg-cream text-ink shadow-sm" : "text-inksoft hover:text-ink"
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
            <section className="card rounded-3xl p-7 text-center">
              <p className="caps text-inksoft">
                {timer
                  ? timer.endsAt === null
                    ? `Paused · ${timer.label}`
                    : timer.label
                  : "Ready when you are"}
              </p>
              <div className="relative mx-auto mt-4 grid size-[248px] place-items-center sm:size-[320px]">
                <svg viewBox="0 0 100 100" className="absolute inset-0 -rotate-90" aria-hidden>
                  <circle
                    cx="50"
                    cy="50"
                    r="46"
                    fill="none"
                    strokeWidth="3"
                    className="stroke-line"
                  />
                  {timer && (
                    <circle
                      cx="50"
                      cy="50"
                      r="46"
                      fill="none"
                      strokeWidth="3"
                      strokeLinecap="round"
                      pathLength={1}
                      strokeDasharray={1}
                      strokeDashoffset={1 - progress}
                      className={`transition-[stroke-dashoffset] duration-1000 ease-linear ${timer.endsAt === null ? "stroke-amber" : "stroke-olive"}`}
                    />
                  )}
                </svg>
                <p
                  className="font-display text-[60px] font-extrabold leading-none tracking-tight tnum sm:text-[80px]"
                  role="timer"
                  aria-live="off"
                >
                  {mm}:{ss}
                </p>
              </div>

              {!timer && (
                <>
                  <div className="mt-5 flex flex-wrap justify-center gap-2">
                    {LENGTHS.map((m) => (
                      <button
                        key={m}
                        onClick={() => setMinutes(m)}
                        aria-pressed={minutes === m}
                        className={`rounded-xl border px-4 py-2 text-body font-semibold ${minutes === m ? "border-ink bg-ink text-cream" : "border-line bg-paper"}`}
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
                  <div className="mx-auto mt-5 max-w-sm space-y-2 text-left">
                    <span className="field-label">Working on</span>
                    {/* today's open tasks to pick from; anything else can be typed */}
                    {open.length > 0 && (
                      <select
                        value={taskId}
                        onChange={(e) => setTaskId(e.target.value)}
                        aria-label="Working on"
                        className="h-11 w-full rounded-xl border border-line bg-paper px-3 text-body"
                      >
                        {open.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.title}
                          </option>
                        ))}
                        <option value="">Something else</option>
                      </select>
                    )}
                    {!chosen && (
                      <input
                        value={what}
                        maxLength={80}
                        onChange={(e) => setWhat(e.target.value)}
                        placeholder="What are you working on? (optional)"
                        aria-label="What you're working on"
                        className="h-11 w-full rounded-xl border border-line bg-paper px-3 text-body"
                      />
                    )}
                  </div>
                  <div className="mx-auto mt-3 max-w-sm text-left">
                    {chosen ? (
                      <p className="text-meta text-inksoft">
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
              <p className="mt-4 text-meta text-inksoft">
                A countdown for deep work. It keeps running if you switch pages, and you'll get a
                notification when the time is up. To time a task until you finish it instead, tap
                Start on the task, or Start at the top.
              </p>
            </section>

            <section>
              <h2 className="mb-2 caps text-inksoft">Recent sessions</h2>
              {!(sessions.data ?? []).length && (
                <EmptyState icon={Timer} title="No sessions logged yet">
                  Finish a focus session and it shows up here, and on your week's balance.
                </EmptyState>
              )}
              <ul className="divide-y divide-line">
                {(sessions.data ?? []).map((s) => (
                  <li key={s.id} className="flex items-center justify-between gap-3 py-3">
                    <span className="min-w-0">
                      <span className="block truncate text-body font-semibold">
                        {s.label ?? "Focus session"}
                      </span>
                      {s.category_key && (
                        <span className="text-caption text-inksoft">
                          <CategoryLabel categoryKey={s.category_key} />
                        </span>
                      )}
                    </span>
                    <span className="shrink-0 text-meta text-inksoft tnum">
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
