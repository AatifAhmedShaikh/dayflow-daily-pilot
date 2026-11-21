import { AlarmClock, BellOff } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";

import { DFButton } from "@/components/dayflow/Button";
import { useSaveFocusSession, useUi, useUpdateUi } from "@/lib/api";
import {
  SNOOZE_MINUTES,
  nextRing,
  oneOffDate,
  repeatLabel,
  ringTimes,
  ringsIn,
  type Alarm,
} from "@/lib/alarms";
import { notificationPermission, notify } from "@/lib/notify";
import { STOPPED, fmtStopwatch, totalMs, useStopwatch, writeStopwatch } from "@/lib/stopwatch";
import { fmtClock, fmtDuration } from "@/lib/time";
import { haptic } from "@/lib/haptics";
import { EmptyState } from "./States";

/* ---------------- sound ---------------- */

let audio: AudioContext | null = null;
/** Browsers only allow sound after a tap, so the first tap anywhere gets it ready. */
function unlockAudio() {
  try {
    audio ??= new AudioContext();
    void audio.resume();
  } catch {
    /* no Web Audio: the alarm still shows and vibrates */
  }
}

// 8x the old beep (800%). Past full scale the browser clips it into a harder, buzzier
// tone, which is as loud as a web page can play; the phone's own volume is still the ceiling.
const ALARM_PEAK = 0.4 * 8;

/** A repeating double beep until the returned function is called. */
function startBeeping(): () => void {
  unlockAudio();
  const ctx = audio;
  if (!ctx) return () => {};
  const beep = (at: number) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(ALARM_PEAK, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.2);
    osc.connect(gain).connect(ctx.destination);
    osc.start(at);
    osc.stop(at + 0.22);
  };
  const ring = () => {
    beep(ctx.currentTime);
    beep(ctx.currentTime + 0.3);
    navigator.vibrate?.([400, 200, 400]);
  };
  ring();
  const id = setInterval(ring, 1200);
  return () => {
    clearInterval(id);
    navigator.vibrate?.(0);
  };
}

/* ---------------- stopwatch ---------------- */

