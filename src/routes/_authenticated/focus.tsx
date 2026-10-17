import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { AppShell, PageHeader } from "@/components/dayflow/AppShell";
import { DFButton } from "@/components/dayflow/Button";
import { useFocusSessions, useSaveFocusSession, useTasks } from "@/lib/api";
import { Stepper } from "@/components/dayflow/Stepper";
import { CategoryLabel } from "@/components/dayflow/Categories";
import { isoDate } from "@/lib/time";

export const Route = createFileRoute("/_authenticated/focus")({
  head: () => ({
    meta: [
      { title: "Focus — DayFlow" },
      { name: "description", content: "One thing at a time, for a set stretch." },
      { property: "og:title", content: "Focus — DayFlow" },
      { property: "og:description", content: "One thing at a time, for a set stretch." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: FocusPage,
});

const LENGTHS = [25, 45, 60];

function FocusPage() {
  const today = isoDate();
  const tasks = useTasks(today);
  const sessions = useFocusSessions(8);
  const save = useSaveFocusSession();

  const [minutes, setMinutes] = useState(25);
  const [remaining, setRemaining] = useState(25 * 60);
  const [running, setRunning] = useState(false);
  const [taskId, setTaskId] = useState<string>("");
  const startedAt = useRef<string | null>(null);

  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => {
      setRemaining((r) => {
        if (r <= 1) {
          clearInterval(id);
          setRunning(false);
          finish(minutes * 60);
          return 0;
        }
        return r - 1;
      });
    }, 1000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running, minutes]);

  function chosenLabel() {
    const t = (tasks.data ?? []).find((x) => x.id === taskId);
    return t ? t.title : "Focus session";
  }

  function finish(seconds: number) {
    if (seconds < 60) {
      startedAt.current = null;
      return;
    }
    save.mutate(
      {
        label: chosenLabel(),
        task_id: taskId || null,
        started_at: startedAt.current ?? new Date().toISOString(),
        duration_seconds: seconds,
      },
      {
        onSuccess: () => toast.success(`${Math.round(seconds / 60)} minutes logged. Take a break.`),
      },
    );
    startedAt.current = null;
  }

  function start() {
    startedAt.current = new Date().toISOString();
    setRemaining(minutes * 60);
    setRunning(true);
  }

  function stop() {
    setRunning(false);
    finish(minutes * 60 - remaining);
    setRemaining(minutes * 60);
  }

  const mm = String(Math.floor(remaining / 60)).padStart(2, "0");
  const ss = String(remaining % 60).padStart(2, "0");

  return (
    <AppShell>
      <div className="space-y-8">
        <PageHeader eyebrow="Deep work" title="Focus" />

        <section className="rounded-3xl border-2 border-ink bg-cream p-7 text-center">
          <p className="text-[13px] font-semibold uppercase tracking-[0.16em] text-inksoft">
            {running ? chosenLabel() : "Ready when you are"}
          </p>
          <p className="mt-3 text-[68px] font-extrabold leading-none tnum sm:text-[92px]">
            {mm}:{ss}
          </p>

          {!running && (
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              {LENGTHS.map((m) => (
                <button
                  key={m}
                  onClick={() => {
                    setMinutes(m);
                    setRemaining(m * 60);
                  }}
                  aria-pressed={minutes === m}
                  className={`rounded-xl border px-4 py-2 text-[15px] font-semibold ${
                    minutes === m ? "border-ink bg-ink text-cream" : "border-line bg-paper"
                  }`}
                >
                  {m} min
                </button>
              ))}
            </div>
          )}

          {!running && <div className="mx-auto mt-4 max-w-sm"><Stepper label="Focus length" value={minutes} step={5} min={5} max={180} unit="min" onChange={value=>{setMinutes(value);setRemaining(value*60);}}/></div>}

          {!running && (
            <label className="mx-auto mt-5 block max-w-sm text-left">
              {taskId && <CategoryLabel categoryKey={(tasks.data??[]).find(t=>t.id===taskId)?.category_key}/>}
              <span className="mb-1.5 block text-[12px] font-semibold uppercase tracking-[0.14em] text-inksoft">
                Working on
              </span>
              <select
                value={taskId}
                onChange={(e) => setTaskId(e.target.value)}
                className="h-11 w-full rounded-xl border border-line bg-paper px-3 text-[15px]"
              >
                <option value="">Something else</option>
                {(tasks.data ?? []).map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </select>
            </label>
          )}

          <div className="mt-6 flex justify-center gap-2">
            {running ? (
              <DFButton variant="outline" onClick={stop}>
                Stop and log
              </DFButton>
            ) : (
              <DFButton onClick={start}>Start</DFButton>
            )}
          </div>
          <p className="mt-4 text-[13px] text-inksoft">
            Notifications for other things stay quiet while a session is running.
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
              <li key={s.id} className="flex items-center justify-between py-3">
                <span className="text-[15px] font-semibold">{s.label ?? "Focus session"}</span>
                <span className="text-[13px] text-inksoft tnum">
                  {Math.round(s.duration_seconds / 60)} min ·{" "}
                  {new Date(s.started_at).toLocaleDateString("en-GB", {
                    day: "numeric",
                    month: "short",
                  })}
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </AppShell>
  );
}
