import type { Task } from "@/lib/api";
import { addDays, deviceZone, fromMinutes, toMinutes, zoneOffset } from "@/lib/time";

/**
 * Tasks on a trip. A task's time belongs to the time zone it was set in: home, unless it
 * was planned while away (then `zone` says where). Away from home, every task is shown in
 * the zone being viewed, the same as the fixed week.
 */
export type ZoneView = { homeZone: string | null; zoneView: "local" | "home" };

/** The zone times are being read and typed in right now. */
export function viewingZone(ui: ZoneView, here = deviceZone()): string | null {
  if (!ui.homeZone) return null;
  return ui.zoneView === "home" ? ui.homeZone : here;
}

/** What to save with a task whose time was just set: nothing at home, the zone when away. */
export function zoneForNewTimes(ui: ZoneView, here = deviceZone()): string | null {
  const zone = viewingZone(ui, here);
  return zone && zone !== ui.homeZone ? zone : null;
}

/** A task with its date and times moved into the zone being viewed. */
export function localTask<T extends Pick<Task, "date" | "start_time" | "end_time" | "zone">>(
  t: T,
  ui: ZoneView,
  here = deviceZone(),
): T {
  const to = viewingZone(ui, here);
  const from = t.zone ?? ui.homeZone;
  if (!t.start_time || !to || !from || to === from) return t;
  const shift = zoneOffset(to, t.date) - zoneOffset(from, t.date);
  if (!shift) return t;
  const length = t.end_time ? toMinutes(t.end_time) - toMinutes(t.start_time) : null;
  let start = toMinutes(t.start_time) + shift;
  let date = t.date;
  if (start < 0) [date, start] = [addDays(date, -1), start + 1440];
  else if (start >= 1440) [date, start] = [addDays(date, 1), start - 1440];
  return {
    ...t,
    date,
    start_time: fromMinutes(start),
    end_time: length === null ? t.end_time : fromMinutes(Math.min(1439, start + length)),
  };
}
