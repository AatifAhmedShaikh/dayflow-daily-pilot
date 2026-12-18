// first, so a device-only session never reaches the network
import "@/lib/device-only";
import { MutationCache, QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { createIsomorphicFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { routeTree } from "./routeTree.gen";
import {
  HABIT_SAVE,
  MOOD_SAVE,
  OWN_REMOVE,
  OWN_SAVE,
  TASK_CREATE,
  TASK_UPDATE,
  touchesTask,
  createTask,
  isAuthError,
  isNetworkError,
  removeOwn,
  saveHabit,
  saveMood,
  saveOwn,
  updateTask,
} from "@/lib/api";
import { cacheOwner, noteChange } from "@/lib/offline";
import { keepUnsent, keepable } from "@/lib/unsent";

/**
 * The one-time value that lets this page's own inline scripts run under the content
 * policy: from the request on the server, and from the page itself in the browser.
 */
const cspNonce = createIsomorphicFn()
  .server(() => getRequest().headers.get("x-dayflow-nonce") ?? undefined)
  .client(
    () =>
      document.querySelector<HTMLMetaElement>('meta[property="csp-nonce"]')?.content || undefined,
  );

export const getRouter = () => {
  // what was just loaded is reused for half a minute, so moving between pages doesn't ask
  // the database for the same rows again; anything the person changes refreshes at once
  const queryClient = new QueryClient({
    // a change refused because the sign-in ran out is kept and sent after signing in again
    mutationCache: new MutationCache({
      // the saved copy on the device is written a moment after a change; this marks it
      onMutate: (_v, m) => {
        if (!m.meta?.["background"]) noteChange();
      },
      onSettled: (_d, _e, _v, _c, m) => {
        if (!m.meta?.["background"]) noteChange();
      },
      onError: (error, vars, _ctx, mutation) => {
        if (isAuthError(error) && keepable(mutation.options.mutationKey))
          keepUnsent([{ key: mutation.options.mutationKey, vars }], cacheOwner());
      },
    }),
    defaultOptions: {
      // what's on screen counts as current for half an hour: every save here refreshes what it
      // changed straight away, and coming back to the tab doesn't read everything again just
      // because a few minutes passed. Another device's changes show on the next look after
      // that, and today's tasks are still checked every ten minutes for reminders.
      queries: { staleTime: 30 * 60_000, refetchOnWindowFocus: false },
      // a save that didn't reach the server on patchy signal is tried again, a few times
      mutations: { retry: (count, error) => count < 3 && isNetworkError(error) },
    },
  });
  // changes made offline are kept on the device with these, so they're sent even after the
  // app was closed and opened again
  // after a task is saved, here or from the queue after reopening: the lists it can have
  // changed (all of them when it failed, so nothing shown is wrong, or for a repeating task)
  const afterTask = (
    error: unknown,
    v: { id?: string; date?: string | null; repeat?: number[] | undefined },
    repeats: boolean,
  ) => {
    void queryClient.invalidateQueries({
      queryKey: ["tasks"],
      ...(error || repeats ? {} : { predicate: touchesTask(v.id, [v.date]) }),
    });
    void queryClient.invalidateQueries({ queryKey: ["balance"] });
    void queryClient.invalidateQueries({ queryKey: ["running-task"] });
  };
  queryClient.setMutationDefaults(TASK_CREATE, {
    mutationFn: createTask,
    onSettled: (_d, e, v) => afterTask(e, v, !!v.repeat?.length),
  });
  queryClient.setMutationDefaults(TASK_UPDATE, {
    mutationFn: updateTask,
    onSettled: (_d, e, v) => afterTask(e, v, v.repeat !== undefined),
  });
  queryClient.setMutationDefaults(OWN_SAVE, {
    mutationFn: saveOwn,
    onSettled: (_d, _e, v) => queryClient.invalidateQueries({ queryKey: [v.table] }),
  });
  queryClient.setMutationDefaults(OWN_REMOVE, {
    mutationFn: removeOwn,
    onSettled: (_d, _e, v) => queryClient.invalidateQueries({ queryKey: [v.table] }),
  });
  // a mood or a water/exercise tap made with no signal is kept, and still sent after a restart
  queryClient.setMutationDefaults(MOOD_SAVE, {
    mutationFn: saveMood,
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["moods"] }),
  });
  queryClient.setMutationDefaults(HABIT_SAVE, {
    mutationFn: saveHabit,
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["habits"] }),
  });

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    ssr: (() => {
      const nonce = cspNonce();
      return nonce ? { nonce } : {};
    })(),
    defaultPreloadStaleTime: 0,
  });

  return router;
};
