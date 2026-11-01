-- Each question to Ask DayFlow, counted for the limit of a few questions per rolling three days
CREATE TABLE IF NOT EXISTS public.ask_usage (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  asked_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ask_usage_user_time_idx ON public.ask_usage (user_id, asked_at);
ALTER TABLE public.ask_usage ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'ask_usage' AND policyname = 'own rows') THEN
  CREATE POLICY "own rows" ON public.ask_usage FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
END IF;
END $$;
