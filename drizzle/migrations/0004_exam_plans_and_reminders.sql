ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS remind_before smallint;
DO $$ BEGIN
IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tasks_remind_before_check') THEN
ALTER TABLE public.tasks ADD CONSTRAINT tasks_remind_before_check CHECK (remind_before >= -1 AND remind_before <= 1440);
END IF;
END $$;
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS deadline_id uuid REFERENCES public.exams_deadlines(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS tasks_deadline_idx ON public.tasks (deadline_id) WHERE deadline_id IS NOT NULL;
