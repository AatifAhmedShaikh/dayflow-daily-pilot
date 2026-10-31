import type { QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

const WINDOW = 6000;

/** A message with an Undo button that runs `undo` if tapped. */
export function toastUndo(message: string, undo: () => unknown) {
  toast(message, { duration: WINDOW, action: { label: "Undo", onClick: () => void undo() } });
}

/**
 * Takes a row off every cached list straight away, and only deletes it for real if
 * Undo isn't tapped. Nothing is lost if the page closes in between.
 */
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
  const timer = setTimeout(() => {
    if (!undone)
      commit().catch((e: Error) => {
        toast.error(e.message);
        void qc.invalidateQueries({ queryKey: [queryKey] });
      });
  }, WINDOW);
  toast(message, {
    duration: WINDOW,
    action: {
      label: "Undo",
      onClick: () => {
        undone = true;
        clearTimeout(timer);
        void qc.invalidateQueries({ queryKey: [queryKey] });
      },
    },
  });
}
