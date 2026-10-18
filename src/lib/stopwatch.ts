import { useSyncExternalStore } from "react";

/** A stopwatch kept in the browser, so it keeps counting across pages and reloads. */
export type Stopwatch = {
  /** epoch ms it was last started or resumed; null while paused */
  startedAt: number | null;
  /** ms counted before the current run */
  elapsed: number;
  /** total elapsed ms at each lap */
  laps: number[];
};

const KEY = "dayflow:stopwatch";
const EVENT = "dayflow:stopwatch";
export const STOPPED: Stopwatch = { startedAt: null, elapsed: 0, laps: [] };

let cache: { text: string | null; value: Stopwatch } = { text: null, value: STOPPED };
function read(): Stopwatch {
  let text: string | null = null;
  try {
    text = localStorage.getItem(KEY);
  } catch {
    /* private mode */
  }
  if (text !== cache.text) {
    try {
      cache = { text, value: text ? (JSON.parse(text) as Stopwatch) : STOPPED };
    } catch {
      cache = { text, value: STOPPED };
    }
  }
  return cache.value;
}

export function writeStopwatch(s: Stopwatch) {
  try {
    if (s.startedAt === null && !s.elapsed) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* private mode: it still works on this page */
  }
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

export const useStopwatch = () => useSyncExternalStore(subscribe, read, () => STOPPED);

export const totalMs = (s: Stopwatch, now = Date.now()) =>
  s.elapsed + (s.startedAt === null ? 0 : now - s.startedAt);

/** 01:02.34, or 1:02:03.45 past the hour */
export function fmtStopwatch(ms: number): string {
  const cs = Math.floor(ms / 10) % 100;
  const s = Math.floor(ms / 1000) % 60;
  const m = Math.floor(ms / 60_000) % 60;
  const h = Math.floor(ms / 3_600_000);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${h ? `${h}:${two(m)}` : two(m)}:${two(s)}.${two(cs)}`;
}
