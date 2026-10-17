import { useSyncExternalStore } from "react";

/** A running focus countdown, kept in the browser so it survives page changes and reloads. */
export type FocusState = {
  label: string;
  taskId: string | null;
  categoryKey: string | null;
  minutes: number;
  startedAt: string;
  /** epoch ms when it will end; null while paused */
  endsAt: number | null;
  /** seconds left, used while paused */
  remaining: number;
};

const KEY = "dayflow:focus";
const EVENT = "dayflow:focus";

function raw(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

let cache: { text: string | null; value: FocusState | null } = { text: null, value: null };
export function readFocus(): FocusState | null {
  const text = raw();
  if (text !== cache.text) {
    let value: FocusState | null = null;
    try {
      value = text ? (JSON.parse(text) as FocusState) : null;
    } catch {
      value = null;
    }
    cache = { text, value };
  }
  return cache.value;
}

export function writeFocus(state: FocusState | null) {
  try {
    if (state) localStorage.setItem(KEY, JSON.stringify(state));
    else localStorage.removeItem(KEY);
  } catch {
    /* private mode: the timer still works for this page */
  }
  window.dispatchEvent(new Event(EVENT));
}

export function secondsLeft(state: FocusState, now = Date.now()): number {
  return state.endsAt === null
    ? state.remaining
    : Math.max(0, Math.round((state.endsAt - now) / 1000));
}

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

export function useFocusState(): FocusState | null {
  return useSyncExternalStore(subscribe, readFocus, () => null);
}
