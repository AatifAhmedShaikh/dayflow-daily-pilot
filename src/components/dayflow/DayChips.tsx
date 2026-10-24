import type { DayEvent } from "@/lib/calendar";
import type { Holiday } from "@/lib/holidays";

/** Holidays, festivals and all-day calendar events for one day. */
export function DayChips({ holidays, allDay }: { holidays: Holiday[]; allDay: DayEvent[] }) {
  if (!holidays.length && !allDay.length) return null;
  return (
    <p className="flex flex-wrap items-center gap-1">
      {holidays.map((h) => (
        <span
          key={h.id}
          title={h.note ?? (h.kind === "public" ? "Public holiday" : "Festival or observance")}
          className={`rounded-full px-2 py-0.5 text-[12px] font-semibold ${
            h.kind === "public" ? "bg-amber/30" : "bg-sky/20"
          }`}
        >
          {h.title}
          {h.kind === "public" && (
            <span className="font-normal"> · {h.note ? h.note.toLowerCase() : "holiday"}</span>
          )}
        </span>
      ))}
      {allDay.map((e) => (
        <span key={e.id} className="rounded-full bg-line px-2 py-0.5 text-[12px] font-semibold">
          {e.title}
        </span>
      ))}
    </p>
  );
}
