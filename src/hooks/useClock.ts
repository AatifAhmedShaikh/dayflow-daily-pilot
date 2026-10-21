import { useEffect, useState } from "react";
import { isoDate, nowMinutes } from "@/lib/time";

/**
 * Today's date and the minute of the day, kept current: every half minute, and the
 * moment DayFlow comes back to the front, since phones pause timers while an app
 * sits in the background overnight.
 */
export function useClock() {
  const [clock, setClock] = useState(() => ({ today: isoDate(), now: nowMinutes() }));
  useEffect(() => {
    const tick = () =>
      setClock((c) => {
        const today = isoDate();
        const now = nowMinutes();
        return c.today === today && c.now === now ? c : { today, now };
      });
    const id = setInterval(tick, 30_000);
    const events = ["focus", "pageshow"] as const;
    for (const e of events) window.addEventListener(e, tick);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(id);
      for (const e of events) window.removeEventListener(e, tick);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);
  return clock;
}

/**
 * A day, week or month you can browse away from. While you're on the current one it
 * moves on by itself (to tomorrow at midnight, say); once you've picked another, it stays.
 */
export function useFollowing(current: string, initial?: string): [string, (v: string) => void] {
  const [picked, setPicked] = useState<string | null>(
    initial && initial !== current ? initial : null,
  );
  return [picked ?? current, (v) => setPicked(v === current ? null : v)];
}
