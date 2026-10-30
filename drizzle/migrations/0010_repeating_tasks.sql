-- Tasks that repeat on chosen weekdays. Each day's copy is an ordinary task linked back
-- here, made a couple of weeks ahead; materialized_until stops a deleted or moved copy
-- from coming back.
CREATE TABLE IF NOT EXISTS public.task_series (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  weekdays smallint[] NOT NULL CHECK (
    cardinality(weekdays) BETWEEN 1 AND 7 AND weekdays <@ ARRAY[0, 1, 2, 3, 4, 5, 6]::smallint[]
  ),
  start_time time,
  end_time time,
  category public.activity_category NOT NULL DEFAULT 'personal',
  category_key text CHECK (category_key IS NULL OR char_length(category_key) <= 80),
  priority smallint NOT NULL DEFAULT 2 CHECK (priority BETWEEN 1 AND 3),
  remind_before smallint CHECK (remind_before IS NULL OR remind_before BETWEEN -1 AND 1440),
  starts_on date NOT NULL,
  materialized_until date,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((start_time IS NULL) = (end_time IS NULL)),
  CHECK (start_time IS NULL OR start_time < end_time)
);
CREATE INDEX IF NOT EXISTS task_series_user_idx ON public.task_series (user_id);
ALTER TABLE public.task_series ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'task_series' AND policyname = 'own task series') THEN
  CREATE POLICY "own task series" ON public.task_series FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
END IF;
END $$;

ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS series_id uuid REFERENCES public.task_series(id) ON DELETE SET NULL;
DO $$ BEGIN
IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tasks_series_date_key') THEN
  -- one copy per day; tasks with no series never clash because nulls are distinct
  ALTER TABLE public.tasks ADD CONSTRAINT tasks_series_date_key UNIQUE (series_id, date);
END IF;
END $$;
