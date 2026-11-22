import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { elapsedSeconds } from "./planner-rules";
import { friendlyError, useUi, type Task } from "./api";
import { zoneForNewTimes } from "./zone";
import { fromMinutes, isoDate, nowMinutes, toMinutes } from "./time";
import { dbError } from "@/lib/errors";
export function useRunningTask() {
  return useQuery({
    queryKey: ["running-task"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("tasks")
        .select("*")
        .not("started_at", "is", null)
        .is("completed_at", null)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });
}
/** Starting a planned task moves it to right now and keeps its length. */
function startPatch(task: Task, zone: string | null) {
  const now = nowMinutes();
  const length =
    task.start_time && task.end_time ? toMinutes(task.end_time) - toMinutes(task.start_time) : null;
  const stamp = new Date().toISOString();
  return {
    status: "in_progress" as const,
    started_at: stamp,
    resumed_at: stamp,
    elapsed_seconds: 0,
    date: isoDate(),
    start_time: fromMinutes(now),
    end_time: length && length > 0 ? fromMinutes(Math.min(1439, now + length)) : null,
    zone,
  };
}
/**
 * The end time to keep for a task finished now: a minute after it started at the least,
 * and the end of its day when it ran past midnight, so it never ends before it began.
 */
export function finishTime(
  task: Pick<Task, "date" | "start_time">,
  today = isoDate(),
  now = nowMinutes(),
) {
  if (task.date < today) return "23:59";
  const start = task.start_time ? toMinutes(task.start_time) : 0;
  return fromMinutes(Math.min(1439, Math.max(now, start + 1)));
}
export function useLiveActions() {
  const qc = useQueryClient();
  const { ui } = useUi();
  return useMutation({
    mutationFn: async ({
      task,
      action,
    }: {
      task: Task;
      action: "start" | "pause" | "resume" | "finish";
    }) => {
      if (action === "finish") {
        // the database clock is UTC, so the end is the local time it actually finished, sent
        // with the finish itself so the two can't come apart
        const finished_at = finishTime(task);
        const done = await supabase.rpc("finish_live_task", { task_uuid: task.id, finished_at });
        if (!done.error) return done.data;
        // a database not yet updated only knows the one-step finish: stamp the end after
        if (done.error.code !== "PGRST202") throw dbError(done.error);
        const old = await supabase.rpc("finish_live_task", { task_uuid: task.id });
        if (old.error) throw dbError(old.error);
        const end = await supabase
          .from("tasks")
          .update({ end_time: finished_at })
          .eq("id", task.id)
          .select()
          .single();
        if (end.error) throw dbError(end.error);
        return end.data;
      }
      const result = await supabase
        .from("tasks")
        .update(
          action === "start"
            ? startPatch(task, zoneForNewTimes(ui))
            : action === "pause"
              ? { status: "paused", resumed_at: null, elapsed_seconds: elapsedSeconds(task) }
              : { status: "in_progress", resumed_at: new Date().toISOString() },
        )
        .eq("id", task.id)
        .select()
        .single();
      if (result.error) throw dbError(result.error);
      return result.data;
    },
    onSuccess: () => {
      ["tasks", "running-task", "focus", "goals", "balance"].forEach((key) =>
        qc.invalidateQueries({ queryKey: [key] }),
      );
    },
  });
}
