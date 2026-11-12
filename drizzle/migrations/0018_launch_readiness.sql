-- Indexes for the Life tables, which are always read by owner (and date)
CREATE INDEX IF NOT EXISTS bills_user_idx ON public.bills (user_id);
CREATE INDEX IF NOT EXISTS expenses_user_date_idx ON public.expenses (user_id, date);
CREATE INDEX IF NOT EXISTS life_goals_user_idx ON public.life_goals (user_id);
CREATE INDEX IF NOT EXISTS special_dates_user_idx ON public.special_dates (user_id);
CREATE INDEX IF NOT EXISTS workouts_user_date_idx ON public.workouts (user_id, date);
CREATE INDEX IF NOT EXISTS checklist_runs_user_date_idx ON public.checklist_runs (user_id, date);

-- Each use of the AI for reading a photo or planning a day, for a cap of 30 in any 24 hours.
-- The same number is in src/lib/ai-limit.ts. Ask DayFlow has its own, smaller limit (0016).
CREATE TABLE IF NOT EXISTS public.ai_usage (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  used_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_usage_user_time_idx ON public.ai_usage (user_id, used_at);
ALTER TABLE public.ai_usage ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'ai_usage' AND policyname = 'read own') THEN
  CREATE POLICY "read own" ON public.ai_usage FOR SELECT TO authenticated USING (auth.uid() = user_id);
END IF;
IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'ai_usage' AND policyname = 'add own') THEN
  CREATE POLICY "add own" ON public.ai_usage FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
END IF;
END $$;

-- The cap itself, with a lock per person so several at once can't slip past it.
-- Rows older than a week are cleared as people use it, so the table stays small.
CREATE OR REPLACE FUNCTION public.ai_usage_limit() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('ai_usage:' || NEW.user_id::text));
  NEW.used_at := now();
  DELETE FROM public.ai_usage WHERE user_id = NEW.user_id AND used_at < now() - interval '7 days';
  IF (SELECT count(*) FROM public.ai_usage
      WHERE user_id = NEW.user_id AND used_at > now() - interval '24 hours') >= 30 THEN
    RAISE EXCEPTION 'ai_limit';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.ai_usage_limit() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS ai_usage_limit ON public.ai_usage;
CREATE TRIGGER ai_usage_limit BEFORE INSERT ON public.ai_usage
  FOR EACH ROW EXECUTE FUNCTION public.ai_usage_limit();
