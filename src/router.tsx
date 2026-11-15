// first, so a device-only session never reaches the network
import "@/lib/device-only";
import { MutationCache, QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { createIsomorphicFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { routeTree } from "./routeTree.gen";
import {
  OWN_REMOVE,
  OWN_SAVE,
  TASK_CREATE,
  TASK_UPDATE,
  createTask,
  isAuthError,
  isNetworkError,
  removeOwn,
  saveOwn,
  updateTask,
} from "@/lib/api";
import { cacheOwner } from "@/lib/offline";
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
      onError: (error, vars, _ctx, mutation) => {
        if (isAuthError(error) && keepable(mutation.options.mutationKey))
          keepUnsent([{ key: mutation.options.mutationKey, vars }], cacheOwner());
      },
    }),
    defaultOptions: {
      queries: { staleTime: 30_000 },
      // a save that didn't reach the server on patchy signal is tried again, a few times
      mutations: { retry: (count, error) => count < 3 && isNetworkError(error) },
    },
  });
  // changes made offline are kept on the device with these, so they're sent even after the
  // app was closed and opened again
  const refresh = (key: string) => () => queryClient.invalidateQueries({ queryKey: [key] });
  queryClient.setMutationDefaults(TASK_CREATE, {
    mutationFn: createTask,
    onSettled: refresh("tasks"),
  });
  queryClient.setMutationDefaults(TASK_UPDATE, {
    mutationFn: updateTask,
    onSettled: refresh("tasks"),
  });
  queryClient.setMutationDefaults(OWN_SAVE, {
    mutationFn: saveOwn,
    onSettled: (_d, _e, v) => queryClient.invalidateQueries({ queryKey: [v.table] }),
  });
  queryClient.setMutationDefaults(OWN_REMOVE, {
    mutationFn: removeOwn,
    onSettled: (_d, _e, v) => queryClient.invalidateQueries({ queryKey: [v.table] }),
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
