-- How often a task has been pushed to a later day (for the briefing and analytics)
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS postpone_count smallint NOT NULL DEFAULT 0;
CREATE OR REPLACE FUNCTION public.count_postponements() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
IF NEW.date > OLD.date AND NEW.status IN ('planned', 'paused') THEN
  NEW.postpone_count := OLD.postpone_count + 1;
END IF;
RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS tasks_count_postponements ON public.tasks;
CREATE TRIGGER tasks_count_postponements BEFORE UPDATE OF date ON public.tasks
FOR EACH ROW EXECUTE FUNCTION public.count_postponements();

-- Deadline countdown board: more kinds, an optional time and a warning threshold
ALTER TYPE public.deadline_type ADD VALUE IF NOT EXISTS 'submission';
ALTER TYPE public.deadline_type ADD VALUE IF NOT EXISTS 'presentation';
ALTER TYPE public.deadline_type ADD VALUE IF NOT EXISTS 'interview';
ALTER TYPE public.deadline_type ADD VALUE IF NOT EXISTS 'bill';
ALTER TYPE public.deadline_type ADD VALUE IF NOT EXISTS 'milestone';
ALTER TABLE public.exams_deadlines ADD COLUMN IF NOT EXISTS due_time time;
ALTER TABLE public.exams_deadlines ADD COLUMN IF NOT EXISTS warn_days smallint NOT NULL DEFAULT 7;
DO $$ BEGIN
IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'exams_deadlines_warn_days_range') THEN
  ALTER TABLE public.exams_deadlines ADD CONSTRAINT exams_deadlines_warn_days_range CHECK (warn_days BETWEEN 0 AND 365);
END IF;
END $$;

-- Checklist templates and versioned routines (one active version per title)
CREATE TABLE IF NOT EXISTS public.checklists (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 80),
  version_label text NOT NULL DEFAULT 'Version 1' CHECK (char_length(version_label) BETWEEN 1 AND 40),
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS checklists_user_title_idx ON public.checklists (user_id, title);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.checklists TO authenticated;
GRANT ALL ON public.checklists TO service_role;
ALTER TABLE public.checklists ENABLE ROW LEVEL SECURITY;
DROP TRIGGER IF EXISTS checklists_touch ON public.checklists;
CREATE TRIGGER checklists_touch BEFORE UPDATE ON public.checklists FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TABLE IF NOT EXISTS public.checklist_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  checklist_id uuid NOT NULL REFERENCES public.checklists(id) ON DELETE CASCADE,
  date date NOT NULL,
  done jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (checklist_id, date)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.checklist_runs TO authenticated;
GRANT ALL ON public.checklist_runs TO service_role;
ALTER TABLE public.checklist_runs ENABLE ROW LEVEL SECURITY;

-- Courses: attendance and grade scenarios
CREATE TABLE IF NOT EXISTS public.courses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  attended integer NOT NULL DEFAULT 0 CHECK (attended >= 0),
  total integer NOT NULL DEFAULT 0 CHECK (total >= 0),
  target_pct numeric(5,2) NOT NULL DEFAULT 75 CHECK (target_pct > 0 AND target_pct <= 100),
  assessments jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (attended <= total),
  UNIQUE (user_id, name)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.courses TO authenticated;
GRANT ALL ON public.courses TO service_role;
ALTER TABLE public.courses ENABLE ROW LEVEL SECURITY;
DROP TRIGGER IF EXISTS courses_touch ON public.courses;
CREATE TRIGGER courses_touch BEFORE UPDATE ON public.courses FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DO $$ BEGIN
IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'checklists' AND policyname = 'own checklists') THEN
  CREATE POLICY "own checklists" ON public.checklists FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
END IF;
IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'checklist_runs' AND policyname = 'own checklist runs') THEN
  CREATE POLICY "own checklist runs" ON public.checklist_runs FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
END IF;
IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'courses' AND policyname = 'own courses') THEN
  CREATE POLICY "own courses" ON public.courses FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
END IF;
END $$;

-- Interface preferences: current mode, theme rules, saved heatmaps
ALTER TABLE public.user_preferences ADD COLUMN IF NOT EXISTS ui_preferences jsonb NOT NULL DEFAULT '{}'::jsonb;
