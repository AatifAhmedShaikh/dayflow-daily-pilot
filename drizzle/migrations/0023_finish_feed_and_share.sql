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

-- The calendar link also carries the fixed week (classes, shifts), birthdays and other
-- yearly dates, the time zone the week is set in, and each task's own zone when it was
-- planned away from home, so calendar apps show every time at the right moment.
CREATE OR REPLACE FUNCTION public.calendar_feed(feed_token text) RETURNS json
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH who AS (
    SELECT user_id FROM public.calendar_feeds
    WHERE feed_token ~ '^[0-9a-f]{64}$' AND token = feed_token
  )
  SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM who) THEN NULL ELSE json_build_object(
    'zone', (
      SELECT p.ui_preferences ->> 'homeZone' FROM public.user_preferences p
      WHERE p.user_id = (SELECT user_id FROM who)
    ),
    'tasks', COALESCE((
      SELECT json_agg(json_build_object(
        'id', t.id, 'title', t.title, 'date', t.date, 'start', t.start_time,
        'end', t.end_time, 'done', t.status = 'done', 'note', t.description, 'zone', t.zone
      ) ORDER BY t.date, t.start_time)
      FROM public.tasks t
      WHERE t.user_id = (SELECT user_id FROM who) AND t.status <> 'skipped'
        AND t.date BETWEEN current_date - 14 AND current_date + 90
    ), '[]'::json),
    'deadlines', COALESCE((
      SELECT json_agg(json_build_object(
        'id', d.id, 'title', d.title, 'date', d.date, 'time', d.due_time, 'type', d.type
      ) ORDER BY d.date)
      FROM public.exams_deadlines d
      WHERE d.user_id = (SELECT user_id FROM who)
        AND d.date BETWEEN current_date - 14 AND current_date + 365
    ), '[]'::json),
    'blocks', COALESCE((
      SELECT json_agg(json_build_object(
        'id', b.id, 'title', b.title, 'weekday', b.weekday, 'start', b.start_time,
        'end', b.end_time, 'location', b.location, 'rotation', b.rotation
      ))
      FROM public.timetable_blocks b
      WHERE b.user_id = (SELECT user_id FROM who)
    ), '[]'::json),
    'special', COALESCE((
      SELECT json_agg(json_build_object(
        'id', s.id, 'title', s.title, 'month', s.month, 'day', s.day
      ))
      FROM public.special_dates s
      WHERE s.user_id = (SELECT user_id FROM who)
    ), '[]'::json)
  ) END;
$$;
REVOKE ALL ON FUNCTION public.calendar_feed(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.calendar_feed(text) TO anon, authenticated;
