-- Steps inside a task: [{"id": "...", "title": "...", "done": false}]. A repeating task
-- keeps its steps on the series so every new copy starts with them unticked.
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS steps jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.task_series ADD COLUMN IF NOT EXISTS steps jsonb NOT NULL DEFAULT '[]'::jsonb;
DO $$ BEGIN
IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tasks_steps_list') THEN
  ALTER TABLE public.tasks ADD CONSTRAINT tasks_steps_list
    CHECK (jsonb_typeof(steps) = 'array' AND jsonb_array_length(steps) <= 50);
END IF;
IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'task_series_steps_list') THEN
  ALTER TABLE public.task_series ADD CONSTRAINT task_series_steps_list
    CHECK (jsonb_typeof(steps) = 'array' AND jsonb_array_length(steps) <= 50);
END IF;
END $$;
