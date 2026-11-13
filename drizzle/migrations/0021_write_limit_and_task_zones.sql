-- A ceiling on how fast one account can write, so a script can't flood the database:
-- 1,500 rows added or changed in any 10 minutes and 20,000 in a day, far above what a
-- person does (bulk imports included). The count lives in the private schema, out of
-- reach of the people it counts. Jobs the server runs on its own aren't counted.
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;
CREATE TABLE IF NOT EXISTS private.write_budget (
  user_id uuid PRIMARY KEY,
  window_start timestamptz NOT NULL DEFAULT now(),
  window_writes integer NOT NULL DEFAULT 0,
  day date NOT NULL DEFAULT current_date,
  day_writes integer NOT NULL DEFAULT 0
);
REVOKE ALL ON private.write_budget FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.count_write() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  uid uuid := auth.uid();
  w integer;
  d integer;
BEGIN
  IF uid IS NULL THEN RETURN NEW; END IF;
  INSERT INTO private.write_budget AS b (user_id, window_start, window_writes, day, day_writes)
  VALUES (uid, now(), 1, current_date, 1)
  ON CONFLICT (user_id) DO UPDATE SET
    window_writes = CASE WHEN b.window_start < now() - interval '10 minutes' THEN 1 ELSE b.window_writes + 1 END,
    window_start = CASE WHEN b.window_start < now() - interval '10 minutes' THEN now() ELSE b.window_start END,
    day_writes = CASE WHEN b.day <> current_date THEN 1 ELSE b.day_writes + 1 END,
    day = current_date
  RETURNING window_writes, day_writes INTO w, d;
  IF w > 1500 OR d > 20000 THEN
    RAISE EXCEPTION 'That''s a lot of changes in a short time. Wait a few minutes, then try again.'
      USING ERRCODE = 'P0429';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.count_write() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'bills', 'calendar_feeds', 'checklist_runs', 'checklists', 'courses', 'custom_categories',
    'exams_deadlines', 'expenses', 'focus_sessions', 'food_logs', 'goals', 'habit_logs',
    'journal_entries', 'life_goals', 'meals', 'mood_entries', 'profiles', 'reviews',
    'shared_days', 'shared_timetables', 'special_dates', 'task_series', 'tasks',
    'timetable_blocks', 'trash', 'user_preferences', 'workouts'
  ] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS count_writes ON public.%I', t);
    EXECUTE format(
      'CREATE TRIGGER count_writes BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.count_write()',
      t
    );
  END LOOP;
END $$;

-- The time zone a task's time was set in, when that wasn't home (travelling). Empty means
-- home, like the fixed week. The same rule is in src/lib/zone.ts.
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS zone text;
DO $$ BEGIN
IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tasks_zone_shape') THEN
  ALTER TABLE public.tasks ADD CONSTRAINT tasks_zone_shape
    CHECK (zone IS NULL OR zone ~ '^[A-Za-z_]+(/[A-Za-z0-9_+-]+){0,2}$');
END IF;
END $$;
