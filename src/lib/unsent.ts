import type { QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import {
  HABIT_SAVE,
  MOOD_SAVE,
  OWN_REMOVE,
  OWN_SAVE,
  TASK_CREATE,
  TASK_UPDATE,
  createTask,
  removeOwn,
  saveHabit,
  saveMood,
  saveOwn,
  updateTask,
} from "@/lib/api";

/**
 * Changes that couldn't be sent because the sign-in ran out: kept on this device with whose
 * they are, and sent when that same person signs in again. Someone else signing in on the
 * device never gets them; signing out on purpose throws them away.
 */
const KEY = "dayflow-unsent";
const SENDERS = {
  [JSON.stringify(TASK_CREATE)]: createTask,
  [JSON.stringify(TASK_UPDATE)]: updateTask,
  [JSON.stringify(OWN_SAVE)]: saveOwn,
  [JSON.stringify(OWN_REMOVE)]: removeOwn,
  [JSON.stringify(MOOD_SAVE)]: saveMood,
  [JSON.stringify(HABIT_SAVE)]: saveHabit,
} as Record<string, (v: never) => Promise<unknown>>;

type Unsent = { user: string; key: string; vars: unknown };

const read = (): Unsent[] => {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
};
const write = (list: Unsent[]) => {
  try {
    if (list.length) localStorage.setItem(KEY, JSON.stringify(list.slice(-500)));
    else localStorage.removeItem(KEY);
  } catch {
    /* private mode: nothing can be kept */
  }
};

/** Whether a change of this kind can be kept and sent later. */
export const keepable = (mutationKey: unknown) => JSON.stringify(mutationKey) in SENDERS;

export function keepUnsent(items: { key: unknown; vars: unknown }[], user: string | null) {
  if (!user || !items.length) return;
  write([...read(), ...items.map((i) => ({ user, key: JSON.stringify(i.key), vars: i.vars }))]);
  toast(
    `${items.length === 1 ? "Your change is" : `${items.length} changes are`} kept on this device and will be sent when you sign in again.`,
  );
}

// set while someone signs out on purpose, so what they leave isn't kept
let leaving = false;

/** Every change still waiting in the app, set aside before the app forgets them. */
export function keepWaiting(qc: QueryClient, user: string | null) {
  if (leaving) {
    leaving = false;
    return;
  }
  const waiting = qc
    .getMutationCache()
    .getAll()
    .filter((m) => m.state.status === "pending" && keepable(m.options.mutationKey))
    .map((m) => ({ key: m.options.mutationKey, vars: m.state.variables }));
  keepUnsent(waiting, user);
}

/** Sends this person's kept changes, in order; anyone else's are dropped. Returns how many went. */
export async function sendUnsent(user: string): Promise<number> {
  leaving = false;
  const list = read();
  if (!list.length) return 0;
  const mine = list.filter((u) => u.user === user);
  let sent = 0;
  const left: Unsent[] = [];
  for (const u of mine) {
    try {
      await SENDERS[u.key]!(u.vars as never);
      sent++;
    } catch {
      left.push(u);
    }
  }
  write(left);
  return sent;
}

export const dropUnsent = () => {
  leaving = true;
  write([]);
};
