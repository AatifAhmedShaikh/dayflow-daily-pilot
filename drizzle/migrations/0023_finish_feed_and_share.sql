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
REVOKE ALL ON FUNCTION public.finish_live_task(uuid, time) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.finish_live_task(uuid, time) TO authenticated;

-- A class or shift can have a term: the first and last dates it runs. Outside it, it rests,
-- so a semester's timetable stops on its own instead of carrying on into the break.
ALTER TABLE public.timetable_blocks ADD COLUMN IF NOT EXISTS starts_on date;
ALTER TABLE public.timetable_blocks ADD COLUMN IF NOT EXISTS ends_on date;
DO $$ BEGIN
IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'timetable_blocks_term_order') THEN
  ALTER TABLE public.timetable_blocks ADD CONSTRAINT timetable_blocks_term_order
    CHECK (starts_on IS NULL OR ends_on IS NULL OR ends_on >= starts_on);
END IF;
END $$;

-- Is this fixed block on this date? Inside its term, then by weekday or rotation. The app
-- has the same rule (blockOn in src/lib/scheduler.ts).
CREATE OR REPLACE FUNCTION public.block_on(b public.timetable_blocks, d date) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT (b.starts_on IS NULL OR d >= b.starts_on) AND (b.ends_on IS NULL OR d <= b.ends_on)
    AND CASE
      WHEN b.rotation IS NULL THEN b.weekday = extract(dow FROM d)::int
      ELSE (d - (b.rotation->>'from')::date) >= 0
        AND ((d - (b.rotation->>'from')::date) % (b.rotation->>'every')::int) < (b.rotation->>'on')::int
        AND (COALESCE((b.rotation->>'anyDay')::boolean, false) OR b.weekday = extract(dow FROM d)::int)
    END
$$;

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
        'end', b.end_time, 'location', b.location, 'rotation', b.rotation,
        'starts_on', b.starts_on, 'ends_on', b.ends_on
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

-- A shared timetable carries each class's term, so the people following it get it too.
CREATE OR REPLACE FUNCTION public.shared_timetable(share_token text) RETURNS json
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH s AS (
    SELECT user_id FROM public.shared_timetables
    WHERE share_token ~ '^[0-9a-f]{64}$' AND token = share_token
  )
  SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM s) THEN NULL ELSE json_build_object(
    'name', (
      SELECT split_part(COALESCE(NULLIF(trim(p.preferred_name), ''), NULLIF(trim(p.name), ''), 'Someone'), ' ', 1)
      FROM public.profiles p WHERE p.id = (SELECT user_id FROM s)
    ),
    'blocks', COALESCE((
      SELECT json_agg(json_build_object(
        'title', b.title, 'weekday', b.weekday,
        'start', to_char(b.start_time, 'HH24:MI'), 'end', to_char(b.end_time, 'HH24:MI'),
        'type', b.type, 'location', b.location, 'rotation', b.rotation,
        'starts_on', b.starts_on, 'ends_on', b.ends_on
      ) ORDER BY b.weekday, b.start_time)
      FROM public.timetable_blocks b, s WHERE b.user_id = s.user_id
    ), '[]'::json)
  ) END
$$;
REVOKE ALL ON FUNCTION public.shared_timetable(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.shared_timetable(text) TO anon, authenticated;

-- A shared day can show times only: each thing reads "Busy", so a link can say when
-- someone's free without saying what they're doing. Links made before keep their titles.
ALTER TABLE public.shared_days ADD COLUMN IF NOT EXISTS show_titles boolean NOT NULL DEFAULT true;

CREATE OR REPLACE FUNCTION public.shared_day(share_token text) RETURNS json
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH s AS (
    SELECT user_id, date, show_titles FROM public.shared_days
    WHERE share_token ~ '^[0-9a-f]{64}$' AND token = share_token
  )
  SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM s) THEN NULL ELSE json_build_object(
    'date', (SELECT date FROM s),
    'titles', (SELECT show_titles FROM s),
    'name', (
      SELECT split_part(COALESCE(NULLIF(trim(p.preferred_name), ''), NULLIF(trim(p.name), ''), 'Someone'), ' ', 1)
      FROM public.profiles p WHERE p.id = (SELECT user_id FROM s)
    ),
    'fixed', COALESCE((
      SELECT json_agg(json_build_object(
        'title', CASE WHEN s.show_titles THEN b.title ELSE 'Busy' END,
        'start', to_char(b.start_time, 'HH24:MI'), 'end', to_char(b.end_time, 'HH24:MI')
      ) ORDER BY b.start_time)
      FROM public.timetable_blocks b, s
      WHERE b.user_id = s.user_id AND public.block_on(b, s.date)
    ), '[]'::json),
    'tasks', COALESCE((
      SELECT json_agg(json_build_object(
        'title', CASE WHEN s.show_titles THEN t.title ELSE 'Busy' END,
        'start', to_char(t.start_time, 'HH24:MI'), 'end', to_char(t.end_time, 'HH24:MI'),
        'done', s.show_titles AND t.status = 'done'
      ) ORDER BY t.start_time NULLS LAST, t.created_at)
      FROM public.tasks t, s
      -- times only: a task with no time says nothing about when they're busy, so it's left out
      WHERE t.user_id = s.user_id AND t.date = s.date AND t.status <> 'skipped'
        AND (s.show_titles OR t.start_time IS NOT NULL)
    ), '[]'::json)
  ) END
$$;
REVOKE ALL ON FUNCTION public.shared_day(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.shared_day(text) TO anon, authenticated;
