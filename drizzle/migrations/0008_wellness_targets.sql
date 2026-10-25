-- wellness targets you add yourself are logged as target:<id>, next to water, exercise and sleep
ALTER TABLE public.habit_logs ALTER COLUMN type TYPE text USING type::text;
DO $$ BEGIN
IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'habit_logs_type_check') THEN
ALTER TABLE public.habit_logs ADD CONSTRAINT habit_logs_type_check
  CHECK (type IN ('water', 'exercise', 'sleep') OR type ~ '^target:[a-z0-9]{1,24}$');
END IF;
END $$;
