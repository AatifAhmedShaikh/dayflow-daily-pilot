import type { QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

const WINDOW = 6000;

/** A message with an Undo button that runs `undo` if tapped. */
export function toastUndo(message: string, undo: () => unknown) {
  toast(message, { duration: WINDOW, action: { label: "Undo", onClick: () => void undo() } });
}

/**
 * Takes a row off every cached list straight away, and deletes it for real once the undo
 * window passes, or as soon as the page is hidden or closed, whichever comes first.
 */
// deletes still inside their undo window; sent at once if the page is hidden or closed,
// so closing the tab right after deleting never quietly cancels the delete
const pending = new Set<() => void>();
let watching = false;
function watchLeaving() {
  if (watching || typeof window === "undefined") return;
  watching = true;
  const flush = () => [...pending].forEach((run) => run());
  window.addEventListener("pagehide", flush);
  window.addEventListener("beforeunload", flush);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flush();
  });
}

export function removeWithUndo({
  qc,
  queryKey,
  id,
  message,
  commit,
}: {
  qc: QueryClient;
  queryKey: string;
  /** one row, or several removed together */
  id: string | string[];
  message: string;
  commit: () => Promise<unknown>;
}) {
  const ids = new Set(Array.isArray(id) ? id : [id]);
  qc.setQueriesData({ queryKey: [queryKey] }, (old: unknown) =>
    Array.isArray(old) ? old.filter((row: { id?: string }) => !ids.has(row?.id ?? "")) : old,
  );
  let undone = false;
  const run = () => {
    clearTimeout(timer);
    pending.delete(run);
    if (!undone)
      commit().catch((e: Error) => {
        toast.error(e.message);
        void qc.invalidateQueries({ queryKey: [queryKey] });
      });
  };
  const timer = setTimeout(run, WINDOW);
  pending.add(run);
  watchLeaving();
  toast(message, {
    duration: WINDOW,
    action: {
      label: "Undo",
      onClick: () => {
        undone = true;
        clearTimeout(timer);
        pending.delete(run);
        void qc.invalidateQueries({ queryKey: [queryKey] });
      },
    },
  });
}
