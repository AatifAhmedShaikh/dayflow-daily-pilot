-- A private link that shows someone's DayFlow plan in Google Calendar, Outlook or Apple
-- Calendar. The token is the only key: deleting the row turns the link off for good.
CREATE TABLE IF NOT EXISTS public.calendar_feeds (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  token text NOT NULL UNIQUE DEFAULT (
    replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')
  ) CHECK (token ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.calendar_feeds ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'calendar_feeds' AND policyname = 'own calendar feed') THEN
  CREATE POLICY "own calendar feed" ON public.calendar_feeds FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
END IF;
END $$;

-- What the link serves: two weeks back to three months ahead of plans and deadlines.
-- Runs as its owner so the calendar app needs no sign-in; the token picks the person.
CREATE OR REPLACE FUNCTION public.calendar_feed(feed_token text) RETURNS json
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH who AS (
    SELECT user_id FROM public.calendar_feeds
    WHERE feed_token ~ '^[0-9a-f]{64}$' AND token = feed_token
  )
  SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM who) THEN NULL ELSE json_build_object(
    'tasks', COALESCE((
      SELECT json_agg(json_build_object(
        'id', t.id, 'title', t.title, 'date', t.date, 'start', t.start_time,
        'end', t.end_time, 'done', t.status = 'done', 'note', t.description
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
    ), '[]'::json)
  ) END;
$$;
REVOKE ALL ON FUNCTION public.calendar_feed(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.calendar_feed(text) TO anon, authenticated;
