import { useState } from "react";
import { DFButton } from "@/components/dayflow/Button";
import { WEEKDAY_FULL } from "@/lib/time";
import type { BlockType } from "@/lib/api";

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

/** Editable list of fixed weekly commitments. Fully controlled. */
export function TimetableEditor({
  blocks,
  onChange,
  onRemove,
}: {
  blocks: BlockDraft[];
  onChange: (index: number, patch: Partial<BlockDraft>) => void;
  onRemove: (index: number) => void;
}) {
  const [openDay, setOpenDay] = useState<number | null>(null);
  const byDay = WEEKDAY_FULL.map((_, wd) =>
    blocks
      .map((b, i) => ({ b, i }))
      .filter((x) => x.b.weekday === wd)
      .sort((a, z) => a.b.start_time.localeCompare(z.b.start_time)),
  );

  return (
    <div className="divide-y divide-line">
      {WEEKDAY_FULL.map((day, wd) => {
        const items = byDay[wd]!;
        const expanded = openDay === wd || items.length > 0;
        return (
          <section key={day} className="py-3">
            <button
              onClick={() => setOpenDay(openDay === wd ? null : wd)}
              className="flex w-full items-center justify-between text-left"
              aria-expanded={expanded}
            >
              <span className="text-[15px] font-semibold">{day}</span>
              <span className="text-[13px] text-inksoft">
                {items.length ? `${items.length} fixed` : "nothing fixed"}
              </span>
            </button>

            {expanded && (
              <div className="mt-3 space-y-3">
                {items.map(({ b, i }) => (
                  <div key={b.id ?? `new-${i}`} className="rounded-xl border border-line bg-cream p-3">
                    <input
                      value={b.title}
                      onChange={(e) => onChange(i, { title: e.target.value })}
                      placeholder="Subject or meeting"
                      className="h-10 w-full rounded-lg border border-line bg-paper px-2.5 text-[15px] font-medium outline-none focus:border-ink"
                    />
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      <input
                        type="time"
                        value={b.start_time}
                        onChange={(e) => onChange(i, { start_time: e.target.value })}
                        aria-label="Start time"
                        className={smallInput}
                      />
                      <input
                        type="time"
                        value={b.end_time}
                        onChange={(e) => onChange(i, { end_time: e.target.value })}
                        aria-label="End time"
                        className={smallInput}
                      />
                      <input
                        value={b.location}
                        onChange={(e) => onChange(i, { location: e.target.value })}
                        placeholder="Where"
                        aria-label="Location"
                        className={smallInput}
                      />
                      <select
                        value={b.type}
                        onChange={(e) => onChange(i, { type: e.target.value as BlockType })}
                        aria-label="Type"
                        className={smallInput}
                      >
                        {TYPES.map((t) => (
                          <option key={t} value={t}>
                            {t.replace("_", " ")}
                          </option>
                        ))}
                      </select>
                    </div>
                    <button
                      onClick={() => onRemove(i)}
                      className="mt-2 text-[13px] text-rose underline"
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

export function AddBlockRow({ onAdd }: { onAdd: (weekday: number) => void }) {
  const [weekday, setWeekday] = useState(1);
  return (
    <div className="mt-4 flex items-center gap-2">
      <select
        value={weekday}
        onChange={(e) => setWeekday(Number(e.target.value))}
        aria-label="Day to add to"
        className={smallInput}
      >
        {WEEKDAY_FULL.map((d, i) => (
          <option key={d} value={i}>
            {d}
          </option>
        ))}
      </select>
      <DFButton variant="outline" size="sm" onClick={() => onAdd(weekday)}>
        Add a fixed block
      </DFButton>
    </div>
  );
}

const smallInput =
  "h-10 rounded-lg border border-line bg-paper px-2.5 text-[14px] outline-none focus:border-ink";
