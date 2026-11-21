-- Finishing a live task takes the local time it finished, so the end and the "done" are
-- saved together. Before, the app finished it and then fixed the end time in a second
-- save, and a lost connection between the two left it ending at the database's UTC time.
-- Called without a time it behaves as before.
DROP FUNCTION IF EXISTS public.finish_live_task(uuid);
CREATE OR REPLACE FUNCTION public.finish_live_task(task_uuid uuid, finished_at time DEFAULT NULL)
RETURNS public.tasks LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE t public.tasks; seconds integer;
BEGIN
  SELECT * INTO t FROM public.tasks WHERE id = task_uuid AND user_id = auth.uid() FOR UPDATE;
  IF t.id IS NULL THEN RAISE EXCEPTION 'Task unavailable'; END IF;
  IF t.started_at IS NULL OR t.completed_at IS NOT NULL THEN RETURN t; END IF;
  seconds := t.elapsed_seconds + CASE WHEN t.resumed_at IS NULL THEN 0
    ELSE greatest(0, extract(epoch FROM now() - t.resumed_at)::integer) END;
  UPDATE public.tasks
    SET status = 'done', end_time = coalesce(finished_at, localtime), completed_at = now(),
        resumed_at = NULL, elapsed_seconds = seconds
    WHERE id = t.id RETURNING * INTO t;
  INSERT INTO public.focus_sessions(user_id, task_id, label, started_at, ended_at, duration_seconds, category_key)
    VALUES (auth.uid(), t.id, t.title, t.started_at, now(), seconds, t.category_key)
    ON CONFLICT DO NOTHING;
  RETURN t;
END $$;
GRANT EXECUTE ON FUNCTION public.finish_live_task(uuid, time) TO authenticated;
