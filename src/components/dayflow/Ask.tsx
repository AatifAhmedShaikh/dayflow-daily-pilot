import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUp, ChevronRight, Sparkles } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { DFButton } from "./Button";
import { Sheet } from "./Sheet";
import { useCalendarEvents, useProfile, useTaskMutations, useUi } from "@/lib/api";
import { askAllowance, askPlanner, type AskResult } from "@/lib/ask.functions";
import { ASK_LIMIT } from "@/lib/ask-limit";
import { eventsOn } from "@/lib/calendar";
import { categoryPayload } from "@/lib/categories";
import { askGreeting, callName } from "@/lib/personal";
import { addDays, fmtDuration, isoDate, longDate, nowMinutes, deviceZone } from "@/lib/time";
import type { PlanEdit } from "@/lib/ai-validate";

const STARTERS = [
  "What should I focus on today?",
  "When am I free tomorrow?",
  "Move my flexible tasks to tomorrow",
  "What does tomorrow look like?",
  "Plan my evening: 2 hours of study and a workout",
];

const EVENT = "dayflow:ask";

/** Opens Ask DayFlow from anywhere, optionally asking a question straight away. */
export const openAsk = (question = "") =>
  window.dispatchEvent(new CustomEvent<string>(EVENT, { detail: question }));

/** `undo` is set once the changes are applied, and puts them back */
type Turn = { q: string; r: AskResult; undo?: () => Promise<unknown> };

