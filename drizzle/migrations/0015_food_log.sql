-- What someone ate, for the calories and protein tracker on Meals
CREATE TABLE IF NOT EXISTS public.food_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  date date NOT NULL,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  calories smallint NOT NULL DEFAULT 0 CHECK (calories BETWEEN 0 AND 5000),
  protein numeric(5, 1) NOT NULL DEFAULT 0 CHECK (protein BETWEEN 0 AND 500),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS food_logs_user_date_idx ON public.food_logs (user_id, date);
ALTER TABLE public.food_logs ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'food_logs' AND policyname = 'own rows') THEN
  CREATE POLICY "own rows" ON public.food_logs FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
END IF;
END $$;
