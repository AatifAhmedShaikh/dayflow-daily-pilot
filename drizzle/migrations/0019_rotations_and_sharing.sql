-- Fixed times that don't repeat every week: every other week, or a shift pattern such as
-- two days on and two off. {"every": days in the cycle, "on": days on at its start,
-- "from": the first day, "anyDay": true when the weekday doesn't matter (shifts)}.
-- The same rule is in src/lib/scheduler.ts (blockOn).
ALTER TABLE public.timetable_blocks ADD COLUMN IF NOT EXISTS rotation jsonb;
DO $$ BEGIN
IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'timetable_blocks_rotation_shape') THEN
  ALTER TABLE public.timetable_blocks ADD CONSTRAINT timetable_blocks_rotation_shape CHECK (
    rotation IS NULL OR CASE
      WHEN jsonb_typeof(rotation) = 'object'
        AND (rotation->>'every') ~ '^[0-9]{1,2}$'
        AND (rotation->>'on') ~ '^[0-9]{1,2}$'
        AND (rotation->>'from') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      THEN (rotation->>'every')::int BETWEEN 2 AND 56
        AND (rotation->>'on')::int BETWEEN 1 AND (rotation->>'every')::int - 1
      ELSE false
    END
  );
END IF;
END $$;

-- Is this fixed block on this date?
CREATE OR REPLACE FUNCTION public.block_on(b public.timetable_blocks, d date) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE
    WHEN b.rotation IS NULL THEN b.weekday = extract(dow FROM d)::int
    ELSE (d - (b.rotation->>'from')::date) >= 0
      AND ((d - (b.rotation->>'from')::date) % (b.rotation->>'every')::int) < (b.rotation->>'on')::int
      AND (COALESCE((b.rotation->>'anyDay')::boolean, false) OR b.weekday = extract(dow FROM d)::int)
  END
$$;

-- A day someone chose to share as a read-only link. The token in the link is the only key.
CREATE TABLE IF NOT EXISTS public.shared_days (
  token text PRIMARY KEY DEFAULT (
    replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')
  ) CHECK (token ~ '^[0-9a-f]{64}$'),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  date date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, date)
);
ALTER TABLE public.shared_days ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'shared_days' AND policyname = 'own shared days') THEN
  CREATE POLICY "own shared days" ON public.shared_days FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
END IF;
END $$;

-- What a shared link shows: first name, and the day's times and titles. Never notes,
-- places or anything else. Runs as its owner so the viewer needs no account.
CREATE OR REPLACE FUNCTION public.shared_day(share_token text) RETURNS json
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH s AS (
    SELECT user_id, date FROM public.shared_days
    WHERE share_token ~ '^[0-9a-f]{64}$' AND token = share_token
  )
  SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM s) THEN NULL ELSE json_build_object(
    'date', (SELECT date FROM s),
    'name', (
      SELECT split_part(COALESCE(NULLIF(trim(p.preferred_name), ''), NULLIF(trim(p.name), ''), 'Someone'), ' ', 1)
      FROM public.profiles p WHERE p.id = (SELECT user_id FROM s)
    ),
    'fixed', COALESCE((
      SELECT json_agg(json_build_object(
        'title', b.title, 'start', to_char(b.start_time, 'HH24:MI'), 'end', to_char(b.end_time, 'HH24:MI')
      ) ORDER BY b.start_time)
      FROM public.timetable_blocks b, s
      WHERE b.user_id = s.user_id AND public.block_on(b, s.date)
    ), '[]'::json),
    'tasks', COALESCE((
      SELECT json_agg(json_build_object(
        'title', t.title, 'start', to_char(t.start_time, 'HH24:MI'), 'end', to_char(t.end_time, 'HH24:MI'),
        'done', t.status = 'done'
      ) ORDER BY t.start_time NULLS LAST, t.created_at)
      FROM public.tasks t, s
      WHERE t.user_id = s.user_id AND t.date = s.date AND t.status <> 'skipped'
    ), '[]'::json)
  ) END
$$;
REVOKE ALL ON FUNCTION public.shared_day(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.shared_day(text) TO anon, authenticated;