/** Mounted once in the app shell; anything can open it with openAsk(). */
export function AskDayFlow() {
  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [error, setError] = useState<string | null>(null);
  const today = isoDate();
  const calendar = useCalendarEvents(today, addDays(today, 7));
  const taskM = useTaskMutations();
  const name = callName(useProfile().data);
  const { ui } = useUi();
  // worked out when the sheet opens, so it says good evening in the evening
  const [greeting, setGreeting] = useState("");
  const end = useRef<HTMLDivElement>(null);

  // one question at a time; Stop (or a new sheet) makes any late answer stale
  const [waiting, setWaiting] = useState<{ q: string; since: number } | null>(null);
  const qc = useQueryClient();
  const allowanceQ = useQuery({ queryKey: ["ask-allowance"], queryFn: () => askAllowance() });
  const allowance = allowanceQ.data;
  const out = allowance?.left === 0;
  const opensAt = allowance?.resetsAt
    ? new Date(allowance.resetsAt).toLocaleString("en-GB", {
        weekday: "short",
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";
  const [now, setNow] = useState(() => Date.now());
  const asked = useRef(0);
  const send = (q: string) => {
    const text = q.trim();
    if (!text || waiting || out) return;
    const ticket = ++asked.current;
    setError(null);
    setWaiting({ q: text, since: Date.now() });
    const reply = askPlanner({
      data: {
        question: text,
        today,
        now: nowMinutes(),
        zone: deviceZone(),
        history: turns.slice(-4).map((t) => ({ q: t.q, a: t.r.answer })),
        busy: Array.from({ length: 7 }, (_, i) => addDays(today, i)).flatMap((date) =>
          eventsOn(calendar.events, date).flatMap((e) =>
            e.start === null || e.end === null
              ? []
              : [
                  {
                    date,
                    title: e.title.slice(0, 300),
                    start: e.start,
                    end: Math.min(1440, e.end),
                  },
                ],
          ),
        ),
      },
    });
    // never wait forever: the server answers well inside this, even without the AI
    const limit = new Promise<never>((_, reject) =>
      setTimeout(
        () => reject(new Error("That took too long. Try again, or ask it a shorter way.")),
        35_000,
      ),
    );
    Promise.race([reply, limit])
      .then((r) => {
        if (ticket !== asked.current) return;
        setTurns((all) => [...all, { q: text, r }]);
        setQuestion("");
      })
      .catch(
        (e: Error) =>
          ticket === asked.current && setError(e.message || "Something went wrong. Try again."),
      )
      .finally(() => {
        if (ticket === asked.current) setWaiting(null);
        void qc.invalidateQueries({ queryKey: ["ask-allowance"] });
      });
  };
  const stop = () => {
    asked.current++;
    setWaiting(null);
  };
  useEffect(() => {
    if (!waiting) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [waiting]);

  useEffect(() => {
    const on = (e: Event) => {
      const q = (e as CustomEvent<string>).detail;
      setGreeting(askGreeting(nowMinutes(), name, ui.pronouns));
      setOpen(true);
      if (q) send(q);
    };
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  });
  useEffect(() => end.current?.scrollIntoView({ block: "nearest" }), [turns.length, waiting]);

  async function apply(i: number) {
    const { add, move, edit = [] } = turns[i]!.r;
    try {
      const made = await Promise.all(
        add.map((a) =>
          taskM.create.mutateAsync({
            title: a.title,
            date: a.date,
            start_time: a.start,
            end_time: a.end,
            ...categoryPayload(a.category_key),
            source: "suggestion",
            status: "planned",
          }),
        ),
      );
      await Promise.all(
        move.map((m) =>
          taskM.update.mutateAsync({
            id: m.id,
            date: m.date,
            start_time: m.start,
            end_time: m.end,
          }),
        ),
      );
      await Promise.all(edit.map((e) => taskM.update.mutateAsync({ id: e.id, ...e.set })));
      // the undo lives here, not in a toast, because the open sheet blocks taps behind it
      const undo = () =>
        Promise.all([
          ...made.flatMap((t) => (t ? [taskM.remove.mutateAsync(t.id)] : [])),
          ...move.map((m) =>
            taskM.update.mutateAsync({
              id: m.id,
              date: m.was.date,
              start_time: m.was.start,
              end_time: m.was.end,
            }),
          ),
          ...edit.map((e) => taskM.update.mutateAsync({ id: e.id, ...e.was })),
        ]);
      setTurns((all) => all.map((t, j) => (j === i ? { ...t, undo } : t)));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "That didn't save. Try again.");
    }
  }

  return (
    <Sheet
      open={open}
      onClose={() => setOpen(false)}
      title="Ask DayFlow"
      description="Ask about your plan in your own words. Nothing changes until you tap Apply."
      size="lg"
    >
      <div className="space-y-4">
        <div className="flex items-start gap-2.5">
          <span className="grid size-8 shrink-0 place-items-center rounded-full bg-olive text-cream">
            <Sparkles size={15} aria-hidden />
          </span>
          <p className="max-w-[85%] rounded-2xl rounded-tl-md bg-ink/5 px-3.5 py-2.5 text-body-sm">
            {greeting || askGreeting(nowMinutes(), name, ui.pronouns)}
          </p>
        </div>

        {!turns.length && !waiting && (
          <div className="flex flex-wrap gap-2 pl-10">
            {STARTERS.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => send(s)}
                className="rounded-full border border-line px-3.5 py-2 text-left text-body-sm hover:bg-ink/5"
              >
                {s}
              </button>
            ))}
          </div>
        )}

        {turns.map((t, i) => (
          <div key={i} className="space-y-2">
            <p className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-ink px-3.5 py-2 text-body-sm text-cream">
              {t.q}
            </p>
            <div className="max-w-[92%] whitespace-pre-line rounded-2xl rounded-bl-md bg-ink/5 px-3.5 py-2.5 text-body-sm">
              {t.r.answer || "I couldn't work that out. Try asking another way."}
            </div>
            {t.r.offline && (
              <p className="text-meta text-inksoft">
                Answered straight from your plan, as the AI was slow to reply.
              </p>
            )}
            {(t.r.add.length > 0 || t.r.move.length > 0 || (t.r.edit?.length ?? 0) > 0) && (
              <Changes
                turn={t}
                onApply={() => apply(i)}
                onUndo={() =>
                  t.undo?.().then(
                    () => setTurns((all) => all.map((x, j) => (j === i ? { q: x.q, r: x.r } : x))),
                    (e: Error) => toast.error(e.message),
                  )
                }
              />
            )}
          </div>
        ))}

        {waiting && (
          <div className="space-y-2">
            <p className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-ink px-3.5 py-2 text-body-sm text-cream">
              {waiting.q}
            </p>
            <p
              className="flex flex-wrap items-center gap-2 text-body-sm text-inksoft"
              role="status"
            >
              <Sparkles size={15} className="animate-pulse text-olive" aria-hidden />
              {now - waiting.since < 8000
                ? "Looking at your week…"
                : "Still thinking. This can take up to half a minute."}
              <button type="button" onClick={stop} className="font-semibold underline">
                Stop
              </button>
            </p>
          </div>
        )}
        {error && (
          <p className="text-body-sm text-rose" role="alert">
            {error}
          </p>
        )}
        <div ref={end} />

        {allowance && (
          <p className="text-meta text-inksoft">
            {out
              ? `You've used your ${ASK_LIMIT} messages for now. The next one opens ${opensAt}.`
              : `${ASK_LIMIT} messages every 3 days. ${allowance.left} left.`}
          </p>
        )}

        <form
          className="sticky bottom-0 flex items-center gap-2 bg-cream pt-1"
          onSubmit={(e) => {
            e.preventDefault();
            send(question);
          }}
        >
          <input
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            maxLength={500}
            placeholder={
              out
                ? "Messages are paused for now"
                : turns.length
                  ? "Ask a follow-up"
                  : "Ask about your plan"
            }
            aria-label="Your question"
            disabled={out}
            className="field min-w-0 flex-1"
          />
          <DFButton
            type="submit"
            size="icon"
            aria-label="Send"
            disabled={!question.trim() || !!waiting || out}
          >
            <ArrowUp size={18} aria-hidden />
          </DFButton>
        </form>
      </div>
    </Sheet>
  );
}

