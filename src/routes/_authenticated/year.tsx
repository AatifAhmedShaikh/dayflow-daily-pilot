import { createFileRoute } from "@tanstack/react-router";
import { Upload, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { AppShell, PageHeader } from "@/components/dayflow/AppShell";
import { DFButton } from "@/components/dayflow/Button";
import { useClock } from "@/hooks/useClock";
import { useAllDeadlines, useDeadlineMutations, useUi, useUpdateUi } from "@/lib/api";
import { expandEvents } from "@/lib/calendar";
import { readDocument } from "@/lib/file-reader";
import { readYearCalendar } from "@/lib/ocr.functions";
import { addDays, isoDate, parseISODate } from "@/lib/time";
import {
  YEAR_KINDS,
  YEAR_KIND_LABEL,
  comingUp,
  itemsFromEvents,
  newYearId,
  whenLabel,
  type ParsedYearItem,
  type YearItem,
  type YearKind,
} from "@/lib/year-calendar";
import { toastUndo } from "@/lib/undo";

export const Route = createFileRoute("/_authenticated/year")({
  head: () => ({
    meta: [
      { title: "Year calendar | DayFlow" },
      {
        name: "description",
        content: "Your office or academic calendar for the whole year, with reminders.",
      },
      { property: "og:title", content: "Year calendar | DayFlow" },
      {
        property: "og:description",
        content: "Your office or academic calendar for the whole year, with reminders.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: YearPage,
});

const input =
  "h-10 rounded-lg border border-line bg-paper px-2.5 text-[14px] outline-none focus:border-ink";

const BADGE: Record<YearKind, string> = {
  term: "bg-olive/12 text-olive",
  exam: "bg-rose/12 text-rose",
  holiday: "bg-amber/30 text-ink",
  deadline: "bg-rose/12 text-rose",
  event: "bg-sky/20 text-ink",
};

const dayLabel = (iso: string) =>
  parseISODate(iso).toLocaleDateString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
  });

const rangeLabel = (i: Pick<YearItem, "start" | "end">) =>
  i.start === i.end ? dayLabel(i.start) : `${dayLabel(i.start)} to ${dayLabel(i.end)}`;

const monthLabel = (key: string) =>
  parseISODate(`${key}-01`).toLocaleDateString(undefined, { month: "long", year: "numeric" });

type Row = { item: YearItem; calendar: string };

/** The calendar that holds dates added by hand. */
const MINE = "mine";

function YearPage() {
  const { today } = useClock();
  const { ui } = useUi();
  const update = useUpdateUi();
  const calendars = ui.yearCalendars;
  const [kind, setKind] = useState<YearKind>("event");
  const board = useAllDeadlines();
  const deadlineM = useDeadlineMutations();

  // dates typed in by hand live in their own calendar, made the first time one is added
  const addMine = (item: ParsedYearItem) =>
    update.save((u) => {
      const entry = { ...item, id: newYearId() };
      return {
        yearCalendars: u.yearCalendars.some((c) => c.id === MINE)
          ? u.yearCalendars.map((c) => (c.id === MINE ? { ...c, items: [...c.items, entry] } : c))
          : [...u.yearCalendars, { id: MINE, name: "My dates", remind: true, items: [entry] }],
      };
    });

  const rows: Row[] = calendars
    .flatMap((c) => c.items.map((item) => ({ item, calendar: c.name })))
    .sort(
      (a, b) =>
        a.item.start.localeCompare(b.item.start) || a.item.title.localeCompare(b.item.title),
    );
  const earlier = rows.filter((r) => r.item.end < today);
  // something already under way sits under this month, not the month it began in
  const months = new Map<string, Row[]>();
  for (const r of rows.filter((r) => r.item.end >= today)) {
    const key = (r.item.start < today ? today : r.item.start).slice(0, 7);
    months.set(key, [...(months.get(key) ?? []), r]);
  }
  const soon = comingUp(calendars, today, 3);

  const removeItem = (id: string) =>
    update.save((u) => ({
      yearCalendars: u.yearCalendars.map((c) => ({
        ...c,
        items: c.items.filter((i) => i.id !== id),
      })),
    }));

  const line = (r: Row, withDate = true) => (
    <li key={r.item.id} className="flex items-start gap-3 py-3">
      <div className="min-w-0 flex-1">
        <p className="text-[15px] font-semibold leading-snug">{r.item.title}</p>
        <p className="mt-0.5 text-[13px] text-inksoft">
          {withDate && `${rangeLabel(r.item)} · `}
          {whenLabel(r.item, today)}
          {calendars.length > 1 && ` · ${r.calendar}`}
        </p>
      </div>
      <span
        className={`mt-0.5 shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${BADGE[r.item.kind]}`}
      >
        {YEAR_KIND_LABEL[r.item.kind]}
      </span>
      <button
        aria-label={`Remove ${r.item.title}`}
        onClick={() => removeItem(r.item.id)}
        className="grid size-8 shrink-0 place-items-center rounded-full text-inksoft hover:bg-ink/5"
      >
        <X size={16} aria-hidden />
      </button>
    </li>
  );

  return (
    <AppShell>
      <div className="space-y-7">
        <PageHeader
          eyebrow="Your year"
          title="Year calendar"
          subtitle="Upload your office or academic calendar once. See when everything is, and get a reminder before each date."
        />

        <YearUpload
          onAdd={(name, items, toBoard) => {
            update.save((u) => ({
              yearCalendars: [
                ...u.yearCalendars,
                {
                  id: newYearId(),
                  name,
                  remind: true,
                  items: items.map((i) => ({ ...i, id: newYearId() })),
                },
              ],
            }));
            // upcoming exams also go on the Deadlines board, skipping any already there
            const have = new Set(
              (board.data ?? []).map((d) => `${d.date}|${d.title.toLowerCase()}`),
            );
            const exams = toBoard
              ? items.filter(
                  (i) =>
                    i.kind === "exam" &&
                    i.start >= today &&
                    !have.has(`${i.start}|${i.title.toLowerCase()}`),
                )
              : [];
            const done = `${name} added. You'll get a reminder before each date.`;
            if (!exams.length) return void toast.success(done);
            Promise.all(
              exams.map((i) =>
                deadlineM.create.mutateAsync({
                  title: i.title,
                  date: i.start,
                  type: "exam",
                  priority: 1,
                  due_time: null,
                  warn_days: 14,
                }),
              ),
            ).then(
              () =>
                toast.success(
                  `${done} ${exams.length} exam${exams.length === 1 ? " is" : "s are"} on your Deadlines board too.`,
                ),
              (e: Error) => toast.error(`${done} The exams didn't reach Deadlines: ${e.message}`),
            );
          }}
        />

        <section className="rounded-2xl border border-line bg-cream p-5">
          <h2 className="text-[16px] font-extrabold">Add one yourself</h2>
          <form
            className="mt-3 space-y-2"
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
              addMine({ title, kind, start, end: end >= start ? end : start });
              form.reset();
              toast.success(`${title} is on your year.`);
            }}
          >
            <input
              name="title"
              placeholder="Diwali vacation"
              aria-label="Name"
              maxLength={80}
              className={`${input} h-11 w-full`}
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                aria-label="Kind"
                value={kind}
                onChange={(e) => setKind(e.target.value as YearKind)}
                className={`${input} col-span-2 w-full`}
              >
                {YEAR_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {YEAR_KIND_LABEL[k]}
                  </option>
                ))}
              </select>
              <label className="block text-[12px] text-inksoft">
                First day
                <input name="start" type="date" className={`${input} mt-1 w-full`} />
              </label>
              <label className="block text-[12px] text-inksoft">
                Last day (optional)
                <input name="end" type="date" className={`${input} mt-1 w-full`} />
              </label>
            </div>
            <DFButton type="submit" size="sm">
              Add
            </DFButton>
          </form>
        </section>

        {soon.length > 0 && (
          <section className="rounded-2xl border border-amber/50 bg-amber/15 p-5">
            <h2 className="text-[16px] font-extrabold">Coming up</h2>
            <ul className="mt-1 divide-y divide-line">
              {soon.map(({ item, calendar }) => line({ item, calendar }))}
            </ul>
          </section>
        )}

        {calendars.length > 0 && (
          <section className="rounded-2xl border border-line bg-cream p-5">
            <h2 className="text-[16px] font-extrabold">Your calendars</h2>
            <ul className="mt-1 divide-y divide-line">
              {calendars.map((c) => (
                <li key={c.id} className="py-3">
                  <div className="flex items-center justify-between gap-3">
                    <p className="min-w-0 truncate text-[15px] font-semibold">{c.name}</p>
                    <span className="shrink-0 text-[13px] text-inksoft">
                      {c.items.length} date{c.items.length === 1 ? "" : "s"}
                    </span>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                    <label className="flex items-center gap-2.5 text-[14px]">
                      <input
                        type="checkbox"
                        checked={c.remind}
                        onChange={(e) =>
                          update.save((u) => ({
                            yearCalendars: u.yearCalendars.map((x) =>
                              x.id === c.id ? { ...x, remind: e.target.checked } : x,
                            ),
                          }))
                        }
                        className="h-4 w-4 accent-[var(--olive)]"
                      />
                      Remind me before each date
                    </label>
                    <button
                      className="text-[13px] text-rose underline"
                      onClick={() => {
                        update.save((u) => ({
                          yearCalendars: u.yearCalendars.filter((x) => x.id !== c.id),
                        }));
                        toastUndo(`Removed ${c.name} and its ${c.items.length} dates.`, () =>
                          update.save((u) => ({ yearCalendars: [...u.yearCalendars, c] })),
                        );
                      }}
                    >
                      Remove
                    </button>
                  </div>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-[12px] text-inksoft">
              Reminders come the evening before, and a week ahead for exams and deadlines.
            </p>
          </section>
        )}

        {[...months].map(([key, list]) => (
          <section key={key}>
            <h2 className="mb-1 text-[13px] font-bold uppercase tracking-[0.16em] text-inksoft">
              {monthLabel(key)}
            </h2>
            <ul className="divide-y divide-line rounded-2xl border border-line bg-cream px-4">
              {list.map((r) => line(r))}
            </ul>
          </section>
        ))}

        {earlier.length > 0 && (
          <details className="rounded-2xl border border-line bg-cream px-4">
            <summary className="cursor-pointer py-3 text-[14px] font-semibold">
              Earlier dates ({earlier.length})
            </summary>
            <ul className="divide-y divide-line">{earlier.map((r) => line(r))}</ul>
          </details>
        )}
      </div>
    </AppShell>
  );
}

type Found = ParsedYearItem & { keep: boolean };

/** A photo, PDF, spreadsheet or .ics file of a whole year's dates, checked before it's added. */
function YearUpload({
  onAdd,
}: {
  onAdd: (name: string, items: ParsedYearItem[], toBoard: boolean) => void;
}) {
  const [reading, setReading] = useState<string | null>(null);
  const [found, setFound] = useState<{ name: string; items: Found[] } | null>(null);
  const [who, setWho] = useState("");
  const [toBoard, setToBoard] = useState(true);

  async function read(files: File[]) {
    if (!files.length) return;
    try {
      setReading("Preparing your file…");
      const today = new Date().toLocaleDateString("en-CA");
      const first = files[0]!;
      const asText =
        files.length === 1 && (/\.ics$/i.test(first.name) || first.type === "text/calendar")
          ? await first.text()
          : "";
      let name = "";
      let items: ParsedYearItem[];
      if (asText.includes("BEGIN:VCALENDAR")) {
        const read = expandEvents(
          asText,
          Date.parse(addDays(today, -366)),
          Date.parse(addDays(today, 2 * 366)),
        );
        name = read.name ?? "";
        items = itemsFromEvents(read.events);
      } else {
        const doc = await readDocument(files, "calendar");
        setReading("Finding the dates…");
        ({ name, items } = await readYearCalendar({ data: { doc, today, who: who.trim() } }));
      }
      if (!items.length) {
        toast.error(
          "No dates were found. Try a sharper photo or the PDF itself. For an .ics file, only all-day events are added.",
        );
        return;
      }
      setFound({
        name: name || first.name.replace(/\.[^.]+$/, "").slice(0, 60) || "My calendar",
        items: items.map((i) => ({ ...i, keep: true })),
      });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Reading that file failed. Try again.");
    } finally {
      setReading(null);
    }
  }

  const set = (i: number, patch: Partial<Found>) =>
    setFound(
      (f) => f && { ...f, items: f.items.map((x, j) => (j === i ? { ...x, ...patch } : x)) },
    );
  const kept = found?.items.filter((i) => i.keep && i.title.trim()) ?? [];
  const upcomingExams = kept.filter((i) => i.kind === "exam" && i.start >= isoDate()).length;

  return (
    <section className="rounded-2xl border border-line bg-cream p-5">
      <h2 className="text-[16px] font-extrabold">Add a calendar</h2>
      {!found && (
        <>
          <p className="mt-1 text-[14px] text-inksoft">
            A photo, screenshot or PDF of your academic year or office calendar, a spreadsheet saved
            as CSV, or an .ics file. DayFlow finds the dates and you check them before they're
            added.
          </p>
          <input
            value={who}
            onChange={(e) => setWho(e.target.value)}
            maxLength={120}
            placeholder="Your column, e.g. B Tech year 3 (optional)"
            aria-label="Which program, year or group's dates to use"
            className={`${input} mt-3 h-11 w-full`}
          />
          <p className="mt-1 text-[12px] text-inksoft">
            Many college calendars have a column for each program or year. Say which is yours.
          </p>
          <label
            className={`mt-3 inline-flex h-10 cursor-pointer items-center gap-2 rounded-full border border-ink/25 px-4 text-[14px] font-semibold ${reading ? "pointer-events-none opacity-60" : ""}`}
          >
            <Upload size={16} aria-hidden />
            {reading ?? "Choose a file"}
            <input
              type="file"
              accept="image/*,application/pdf,text/plain,text/csv,text/calendar,.ics,.csv,.heic,.heif"
              multiple
              className="sr-only"
              disabled={!!reading}
              onChange={(e) => {
                void read([...(e.target.files ?? [])]);
                e.target.value = "";
              }}
            />
          </label>
          <p className="mt-2 text-[12px] text-inksoft">
            Timed meetings in an .ics file aren't added. Connect your Outlook or Google calendar in
            Settings for those.
          </p>
        </>
      )}
      {found && (
        <>
          <label className="mt-3 block">
            <span className="mb-1.5 block text-[12px] font-semibold uppercase tracking-[0.14em] text-inksoft">
              Calendar name
            </span>
            <input
              value={found.name}
              maxLength={60}
              onChange={(e) => setFound({ ...found, name: e.target.value })}
              className={`${input} h-11 w-full`}
            />
          </label>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <p className="text-[13px] font-semibold text-inksoft">
              Found {found.items.length}. Untick anything you don't want, and fix any that look off.
            </p>
            <button
              className="text-[13px] underline"
              onClick={() => {
                const all = !found.items.every((i) => i.keep);
                setFound({ ...found, items: found.items.map((i) => ({ ...i, keep: all })) });
              }}
            >
              {found.items.every((i) => i.keep) ? "Untick all" : "Tick all"}
            </button>
          </div>
          <ul className="mt-2 max-h-[55vh] divide-y divide-line overflow-y-auto rounded-xl border border-line px-3">
            {found.items.map((f, i) => (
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
                    maxLength={120}
                    onChange={(e) => set(i, { title: e.target.value })}
                    aria-label="Name"
                    className={`${input} w-full`}
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={f.kind}
                      onChange={(e) => set(i, { kind: e.target.value as YearKind })}
                      aria-label="Kind"
                      className={`${input} col-span-2 w-full`}
                    >
                      {YEAR_KINDS.map((k) => (
                        <option key={k} value={k}>
                          {YEAR_KIND_LABEL[k]}
                        </option>
                      ))}
                    </select>
                    <input
                      type="date"
                      value={f.start}
                      onChange={(e) =>
                        set(i, {
                          start: e.target.value,
                          end: f.end < e.target.value ? e.target.value : f.end,
                        })
                      }
                      aria-label="From"
                      className={`${input} w-full`}
                    />
                    <input
                      type="date"
                      value={f.end}
                      min={f.start}
                      onChange={(e) => set(i, { end: e.target.value || f.start })}
                      aria-label="To"
                      className={`${input} w-full`}
                    />
                  </div>
                </div>
              </li>
            ))}
          </ul>
          {upcomingExams > 0 && (
            <label className="mt-3 flex items-start gap-2.5 text-[14px] leading-snug">
              <input
                type="checkbox"
                checked={toBoard}
                onChange={(e) => setToBoard(e.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--olive)]"
              />
              Also put the {upcomingExams} upcoming exam{upcomingExams === 1 ? "" : "s"} on my
              Deadlines board, for the countdown and revision planning
            </label>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            <DFButton
              size="sm"
              disabled={!kept.length || !found.name.trim()}
              onClick={() => {
                onAdd(
                  found.name.trim(),
                  kept.map(({ keep: _keep, ...item }) => item),
                  toBoard && upcomingExams > 0,
                );
                setFound(null);
              }}
            >
              Add {kept.length} date{kept.length === 1 ? "" : "s"} to my year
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
