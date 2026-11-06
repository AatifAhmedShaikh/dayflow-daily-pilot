-- Achievements are worked out and stored by the server (src/lib/achievements.functions.ts),
-- so people can read and clear their own (Reset DayFlow) but can't write in a win or XP.
DROP POLICY IF EXISTS "own achievements" ON public.achievements;
DO $$ BEGIN
IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'achievements' AND policyname = 'read own achievements') THEN
  CREATE POLICY "read own achievements" ON public.achievements FOR SELECT TO authenticated USING (auth.uid() = user_id);
END IF;
IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'achievements' AND policyname = 'clear own achievements') THEN
  CREATE POLICY "clear own achievements" ON public.achievements FOR DELETE TO authenticated USING (auth.uid() = user_id);
END IF;
END $$;
