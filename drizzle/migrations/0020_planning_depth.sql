-- How long a task takes when it has no set time, the task it waits on, and its tags.
ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS estimate_minutes smallint CHECK (estimate_minutes BETWEEN 5 AND 1440),
  ADD COLUMN IF NOT EXISTS depends_on uuid REFERENCES public.tasks(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS tags text[] NOT NULL DEFAULT '{}';
DO $$ BEGIN
IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tasks_tags_shape') THEN
  -- up to ten short lowercase tags
  ALTER TABLE public.tasks ADD CONSTRAINT tasks_tags_shape CHECK (
    cardinality(tags) <= 10 AND array_to_string(tags, ',') ~ '^([a-z0-9_-]{1,30}(,|$))*$'
  );
END IF;
END $$;

-- A task can only wait on another task of the same person, never on itself. Runs as the
-- caller, so row security already hides everyone else's tasks.
CREATE OR REPLACE FUNCTION public.task_depends_same_owner() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.depends_on IS NOT NULL AND (
    NEW.depends_on = NEW.id
    OR NOT EXISTS (SELECT 1 FROM public.tasks WHERE id = NEW.depends_on AND user_id = NEW.user_id)
  ) THEN
    RAISE EXCEPTION 'A task can only wait on another of your own tasks';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS tasks_depends_same_owner ON public.tasks;
CREATE TRIGGER tasks_depends_same_owner BEFORE INSERT OR UPDATE OF depends_on ON public.tasks
  FOR EACH ROW EXECUTE FUNCTION public.task_depends_same_owner();

-- Repeats every other week (or every n weeks), or on the nth weekday of the month
-- (-1 = the last one). The same rule is in src/lib/repeat.ts (seriesDates).
ALTER TABLE public.task_series
  ADD COLUMN IF NOT EXISTS every_weeks smallint NOT NULL DEFAULT 1 CHECK (every_weeks BETWEEN 1 AND 8),
  ADD COLUMN IF NOT EXISTS nth_of_month smallint CHECK (nth_of_month IN (-1, 1, 2, 3, 4, 5));

-- Credit hours, for a weighted grade point average.
ALTER TABLE public.courses
  ADD COLUMN IF NOT EXISTS credits numeric(4,1) CHECK (credits >= 0 AND credits <= 60);

-- A fixed week someone chose to share with classmates. The token in the link is the only key.
CREATE TABLE IF NOT EXISTS public.shared_timetables (
  token text PRIMARY KEY DEFAULT (
    replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')
  ) CHECK (token ~ '^[0-9a-f]{64}$'),
  user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.shared_timetables ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'shared_timetables' AND policyname = 'own shared timetable') THEN
  CREATE POLICY "own shared timetable" ON public.shared_timetables FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
END IF;
END $$;

-- What a shared timetable shows: first name, and each fixed block's title, day, times,
-- type, room and repeat pattern. Never tasks or anything else.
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
        'type', b.type, 'location', b.location, 'rotation', b.rotation
      ) ORDER BY b.weekday, b.start_time)
      FROM public.timetable_blocks b, s WHERE b.user_id = s.user_id
    ), '[]'::json)
  ) END
$$;
REVOKE ALL ON FUNCTION public.shared_timetable(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.shared_timetable(text) TO anon, authenticated;
