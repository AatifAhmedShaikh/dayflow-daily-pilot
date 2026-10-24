import { createFileRoute } from "@tanstack/react-router";
import { Upload } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { AppShell, PageHeader } from "@/components/dayflow/AppShell";
import { DFButton } from "@/components/dayflow/Button";
import { DEFAULT_WARN } from "@/lib/academics";
import { useAllDeadlines, useDeadlineMutations, useUi, useUpdateUi } from "@/lib/api";
import { readDocument } from "@/lib/file-reader";
import { readYearCalendar, type ParsedPeriod } from "@/lib/ocr.functions";
import { daysUntil, isoDate, longDate, parseISODate, shortDate } from "@/lib/time";
import {
  DEFAULT_REMIND,
  PERIOD_KINDS,
  PERIOD_LABEL,
  type PeriodKind,
  type YearPeriod,
} from "@/lib/year";

export const Route = createFileRoute("/_authenticated/year")({
  head: () => ({
    meta: [
      { title: "Year calendar | DayFlow" },
      {
        name: "description",
        content: "Your academic or office calendar for the year, with reminders before each part.",
      },
      { property: "og:title", content: "Year calendar | DayFlow" },
      {
        property: "og:description",
        content: "Your academic or office calendar for the year, with reminders before each part.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: YearPage,
});

const input =
  "h-10 rounded-lg border border-line bg-paper px-2.5 text-[14px] outline-none focus:border-ink";

const KIND_TONE: Record<PeriodKind, string> = {
  term: "bg-olive/15",
  exam: "bg-rose/15",
  break: "bg-amber/30",
  event: "bg-sky/20",
};

const span = (p: Pick<YearPeriod, "start" | "end">) =>
  p.end > p.start ? `${shortDate(p.start)} to ${shortDate(p.end)}` : longDate(p.start);

function status(p: YearPeriod, today: string) {
  if (p.end < today) return { label: "Done", tone: "text-inksoft" };
  if (p.start <= today)
    return {
      label: p.end > p.start ? `On now · ends ${shortDate(p.end)}` : "Today",
      tone: "text-olive",
    };
  const n = daysUntil(p.start, today);
  return {
    label: n === 1 ? "Tomorrow" : `In ${n} days`,
    tone: n <= Math.max(1, p.remind) ? "text-rose" : "text-ink",
  };
}

const withIds = (list: ParsedPeriod[]): YearPeriod[] =>
  list.map((p) => ({ ...p, id: crypto.randomUUID(), remind: DEFAULT_REMIND[p.kind] }));

function YearPage() {
  const today = isoDate();
  const { ui, isLoading } = useUi();
  const update = useUpdateUi();
  const periods = ui.year;
  const [kind, setKind] = useState<PeriodKind>("exam");

  const add = (list: ParsedPeriod[]) =>
    update.save((cur) => ({ year: [...cur.year, ...withIds(list)] }));
  const change = (id: string, patch: Partial<YearPeriod>) =>
    update.save((cur) => ({ year: cur.year.map((p) => (p.id === id ? { ...p, ...patch } : p)) }));

  const now = periods.filter((p) => p.start <= today && today <= p.end);
  const next = periods.filter((p) => p.start > today).slice(0, 3);
  const months = new Map<string, YearPeriod[]>();
  for (const p of periods)
    months.set(p.start.slice(0, 7), [...(months.get(p.start.slice(0, 7)) ?? []), p]);

  return (
    <AppShell>
      <div className="space-y-7">
        <PageHeader
          eyebrow="The whole year"
          title="Year calendar"
          subtitle="Upload your academic or office calendar once. DayFlow shows what's on now and what's next, puts it on your days, and reminds you before each part starts."
        />

        {periods.length > 0 && (
          <section className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-2xl border-2 border-ink bg-cream p-4">
              <p className="text-[12px] font-semibold uppercase tracking-wide text-inksoft">
                Right now
              </p>
              {now.length ? (
                <ul className="mt-2 space-y-1.5">
                  {now.map((p) => (
                    <li key={p.id}>
                      <p className="font-extrabold">{p.title}</p>
                      <p className="text-[13px] text-inksoft">
                        {PERIOD_LABEL[p.kind]} ·{" "}
                        {p.end > p.start ? `until ${longDate(p.end)}` : "today"}
                      </p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-[14px] text-inksoft">Nothing on the calendar today.</p>
              )}
            </div>
            <div className="rounded-2xl border-2 border-ink bg-cream p-4">
              <p className="text-[12px] font-semibold uppercase tracking-wide text-inksoft">
                Coming up
              </p>
              {next.length ? (
                <ul className="mt-2 space-y-1.5">
                  {next.map((p) => (
                    <li key={p.id} className="flex items-baseline justify-between gap-3">
                      <span className="min-w-0">
                        <span className="block truncate font-extrabold">{p.title}</span>
                        <span className="text-[13px] text-inksoft">{span(p)}</span>
                      </span>
                      <span
                        className={`shrink-0 text-[14px] font-bold tnum ${status(p, today).tone}`}
                      >
                        {status(p, today).label}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-[14px] text-inksoft">Nothing else this year.</p>
              )}
            </div>
          </section>
        )}

        <YearUpload existing={periods} onAdd={add} />

        <section className="rounded-2xl border border-line bg-cream p-5">
          <h2 className="text-[16px] font-extrabold">Add one yourself</h2>
          <form
            className="mt-3 flex flex-wrap items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const form = e.currentTarget;
              const data = new FormData(form);
              const title = String(data.get("title") ?? "").trim();
              const start = String(data.get("start") ?? "");
              const end = String(data.get("end") ?? "");
              if (!title || !start) {
                toast.error("It needs a name and a first day.");
                return;
              }
              add([{ title, kind, start, end: end >= start ? end : start }]);
              form.reset();
              toast.success(`${title} is on your year.`);
            }}
          >
            <input
              name="title"
              placeholder="Diwali vacation"
              aria-label="Name"
              maxLength={80}
              className={`${input} min-w-[180px] flex-1`}
            />
            <select
              aria-label="Kind"
              value={kind}
              onChange={(e) => setKind(e.target.value as PeriodKind)}
              className={input}
            >
              {PERIOD_KINDS.map((k) => (
                <option key={k} value={k}>
                  {PERIOD_LABEL[k]}
                </option>
              ))}
            </select>
            <label className="flex items-center gap-1.5 text-[13px] text-inksoft">
              From
              <input name="start" type="date" aria-label="First day" className={input} />
            </label>
            <label className="flex items-center gap-1.5 text-[13px] text-inksoft">
              to
              <input name="end" type="date" aria-label="Last day (optional)" className={input} />
            </label>
            <DFButton type="submit" size="sm">
              Add
            </DFButton>
          </form>
        </section>

        {isLoading ? (
          <p className="text-[14px] text-inksoft">Loading your year…</p>
        ) : !periods.length ? (
          <p className="text-[15px] text-inksoft">
            Nothing on your year yet. Upload your academic or office calendar above.
          </p>
        ) : (
          <section className="space-y-5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-[18px] font-extrabold">Everything on it ({periods.length})</h2>
              <DFButton
                size="sm"
                variant="danger"
                onClick={() => {
                  if (window.confirm("Clear your whole year calendar?")) update.save({ year: [] });
                }}
              >
                Clear all
              </DFButton>
            </div>
            {[...months].map(([month, list]) => (
              <div key={month}>
                <h3 className="text-[13px] font-semibold uppercase tracking-wide text-inksoft">
                  {parseISODate(`${month}-01`).toLocaleDateString(undefined, {
                    month: "long",
                    year: "numeric",
                  })}
                </h3>
                <ul className="mt-2 divide-y divide-line rounded-2xl border border-line bg-cream">
                  {list.map((p) => {
                    const s = status(p, today);
                    return (
                      <li
                        key={p.id}
                        className={`flex flex-wrap items-center gap-x-3 gap-y-2 p-3 ${p.end < today ? "opacity-60" : ""}`}
                      >
                        <span
                          className={`rounded-full px-2 py-0.5 text-[12px] font-semibold ${KIND_TONE[p.kind]}`}
                        >
                          {PERIOD_LABEL[p.kind]}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block font-bold">{p.title}</span>
                          <span className="text-[13px] text-inksoft">{span(p)}</span>
                        </span>
                        <span className={`text-[13px] font-bold tnum ${s.tone}`}>{s.label}</span>
                        {p.end >= today && (
                          <label className="flex items-center gap-1.5 text-[12px] text-inksoft">
                            Remind
                            <input
                              type="number"
                              min={0}
                              max={60}
                              defaultValue={p.remind}
                              aria-label={`Days before ${p.title} to remind you`}
                              className={`${input} h-8 w-14`}
                              onBlur={(e) => {
                                const n = Math.min(
                                  60,
                                  Math.max(0, Math.round(Number(e.target.value))),
                                );
                                if (Number.isFinite(n) && n !== p.remind)
                                  change(p.id, { remind: n });
                              }}
                            />
                            days ahead
                          </label>
                        )}
                        <button
                          className="text-[13px] text-rose underline"
                          onClick={() =>
                            update.save((cur) => ({ year: cur.year.filter((x) => x.id !== p.id) }))
                          }
                        >
                          Remove
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </section>
        )}
      </div>
    </AppShell>
  );
}

type Found = ParsedPeriod & { keep: boolean; dupe: boolean };

/** A photo, screenshot or PDF of a year calendar becomes periods you check before they're added. */
function YearUpload({
  existing,
  onAdd,
}: {
  existing: YearPeriod[];
  onAdd: (list: ParsedPeriod[]) => void;
}) {
  const [who, setWho] = useState("");
  const [reading, setReading] = useState<string | null>(null);
  const [found, setFound] = useState<Found[] | null>(null);
  const [toBoard, setToBoard] = useState(true);
  const [saving, setSaving] = useState(false);
  const deadlines = useAllDeadlines();
  const deadlineM = useDeadlineMutations();

  async function read(files: File[]) {
    if (!files.length) return;
    try {
      setReading("Preparing your file…");
      // calendars are tables, so PDF pages are read as pictures too
      const doc = await readDocument(files, "timetable");
      setReading("Reading the calendar…");
      const res = await readYearCalendar({ data: { doc, today: isoDate(), who } });
      if (!res.periods.length) {
        toast.error("No dates were found. Try a sharper photo, or add them below.");
        return;
      }
      const have = new Set(existing.map((p) => `${p.start}|${p.title.toLowerCase()}`));
      setFound(
        res.periods.map((p) => {
          const dupe = have.has(`${p.start}|${p.title.toLowerCase()}`);
          return { ...p, keep: !dupe, dupe };
        }),
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Reading that file failed. Try again.");
    } finally {
      setReading(null);
    }
  }

  const set = (i: number, patch: Partial<Found>) =>
    setFound((list) => list && list.map((f, j) => (j === i ? { ...f, ...patch } : f)));
  const picked = (found ?? []).filter((f) => f.keep && f.title.trim() && f.start);
  const today = isoDate();
  const onBoard = new Set((deadlines.data ?? []).map((d) => `${d.date}|${d.title.toLowerCase()}`));
  // exams still ahead also go on the Deadlines board, for countdowns and revision planning
  const exams = picked.filter(
    (f) =>
      f.kind === "exam" &&
      f.start >= today &&
      !onBoard.has(`${f.start}|${f.title.trim().toLowerCase()}`),
  );

  async function save() {
    setSaving(true);
    onAdd(
      picked.map((f) => ({
        title: f.title.trim(),
        kind: f.kind,
        start: f.start,
        end: f.end >= f.start ? f.end : f.start,
      })),
    );
    try {
      if (toBoard)
        await Promise.all(
          exams.map((f) =>
            deadlineM.create.mutateAsync({
              title: f.title.trim(),
              date: f.start,
              type: "exam",
              priority: 1,
              due_time: null,
              warn_days: DEFAULT_WARN.exam,
            }),
          ),
        );
      toast.success(
        `${picked.length} added to your year${toBoard && exams.length ? `, ${exams.length} exam${exams.length === 1 ? "" : "s"} on the Deadlines board` : ""}.`,
      );
    } catch (e) {
      toast.error(
        `Saved to your year, but the exams didn't reach the Deadlines board: ${e instanceof Error ? e.message : "try adding them there"}.`,
      );
    } finally {
      setSaving(false);
      setFound(null);
    }
  }

  return (
    <section className="rounded-2xl border border-line bg-cream p-5">
      <h2 className="text-[16px] font-extrabold">Upload your year calendar</h2>
      <p className="mt-1 text-[14px] text-inksoft">
        A photo, screenshot or PDF of your academic calendar or office holiday list. DayFlow reads
        every term, exam, break and event, and you check them before they're added.
      </p>
      {!found && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input
            value={who}
            onChange={(e) => setWho(e.target.value)}
            maxLength={120}
            placeholder="Your column, e.g. B Tech year 3 (optional)"
            aria-label="Which program, year or group's dates to use"
            className={`${input} min-w-[220px] flex-1`}
          />
          <label
            className={`inline-flex h-10 cursor-pointer items-center gap-2 rounded-full border-2 border-ink px-4 text-[14px] font-semibold ${reading ? "pointer-events-none opacity-60" : ""}`}
          >
            <Upload size={16} aria-hidden />
            {reading ?? "Choose a photo or PDF"}
            <input
              type="file"
              accept="image/*,application/pdf,text/plain,.heic,.heif"
              multiple
              className="sr-only"
              disabled={!!reading}
              onChange={(e) => {
                void read([...(e.target.files ?? [])]);
                e.target.value = "";
              }}
            />
          </label>
        </div>
      )}
      {found && (
        <>
          <p className="mt-3 text-[13px] font-semibold text-inksoft">
            Found {found.length}. Untick anything you don't want, and fix any that look off.
          </p>
          <ul className="mt-2 divide-y divide-line">
            {found.map((f, i) => (
              <li key={i} className="flex items-start gap-3 py-3">
                <input
                  type="checkbox"
                  checked={f.keep}
                  onChange={(e) => set(i, { keep: e.target.checked })}
                  aria-label={`Add ${f.title}`}
                  className="mt-3 h-4 w-4 shrink-0 accent-[var(--olive)]"
                />
                <div className="min-w-0 flex-1 space-y-2">
                  <input
                    value={f.title}
                    maxLength={80}
                    onChange={(e) => set(i, { title: e.target.value })}
                    aria-label="Name"
                    className={`${input} w-full`}
                  />
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    <select
                      value={f.kind}
                      onChange={(e) => set(i, { kind: e.target.value as PeriodKind })}
                      aria-label="Kind"
                      className={`${input} col-span-2 w-full sm:col-span-1`}
                    >
                      {PERIOD_KINDS.map((k) => (
                        <option key={k} value={k}>
                          {PERIOD_LABEL[k]}
                        </option>
                      ))}
                    </select>
                    <input
                      type="date"
                      value={f.start}
                      onChange={(e) => set(i, { start: e.target.value })}
                      aria-label="First day"
                      className={`${input} w-full`}
                    />
                    <input
                      type="date"
                      value={f.end}
                      min={f.start}
                      onChange={(e) => set(i, { end: e.target.value })}
                      aria-label="Last day"
                      className={`${input} w-full`}
                    />
                  </div>
                  {f.dupe && <p className="text-[12px] text-inksoft">Already on your year.</p>}
                </div>
              </li>
            ))}
          </ul>
          {exams.length > 0 && (
            <label className="mt-3 flex items-start gap-2 text-[14px]">
              <input
                type="checkbox"
                checked={toBoard}
                onChange={(e) => setToBoard(e.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--olive)]"
              />
              Also put {exams.length} upcoming exam{exams.length === 1 ? "" : "s"} on the Deadlines
              board, with countdowns and revision planning
            </label>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            <DFButton size="sm" disabled={!picked.length || saving} onClick={() => void save()}>
              {saving ? "Adding…" : `Add ${picked.length} to your year`}
            </DFButton>
            <DFButton size="sm" variant="quiet" onClick={() => setFound(null)}>
              Cancel
            </DFButton>
          </div>
        </>
      )}
    </section>
  );
}