function Changes({
  turn,
  onApply,
  onUndo,
}: {
  turn: Turn;
  onApply: () => void;
  onUndo: () => void;
}) {
  const today = isoDate();
  const day = (d: string) =>
    d === today ? "today" : d === addDays(today, 1) ? "tomorrow" : longDate(d);
  const when = (d: string, s: string | null, e: string | null) =>
    `${day(d)}${s ? `, ${s} to ${e}` : ", any time"}`;
  const { add, move, edit = [], dropped } = turn.r;
  return (
    <section aria-label="Suggested changes" className="card max-w-[92%] p-4">
      <ul className="space-y-1.5 text-body-sm">
        {add.map((a, i) => (
          <li key={`a${i}`}>
            <span className="font-semibold">Add</span> {a.title}, {when(a.date, a.start, a.end)}
          </li>
        ))}
        {move.map((m) => (
          <li key={m.id}>
            <span className="font-semibold">Move</span> {m.title} to {when(m.date, m.start, m.end)}
          </li>
        ))}
        {edit.map((e) => (
          <li key={`e${e.id}`}>
            <span className="font-semibold">Change</span> {e.title}: {editWords(e)}
          </li>
        ))}
      </ul>
      {dropped > 0 && (
        <p className="mt-2 text-meta text-inksoft">
          {dropped === 1 ? "One idea" : `${dropped} ideas`} didn't fit your free time, so{" "}
          {dropped === 1 ? "it's" : "they're"} left out.
        </p>
      )}
      <div className="mt-3">
        {turn.undo ? (
          <p className="flex items-center gap-3 text-meta">
            <span className="font-semibold text-olive">Applied to your plan.</span>
            <button type="button" onClick={onUndo} className="font-semibold underline">
              Undo
            </button>
          </p>
        ) : (
          <DFButton size="sm" onClick={onApply}>
            Apply {add.length + move.length + edit.length === 1 ? "this change" : "these changes"}
          </DFButton>
        )}
      </div>
    </section>
  );
}

/** An edit in plain words: "rename to X, high priority, 45 min, 3 new steps". */
function editWords({ set, was }: PlanEdit) {
  const steps = (set.steps?.length ?? 0) - (was.steps?.length ?? 0);
  return [
    set.title && `rename to “${set.title}”`,
    set.priority && `${["", "high", "normal", "low"][set.priority]} priority`,
    set.estimate_minutes && `about ${fmtDuration(set.estimate_minutes)}`,
    set.end_time && `ends at ${set.end_time}`,
    steps > 0 &&
      `${steps} new ${steps === 1 ? "step" : "steps"}: ${set
        .steps!.slice(-steps)
        .map((x) => x.title)
        .join(", ")}`,
  ]
    .filter(Boolean)
    .join(", ");
}

/** The way into Ask DayFlow on Today: looks like the start of a chat, and opens one. */
/** Ask DayFlow: a round button in the phone header, a full row in the sidebar. */
export function AskSideButton() {
  return (
    <button
      type="button"
      onClick={() => openAsk()}
      aria-label="Ask DayFlow"
      className="grid size-9 shrink-0 place-items-center rounded-full bg-olive/12 text-body-sm font-semibold text-ink hover:bg-olive/20 min-[900px]:order-last min-[900px]:col-span-2 min-[900px]:flex min-[900px]:h-10 min-[900px]:w-full min-[900px]:items-center min-[900px]:justify-start min-[900px]:gap-2 min-[900px]:rounded-xl min-[900px]:px-3"
    >
      <Sparkles size={17} className="text-olive" aria-hidden />
      <span className="hidden min-[900px]:inline">Ask DayFlow</span>
    </button>
  );
}
