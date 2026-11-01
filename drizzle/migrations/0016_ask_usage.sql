-- Each message sent to Ask DayFlow, for the limit of 3 in any rolling 72 hours.
-- The same numbers are in src/lib/ask-limit.ts, which shows the allowance in the app.
CREATE TABLE IF NOT EXISTS public.ask_usage (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  asked_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ask_usage_user_time_idx ON public.ask_usage (user_id, asked_at);
ALTER TABLE public.ask_usage ENABLE ROW LEVEL SECURITY;

-- people can read and add their own, but never change or delete them, so the count can't be reset
DROP POLICY IF EXISTS "own rows" ON public.ask_usage;
DO $$ BEGIN
IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'ask_usage' AND policyname = 'read own') THEN
  CREATE POLICY "read own" ON public.ask_usage FOR SELECT TO authenticated USING (auth.uid() = user_id);
END IF;
IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'ask_usage' AND policyname = 'add own') THEN
  CREATE POLICY "add own" ON public.ask_usage FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
END IF;
END $$;

-- The limit itself. The per-person lock makes two messages sent at the same moment wait
-- for each other, so they can't both see room for one more.
CREATE OR REPLACE FUNCTION public.ask_usage_limit() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('ask_usage:' || NEW.user_id::text));
  NEW.asked_at := now();
  IF (SELECT count(*) FROM public.ask_usage
      WHERE user_id = NEW.user_id AND asked_at > now() - interval '72 hours') >= 3 THEN
    RAISE EXCEPTION 'ask_limit';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS ask_usage_limit ON public.ask_usage;
CREATE TRIGGER ask_usage_limit BEFORE INSERT ON public.ask_usage
  FOR EACH ROW EXECUTE FUNCTION public.ask_usage_limit();
