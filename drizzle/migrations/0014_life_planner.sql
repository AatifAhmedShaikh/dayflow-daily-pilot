-- Everything for the Life section and the recycle bin. Each table belongs to one person
-- and row level security keeps it that way.

-- Recently deleted: a copy of each deleted task, restorable for 30 days
CREATE TABLE IF NOT EXISTS public.trash (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('task')),
  data jsonb NOT NULL,
  deleted_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS trash_user_idx ON public.trash (user_id, deleted_at);

-- A journal entry a day, with a gratitude line and up to six photos (paths in storage)
CREATE TABLE IF NOT EXISTS public.journal_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  date date NOT NULL,
  body text NOT NULL DEFAULT '' CHECK (char_length(body) <= 20000),
  gratitude text NOT NULL DEFAULT '' CHECK (char_length(gratitude) <= 1000),
  photos text[] NOT NULL DEFAULT '{}' CHECK (cardinality(photos) <= 6),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, date)
);

-- Birthdays, anniversaries and other dates that come round every year
CREATE TABLE IF NOT EXISTS public.special_dates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  kind text NOT NULL DEFAULT 'birthday' CHECK (kind IN ('birthday', 'anniversary', 'other')),
  month smallint NOT NULL CHECK (month BETWEEN 1 AND 12),
  day smallint NOT NULL CHECK (day BETWEEN 1 AND 31),
  year smallint CHECK (year IS NULL OR year BETWEEN 1900 AND 2100),
  remind_days smallint NOT NULL DEFAULT 1 CHECK (remind_days BETWEEN 0 AND 30),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- The week's meals, one per slot per day
CREATE TABLE IF NOT EXISTS public.meals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  date date NOT NULL,
  slot text NOT NULL CHECK (slot IN ('breakfast', 'lunch', 'dinner', 'snack')),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  UNIQUE (user_id, date, slot)
);

-- Workouts as they happened
CREATE TABLE IF NOT EXISTS public.workouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  date date NOT NULL,
  kind text NOT NULL CHECK (char_length(kind) BETWEEN 1 AND 60),
  minutes smallint NOT NULL CHECK (minutes BETWEEN 1 AND 600),
  effort smallint CHECK (effort IS NULL OR effort BETWEEN 1 AND 3),
  note text CHECK (note IS NULL OR char_length(note) <= 500),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Money: what was spent, and bills that come round every month
CREATE TABLE IF NOT EXISTS public.expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  date date NOT NULL,
  amount numeric(12, 2) NOT NULL CHECK (amount > 0 AND amount < 10000000),
  category text NOT NULL CHECK (char_length(category) BETWEEN 1 AND 40),
  note text CHECK (note IS NULL OR char_length(note) <= 200),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.bills (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  amount numeric(12, 2) NOT NULL CHECK (amount >= 0 AND amount < 10000000),
  day smallint NOT NULL CHECK (day BETWEEN 1 AND 31),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Big goals in life areas, broken into milestones: [{"id","title","done","due"}]
CREATE TABLE IF NOT EXISTS public.life_goals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  area text NOT NULL CHECK (area IN ('career', 'education', 'health', 'relationships', 'finances', 'personal')),
  due date,
  milestones jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(milestones) = 'array' AND jsonb_array_length(milestones) <= 30),
  done_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Answers to the monthly and quarterly review questions
CREATE TABLE IF NOT EXISTS public.reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  period text NOT NULL CHECK (period IN ('week', 'month', 'quarter')),
  starts date NOT NULL,
  answers jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(answers) = 'object'),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, period, starts)
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['trash', 'journal_entries', 'special_dates', 'meals', 'workouts', 'expenses', 'bills', 'life_goals', 'reviews'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = t AND policyname = 'own rows') THEN
      EXECUTE format('CREATE POLICY "own rows" ON public.%I FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id)', t);
    END IF;
  END LOOP;
END $$;

-- Journal photos: a private bucket, each person only in their own folder
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('journal', 'journal', false, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/heic'])
ON CONFLICT (id) DO NOTHING;
DO $$ BEGIN
IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'own journal photos') THEN
  CREATE POLICY "own journal photos" ON storage.objects FOR ALL TO authenticated
    USING (bucket_id = 'journal' AND (storage.foldername(name))[1] = auth.uid()::text)
    WITH CHECK (bucket_id = 'journal' AND (storage.foldername(name))[1] = auth.uid()::text);
END IF;
END $$;
