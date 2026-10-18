-- what DayFlow calls you in greetings and reminders (falls back to your first name)
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS preferred_name text;
DO $$ BEGIN
IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'profiles_preferred_name_length') THEN
ALTER TABLE public.profiles ADD CONSTRAINT profiles_preferred_name_length CHECK (char_length(preferred_name) <= 40);
END IF;
END $$;