export function StopwatchPanel() {
  const sw = useStopwatch();
  const [, redraw] = useState(0);
  const [label, setLabel] = useState("");
  const saveFocus = useSaveFocusSession();
  const running = sw.startedAt !== null;

  useEffect(() => {
    if (!running) return;
    let frame = 0;
    const loop = () => {
      redraw((n) => n + 1);
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [running]);

  const now = Date.now();
  const total = totalMs(sw, now);
  const laps = sw.laps.map((at, i) => ({ n: i + 1, at, split: at - (sw.laps[i - 1] ?? 0) }));
  const splits = laps.map((l) => l.split);
  const fastest = laps.length > 1 ? Math.min(...splits) : null;
  const slowest = laps.length > 1 ? Math.max(...splits) : null;

  return (
    <section className="space-y-6">
      <div className="card rounded-3xl p-7 text-center">
        <p className="caps text-inksoft">{running ? "Running" : total ? "Paused" : "Stopwatch"}</p>
        <p
          role="timer"
          aria-label="Stopwatch"
          className="mt-3 text-[56px] font-extrabold leading-none tnum sm:text-[84px]"
        >
          {fmtStopwatch(total)}
        </p>
        {laps.length > 0 && (
          <p className="mt-2 text-body text-inksoft tnum">
            Lap {laps.length + 1} · {fmtStopwatch(total - (sw.laps.at(-1) ?? 0))}
          </p>
        )}
        <div className="mt-6 flex justify-center gap-2">
          {running ? (
            <>
              <DFButton
                variant="outline"
                onClick={() => {
                  haptic(10);
                  writeStopwatch({ ...sw, laps: [...sw.laps, totalMs(sw)] });
                }}
              >
                Lap
              </DFButton>
              <DFButton
                onClick={() => {
                  haptic(10);
                  writeStopwatch({ ...sw, startedAt: null, elapsed: totalMs(sw) });
                }}
              >
                Pause
              </DFButton>
            </>
          ) : (
            <>
              {total > 0 && (
                <DFButton
                  variant="outline"
                  onClick={() => {
                    haptic(10);
                    writeStopwatch(STOPPED);
                  }}
                >
                  Reset
                </DFButton>
              )}
              <DFButton
                variant="olive"
                onClick={() => {
                  haptic();
                  writeStopwatch({ ...sw, startedAt: Date.now() });
                }}
              >
                {total ? "Resume" : "Start"}
              </DFButton>
            </>
          )}
        </div>
        <p className="mt-4 text-meta text-inksoft">Keeps counting if you switch pages or reload.</p>
        {/* a paused run of a minute or more can go into your focus history, on every device */}
        {!running && total >= 60_000 && (
          <form
            className="mx-auto mt-4 flex max-w-sm gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              saveFocus.mutate(
                {
                  label: label.trim() || "Stopwatch",
                  started_at: new Date(now - total).toISOString(),
                  duration_seconds: Math.round(total / 1000),
                },
                {
                  onSuccess: () => {
                    toast.success(
                      `${fmtDuration(Math.round(total / 60_000))} saved to your focus history.`,
                    );
                    writeStopwatch(STOPPED);
                    setLabel("");
                  },
                  onError: (err) => toast.error(err.message),
                },
              );
            }}
          >
            <input
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              maxLength={80}
              placeholder="What was it for?"
              aria-label="What the time was for"
              className="field-sm min-w-0 flex-1"
            />
            <DFButton size="sm" type="submit" disabled={saveFocus.isPending}>
              Save as focus time
            </DFButton>
          </form>
        )}
      </div>

      {laps.length > 0 && (
        <ol aria-label="Laps" className="divide-y divide-line">
          {[...laps].reverse().map((l) => (
            <li key={l.n} className="flex items-center justify-between py-2.5 text-body tnum">
              <span className="font-semibold">Lap {l.n}</span>
              <span
                className={
                  l.split === fastest ? "text-olive" : l.split === slowest ? "text-rose" : ""
                }
              >
                {fmtStopwatch(l.split)}
              </span>
              <span className="text-inksoft">{fmtStopwatch(l.at)}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/* ---------------- alarms ---------------- */

const WEEK = [1, 2, 3, 4, 5, 6, 0];
const LETTER = ["S", "M", "T", "W", "T", "F", "S"];
const DAY_NAME = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const input = "field";

function AlarmEditor({
  initial,
  onSave,
  onCancel,
  onDelete,
}: {
  initial: Pick<Alarm, "time" | "label" | "days">;
  onSave: (a: Pick<Alarm, "time" | "label" | "days">) => void;
  onCancel: () => void;
  onDelete?: () => void;
}) {
  const [time, setTime] = useState(initial.time);
  const [label, setLabel] = useState(initial.label);
  const [days, setDays] = useState(initial.days);
  return (
    <form
      className="space-y-4 card p-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (time) onSave({ time, label: label.trim(), days });
      }}
    >
      <div className="flex flex-wrap gap-3">
        <label className="block">
          <span className="mb-1 block caps text-inksoft">Time</span>
          <input
            type="time"
            required
            value={time}
            onChange={(e) => setTime(e.target.value)}
            aria-label="Alarm time"
            className={`${input} text-heading font-bold`}
          />
        </label>
        <label className="block min-w-[180px] flex-1">
          <span className="mb-1 block caps text-inksoft">Label</span>
          <input
            value={label}
            maxLength={60}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Wake up"
            aria-label="Alarm label"
            className={`${input} w-full`}
          />
        </label>
      </div>
      <div>
        <p className="mb-1.5 caps text-inksoft">Repeat · {repeatLabel(days)}</p>
        <div className="flex flex-wrap gap-1.5">
          {WEEK.map((d) => (
            <button
              key={d}
              type="button"
              aria-label={DAY_NAME[d]}
              aria-pressed={days.includes(d)}
              onClick={() => setDays(days.includes(d) ? days.filter((x) => x !== d) : [...days, d])}
              className={`size-10 rounded-full text-body-sm font-bold ${
                days.includes(d) ? "bg-ink text-cream" : "border border-line text-inksoft"
              }`}
            >
              {LETTER[d]}
            </button>
          ))}
        </div>
        <div className="mt-2 flex flex-wrap gap-3 text-meta">
          {(
            [
              ["Once", []],
              ["Weekdays", [1, 2, 3, 4, 5]],
              ["Every day", [0, 1, 2, 3, 4, 5, 6]],
            ] as const
          ).map(([text, set]) => (
            <button
              key={text}
              type="button"
              onClick={() => setDays([...set])}
              className="font-semibold text-olive underline"
            >
              {text}
            </button>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <DFButton type="submit">Save alarm</DFButton>
        <DFButton variant="ghost" onClick={onCancel}>
          Cancel
        </DFButton>
        {onDelete && (
          <DFButton variant="danger" className="ml-auto" onClick={onDelete}>
            Delete
          </DFButton>
        )}
      </div>
    </form>
  );
}

export function AlarmsPanel() {
  const { ui } = useUi();
  const update = useUpdateUi();
  const [editing, setEditing] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);

  const alarms = [...ui.alarms].sort((a, b) => a.time.localeCompare(b.time));
  const next = nextRing(alarms, now);
  const save = (list: Alarm[]) => update.save({ alarms: list });
  const upsert = (id: string | null, a: Pick<Alarm, "time" | "label" | "days">) => {
    const fresh: Alarm = {
      id: id ?? crypto.randomUUID(),
      ...a,
      enabled: true,
      date: a.days.length ? null : oneOffDate(a.time),
      snoozeUntil: null,
    };
    save(id ? ui.alarms.map((x) => (x.id === id ? fresh : x)) : [...ui.alarms, fresh]);
    setEditing(null);
    const at = ringTimes(fresh, Date.now())[0];
    if (at) toast.success(`Alarm set for ${fmtClock(a.time)}, ${ringsIn(at)}.`);
  };

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-olive/30 bg-olive/8 p-5">
        <div>
          <p className="caps text-olive">Next alarm</p>
          <p className="mt-1 text-heading font-bold">
            {next
              ? `${next.alarm.label || "Alarm"} at ${fmtClock(new Date(next.at).toTimeString().slice(0, 5))}, ${ringsIn(next.at, now)}`
              : "No alarms on"}
          </p>
        </div>
        <DFButton
          variant="outline"
          size="sm"
          onClick={() => {
            const stop = startBeeping();
            setTimeout(stop, 2500);
          }}
        >
          Test the sound
        </DFButton>
      </div>

      {notificationPermission() !== "granted" && (
        <p className="rounded-xl bg-amber/15 px-4 py-3 text-body-sm">
          Alarms ring with sound while DayFlow is open. To get them when it's closed,{" "}
          <Link to="/settings" search={{ tab: "reminders" }} className="font-semibold underline">
            turn on notifications
          </Link>
          .
        </p>
      )}

      {editing === "new" && (
        <AlarmEditor
          initial={{ time: "07:00", label: "", days: [] }}
          onSave={(a) => upsert(null, a)}
          onCancel={() => setEditing(null)}
        />
      )}

      <ul className="space-y-2">
        {alarms.map((a) =>
          editing === a.id ? (
            <li key={a.id}>
              <AlarmEditor
                initial={a}
                onSave={(v) => upsert(a.id, v)}
                onCancel={() => setEditing(null)}
                onDelete={() => {
                  save(ui.alarms.filter((x) => x.id !== a.id));
                  setEditing(null);
                }}
              />
            </li>
          ) : (
            <li key={a.id} className="flex items-center gap-4 card px-5 py-4">
              <button
                onClick={() => setEditing(a.id)}
                className="min-w-0 flex-1 text-left"
                aria-label={`Edit ${a.label || "alarm"} at ${fmtClock(a.time)}`}
              >
                <span
                  className={`block text-display-lg font-extrabold leading-none tnum ${ringTimes(a, now).length ? "" : "text-inksoft"}`}
                >
                  {fmtClock(a.time)}
                </span>
                <span className="mt-1 block truncate text-body-sm text-inksoft">
                  {[a.label || "Alarm", repeatLabel(a.days)].join(" · ")}
                  {ringTimes(a, now)[0] !== undefined &&
                    ` · rings ${ringsIn(ringTimes(a, now)[0]!, now)}`}
                </span>
              </button>
              <label className="relative inline-flex cursor-pointer items-center">
                <input
                  type="checkbox"
                  className="peer sr-only"
                  aria-label={`${a.label || "Alarm"} at ${fmtClock(a.time)} on`}
                  checked={ringTimes(a, now).length > 0}
                  onChange={(e) =>
                    save(
                      ui.alarms.map((x) =>
                        x.id === a.id
                          ? {
                              ...x,
                              enabled: e.target.checked,
                              snoozeUntil: null,
                              date: x.days.length ? null : oneOffDate(x.time),
                            }
                          : x,
                      ),
                    )
                  }
                />
                <span className="h-7 w-12 rounded-full bg-line transition-colors peer-checked:bg-olive" />
                <span className="absolute left-1 size-5 rounded-full bg-cream shadow transition-transform peer-checked:translate-x-5" />
              </label>
            </li>
          ),
        )}
      </ul>

      {!alarms.length && editing !== "new" && (
        <EmptyState icon={AlarmClock} title="No alarms yet">
          Set one for a wake-up, a class or a reminder.
        </EmptyState>
      )}
      {editing !== "new" && (
        <DFButton onClick={() => setEditing("new")}>
          <AlarmClock size={16} aria-hidden />
          Add alarm
        </DFButton>
      )}
    </section>
  );
}

/* ---------------- ringing, on every signed-in screen ---------------- */

const RUNG = "dayflow:alarms-rung";
/** Marks a ring as handled so other tabs and reloads don't ring it again. False if already taken. */
function claim(key: string): boolean {
  try {
    const seen: string[] = JSON.parse(localStorage.getItem(RUNG) ?? "[]");
    if (seen.includes(key)) return false;
    localStorage.setItem(RUNG, JSON.stringify([...seen.slice(-30), key]));
  } catch {
    /* private mode: ring anyway */
  }
  return true;
}

export function AlarmWatcher() {
  const { ui } = useUi();
  const update = useUpdateUi();
  const [ringing, setRinging] = useState<{ alarm: Alarm; at: number } | null>(null);

  useEffect(() => {
    const unlock = () => unlockAudio();
    window.addEventListener("pointerdown", unlock, { once: true });
    window.addEventListener("keydown", unlock, { once: true });
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, []);

  useEffect(() => {
    if (ringing) return;
    const check = () => {
      // background tabs can be throttled to once a minute, so look back a little
      const due = nextRing(ui.alarms, Date.now() - 90_000);
      if (!due || due.at > Date.now()) return;
      if (!claim(`${due.alarm.id}:${due.at}`)) return;
      setRinging(due);
      // on screen the alarm speaks for itself; otherwise a notification brings you back
      if (document.visibilityState !== "visible")
        void notify(
          due.alarm.label || "Alarm",
          `${fmtClock(due.alarm.time)} alarm`,
          `alarm:${due.alarm.label || "Alarm"}:${Math.floor(due.at / 60_000)}`,
        );
    };
    check();
    const id = setInterval(check, 1000);
    return () => clearInterval(id);
  }, [ui.alarms, ringing]);

  useEffect(() => {
    if (!ringing) return;
    const stop = startBeeping();
    const quiet = setTimeout(() => setRinging(null), 10 * 60_000);
    return () => {
      stop();
      clearTimeout(quiet);
    };
  }, [ringing]);

  if (!ringing) return null;
  const { alarm } = ringing;
  const finish = (snooze: boolean) => {
    haptic(snooze ? 10 : [12, 50, 20]);
    update.save({
      alarms: ui.alarms.map((x) =>
        x.id === alarm.id
          ? {
              ...x,
              // a one-off alarm is done once it has rung
              enabled: snooze || x.days.length > 0,
              snoozeUntil: snooze
                ? new Date(Date.now() + SNOOZE_MINUTES * 60_000).toISOString()
                : null,
            }
          : x,
      ),
    });
    setRinging(null);
  };

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-label="Alarm"
      className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-6 bg-ink p-6 text-center text-cream"
    >
      <AlarmClock size={56} className="animate-pulse text-amber" aria-hidden />
      <p className="text-[64px] font-extrabold leading-none tnum">{fmtClock(alarm.time)}</p>
      <p className="text-heading font-semibold">{alarm.label || "Alarm"}</p>
      <div className="flex w-full max-w-xs flex-col gap-3">
        <DFButton size="lg" variant="accent" onClick={() => finish(true)}>
          Snooze {SNOOZE_MINUTES} min
        </DFButton>
        <DFButton
          size="lg"
          className="bg-cream text-ink hover:bg-cream/90"
          onClick={() => finish(false)}
        >
          <BellOff size={18} aria-hidden />
          Stop
        </DFButton>
      </div>
    </div>
  );
}
