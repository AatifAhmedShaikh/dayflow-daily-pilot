import { useState } from "react";
import { toast } from "sonner";
import { DFButton } from "@/components/dayflow/Button";
import { WEEKDAY_FULL } from "@/lib/time";
import { typeLabel, type BlockType } from "@/lib/api";
import { readDocument } from "@/lib/file-reader";
import { readTimetable } from "@/lib/ocr.functions";

export type BlockDraft = {
  id?: string;
  weekday: number;
  title: string;
  start_time: string;
  end_time: string;
  location: string;
  type: BlockType;
};

const TYPES: BlockType[] = ["class", "lecture", "meeting", "office_hours", "other"];

export function newBlockDraft(weekday = 1): BlockDraft {
  return {
    weekday,
    title: "",
    start_time: "09:00",
    end_time: "10:30",
    location: "",
    type: "class",
  };
}

// weeks start on Monday everywhere else in DayFlow, so here too
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];
const SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/**
 * Your fixed week as short rows; tap one to change it. Fully controlled: `onCommit`
 * runs when you leave a field or tap Done, so a screen can save that block there and then.
 */
export function TimetableEditor({
  blocks,
  onChange,
  onRemove,
  onCommit,
}: {
  blocks: BlockDraft[];
  onChange: (index: number, patch: Partial<BlockDraft>) => void;
  onRemove: (index: number) => void;
  onCommit?: (index: number) => void;
}) {
  const [editing, setEditing] = useState<number | null>(null);
  const byDay = WEEK_ORDER.map((wd) => ({
    wd,
    items: blocks
      .map((b, i) => ({ b, i }))
      .filter((x) => x.b.weekday === wd)
      .sort((a, z) => a.b.start_time.localeCompare(z.b.start_time)),
  }));
  const free = byDay.filter((d) => !d.items.length).map((d) => SHORT[d.wd]);

  return (
    <div className="mt-3 space-y-4">
      {byDay
        .filter((d) => d.items.length)
        .map(({ wd, items }) => (
          <section key={wd}>
            <h3 className="text-[13px] font-bold uppercase tracking-[0.14em] text-inksoft">
              {WEEKDAY_FULL[wd]}
            </h3>
            <ul className="mt-1.5 space-y-1.5">
              {items.map(({ b, i }) =>
                editing === i || !b.title.trim() ? (
                  <li
                    key={b.id ?? `new-${i}`}
                    className="rounded-xl border border-ink/20 bg-cream p-3"
                  >
                    <input
                      autoFocus={!b.title}
                      value={b.title}
                      onChange={(e) => onChange(i, { title: e.target.value })}
                      onBlur={() => onCommit?.(i)}
                      placeholder="Subject or meeting"
                      aria-label="Name"
                      className="h-10 w-full rounded-lg border border-line bg-paper px-2.5 text-[15px] font-medium outline-none focus:border-ink"
                    />
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      <input
                        type="time"
                        value={b.start_time}
                        onChange={(e) => onChange(i, { start_time: e.target.value })}
                        onBlur={() => onCommit?.(i)}
                        aria-label="Start time"
                        className={smallInput}
                      />
                      <input
                        type="time"
                        value={b.end_time}
                        onChange={(e) => onChange(i, { end_time: e.target.value })}
                        onBlur={() => onCommit?.(i)}
                        aria-label="End time"
                        className={smallInput}
                      />
                      <input
                        value={b.location}
                        onChange={(e) => onChange(i, { location: e.target.value })}
                        onBlur={() => onCommit?.(i)}
                        placeholder="Where"
                        aria-label="Location"
                        className={smallInput}
                      />
                      <select
                        value={b.type}
                        onChange={(e) => onChange(i, { type: e.target.value as BlockType })}
                        onBlur={() => onCommit?.(i)}
                        aria-label="Type"
                        className={smallInput}
                      >
                        {TYPES.map((t) => (
                          <option key={t} value={t}>
                            {typeLabel(t)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="mt-2.5 flex items-center gap-3">
                      <DFButton
                        size="sm"
                        onClick={() => {
                          onCommit?.(i);
                          setEditing(null);
                        }}
                      >
                        Done
                      </DFButton>
                      <button
                        onClick={() => {
                          setEditing(null);
                          onRemove(i);
                        }}
                        className="text-[13px] text-rose underline"
                      >
                        Remove
                      </button>
                    </div>
                  </li>
                ) : (
                  <li key={b.id ?? `new-${i}`}>
                    <button
                      onClick={() => setEditing(i)}
                      aria-label={`Edit ${b.title}, ${WEEKDAY_FULL[wd]} ${b.start_time}`}
                      className="flex w-full items-baseline gap-3 rounded-xl border border-line bg-cream px-3 py-2.5 text-left hover:border-ink/30"
                    >
                      <span className="w-[92px] shrink-0 text-[13px] font-semibold tnum">
                        {b.start_time} to {b.end_time}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[15px] font-semibold">{b.title}</span>
                        <span className="block truncate text-[12px] text-inksoft">
                          {[typeLabel(b.type), b.location].filter(Boolean).join(" · ")}
                        </span>
                      </span>
                    </button>
                  </li>
                ),
              )}
            </ul>
          </section>
        ))}
      {free.length > 0 && (
        <p className="text-[13px] text-inksoft">
          {free.length === 7 ? "Nothing fixed yet." : `Nothing fixed on ${free.join(", ")}.`}
        </p>
      )}
    </div>
  );
}

/** Add one class or meeting to as many days as it happens on, in one go. */
export function AddBlockForm({ onAdd }: { onAdd: (blocks: BlockDraft[]) => void }) {
  const [open, setOpen] = useState(false);
  const [days, setDays] = useState<number[]>([1]);
  const [draft, setDraft] = useState(() => newBlockDraft(1));
  if (!open)
    return (
      <DFButton variant="outline" size="sm" className="mt-4" onClick={() => setOpen(true)}>
        + Add a class or fixed block
      </DFButton>
    );
  return (
    <form
      className="mt-4 space-y-3 rounded-xl border border-ink/20 bg-cream p-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!draft.title.trim() || !days.length) {
          toast.error("It needs a name and at least one day.");
          return;
        }
        if (draft.start_time >= draft.end_time) {
          toast.error("The end time needs to be after the start time.");
          return;
        }
        onAdd(days.map((weekday) => ({ ...draft, title: draft.title.trim(), weekday })));
        setDraft(newBlockDraft(1));
        setDays([1]);
        setOpen(false);
      }}
    >
      <input
        autoFocus
        value={draft.title}
        onChange={(e) => setDraft({ ...draft, title: e.target.value })}
        placeholder="Subject or meeting"
        aria-label="Name"
        className="h-10 w-full rounded-lg border border-line bg-paper px-2.5 text-[15px] font-medium outline-none focus:border-ink"
      />
      <div role="group" aria-label="Days" className="flex flex-wrap gap-1.5">
        {WEEK_ORDER.map((wd) => {
          const on = days.includes(wd);
          return (
            <button
              key={wd}
              type="button"
              aria-pressed={on}
              onClick={() => setDays(on ? days.filter((d) => d !== wd) : [...days, wd])}
              className={`h-9 min-w-[46px] rounded-full px-2.5 text-[13px] font-semibold ${
                on ? "bg-ink text-cream" : "border border-line text-inksoft"
              }`}
            >
              {SHORT[wd]}
            </button>
          );
        })}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <input
          type="time"
          value={draft.start_time}
          onChange={(e) => setDraft({ ...draft, start_time: e.target.value })}
          aria-label="Start time"
          className={smallInput}
        />
        <input
          type="time"
          value={draft.end_time}
          onChange={(e) => setDraft({ ...draft, end_time: e.target.value })}
          aria-label="End time"
          className={smallInput}
        />
        <input
          value={draft.location}
          onChange={(e) => setDraft({ ...draft, location: e.target.value })}
          placeholder="Where"
          aria-label="Location"
          className={smallInput}
        />
        <select
          value={draft.type}
          onChange={(e) => setDraft({ ...draft, type: e.target.value as BlockType })}
          aria-label="Type"
          className={smallInput}
        >
          {TYPES.map((t) => (
            <option key={t} value={t}>
              {typeLabel(t)}
            </option>
          ))}
        </select>
      </div>
      <div className="flex gap-2">
        <DFButton type="submit" size="sm">
          Add{days.length > 1 ? ` to ${days.length} days` : ""}
        </DFButton>
        <DFButton variant="quiet" size="sm" onClick={() => setOpen(false)}>
          Cancel
        </DFButton>
      </div>
    </form>
  );
}

const smallInput =
  "h-10 rounded-lg border border-line bg-paper px-2.5 text-[14px] outline-none focus:border-ink";

/** Upload a timetable photo, screenshots or a PDF; the blocks it finds come back for review. */
export function TimetableUpload({ onBlocks }: { onBlocks: (blocks: BlockDraft[]) => void }) {
  const [reading, setReading] = useState<string | null>(null);

  async function read(files: File[]) {
    if (!files.length) return;
    try {
      setReading("Preparing your file…");
      const doc = await readDocument(files, "timetable");
      setReading("Reading your timetable…");
      const res = await readTimetable({ data: doc });
      if (!res.blocks.length) {
        toast.error(
          "Nothing readable was found. Try a sharper, straight-on photo, or type it in below.",
        );
        return;
      }
      onBlocks(
        res.blocks.map((b) => ({
          weekday: b.weekday,
          title: b.title,
          start_time: b.start_time,
          end_time: b.end_time,
          location: b.location ?? "",
          type: b.type,
        })),
      );
      toast.success(
        `Found ${res.blocks.length} fixed block${res.blocks.length === 1 ? "" : "s"}. Check them over before saving.`,
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Reading the timetable failed. Try again.");
    } finally {
      setReading(null);
    }
  }

  return (
    <label className="block cursor-pointer rounded-2xl border-2 border-dashed border-ink/30 p-5 text-center focus-within:border-ink">
      <input
        type="file"
        accept="image/*,application/pdf,.pdf,.heic,.heif"
        multiple
        disabled={!!reading}
        className="sr-only"
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = "";
          void read(files);
        }}
      />
      <span className="text-[15px] font-semibold">
        {reading ?? "Upload a photo, screenshot or PDF"}
      </span>
      <span className="mt-1 block text-[13px] text-inksoft">
        DayFlow reads it and fills the week in. Several screenshots at once is fine. You can fix
        anything it gets wrong.
      </span>
    </label>
  );
}
