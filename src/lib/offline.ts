import { createSyncStoragePersister } from "@tanstack/query-sync-storage-persister";
import { removeOldestQuery } from "@tanstack/react-query-persist-client";
import type { User } from "@supabase/supabase-js";

/**
 * Offline: what was last loaded is kept on this device, so DayFlow opens without signal.
 * It's cleared on sign-out, and when a different person signs in on the same device.
 */
const CACHE_KEY = "dayflow-cache";
const OWNER_KEY = "dayflow-cache-owner";
// when the saved copy was last written, and when this device last changed anything
const SAVED_AT_KEY = "dayflow-cache-at";
const CHANGED_AT_KEY = "dayflow-last-change";

// links that expire, someone else's shared day, and things worked out fresh each time
const SKIP = new Set([
  "journal-photos",
  "shared",
  "shared-day",
  "shared-timetable",
  "session-user",
  "ask-allowance",
]);

const storage = () => {
  try {
    return typeof window === "undefined" ? undefined : window.localStorage;
  } catch {
    return undefined; // private mode with storage blocked
  }
};

export function makePersister() {
  const store = storage();
  if (!store) return undefined;
  // if the device runs short of room, the oldest saved data goes first
  return createSyncStoragePersister({
    storage: {
      getItem: (k) => store.getItem(k),
      removeItem: (k) => store.removeItem(k),
      setItem: (k, v) => {
        store.setItem(k, v);
        store.setItem(SAVED_AT_KEY, String(Date.now()));
      },
    },
    key: CACHE_KEY,
    throttleTime: 2000,
    retry: removeOldestQuery,
  });
}

export const persistOptions = {
  maxAge: 7 * 24 * 60 * 60 * 1000,
  buster: "1",
  dehydrateOptions: {
    shouldDehydrateQuery: (q: { queryKey: readonly unknown[]; state: { status: string } }) =>
      q.state.status === "success" && !SKIP.has(String(q.queryKey[0])),
  },
};

/** True when the saved data on this device belongs to someone else. Remembers who it's for. */
export function cacheBelongsToSomeoneElse(userId: string): boolean {
  const store = storage();
  if (!store) return false;
  const owner = store.getItem(OWNER_KEY);
  store.setItem(OWNER_KEY, userId);
  return owner !== null && owner !== userId;
}

/** Who the data saved on this device belongs to, if anyone. */
export const cacheOwner = () => storage()?.getItem(OWNER_KEY) ?? null;

export function forgetCache() {
  const store = storage();
  store?.removeItem(CACHE_KEY);
  store?.removeItem(OWNER_KEY);
  store?.removeItem(SAVED_AT_KEY);
  store?.removeItem(CHANGED_AT_KEY);
}

/** This device changed something just now (the saved copy is written a moment later). */
export function noteChange() {
  try {
    storage()?.setItem(CHANGED_AT_KEY, String(Date.now()));
  } catch {
    /* storage full or blocked: the copy is then simply refreshed */
  }
}

/** The saved copy missed a change made here, e.g. the app closed right after a save. */
export function savedCopyBehind(): boolean {
  const store = storage();
  if (!store) return true;
  return Number(store.getItem(CHANGED_AT_KEY) ?? 0) >= Number(store.getItem(SAVED_AT_KEY) ?? 0);
}

/** The person signed in on this device, read without the network, for opening offline. */
export function savedUser(): User | null {
  const store = storage();
  if (!store) return null;
  for (const key of Object.keys(store)) {
    if (!/^sb-.*-auth-token$/.test(key)) continue;
    try {
      const saved = JSON.parse(store.getItem(key) ?? "null") as { user?: User } | null;
      if (saved?.user?.id) return saved.user;
    } catch {
      /* not what we expected: ignore it */
    }
  }
  return null;
}

/** A failed request that's down to no connection, rather than a real "no". */
export const isOffline = (error: unknown) =>
  (typeof navigator !== "undefined" && !navigator.onLine) ||
  /fetch|network|failed to fetch|load failed/i.test(String((error as Error | null)?.message ?? ""));
