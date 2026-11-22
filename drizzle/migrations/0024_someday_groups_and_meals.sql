-- Someday: things to do one day, with no date yet, each its own row. They used to sit in a
-- list inside the settings, where a save from another device could write over them.
CREATE TABLE IF NOT EXISTS public.someday_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS someday_items_user_idx ON public.someday_items (user_id, created_at);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.someday_items TO authenticated;
GRANT ALL ON public.someday_items TO service_role;
ALTER TABLE public.someday_items ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'someday_items' AND policyname = 'own rows') THEN
  CREATE POLICY "own rows" ON public.someday_items FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
END IF;
END $$;
DROP TRIGGER IF EXISTS count_writes ON public.someday_items;
CREATE TRIGGER count_writes BEFORE INSERT OR UPDATE ON public.someday_items
  FOR EACH ROW EXECUTE FUNCTION private.count_write();

-- what's already in the settings list moves across, and the list goes
INSERT INTO public.someday_items (user_id, title)
SELECT p.user_id, left(trim(x->>'title'), 200)
FROM public.user_preferences p, jsonb_array_elements(
  CASE WHEN jsonb_typeof(p.ui_preferences->'someday') = 'array' THEN p.ui_preferences->'someday' ELSE '[]'::jsonb END
) x
WHERE trim(coalesce(x->>'title', '')) <> '';
UPDATE public.user_preferences SET ui_preferences = ui_preferences - 'someday'
WHERE ui_preferences ? 'someday';

-- Checklist versions belong to a group, so a routine follows its checklist through a
-- rename. Each existing set of same-named versions becomes one group.
ALTER TABLE public.checklists ADD COLUMN IF NOT EXISTS group_id uuid;
UPDATE public.checklists c SET group_id = f.id
FROM (
  SELECT DISTINCT ON (user_id, title) user_id, title, id
  FROM public.checklists ORDER BY user_id, title, created_at, id
) f
WHERE c.group_id IS NULL AND c.user_id = f.user_id AND c.title = f.title;
CREATE INDEX IF NOT EXISTS checklists_group_idx ON public.checklists (group_id);

-- a new checklist without a group joins the one of the same name, or starts its own
CREATE OR REPLACE FUNCTION private.checklist_group() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.group_id IS NULL THEN
    SELECT c.group_id INTO NEW.group_id FROM public.checklists c
    WHERE c.user_id = NEW.user_id AND c.title = NEW.title AND c.group_id IS NOT NULL
    ORDER BY c.created_at LIMIT 1;
    NEW.group_id := coalesce(NEW.group_id, NEW.id);
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.checklist_group() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS checklist_group ON public.checklists;
CREATE TRIGGER checklist_group BEFORE INSERT ON public.checklists
  FOR EACH ROW EXECUTE FUNCTION private.checklist_group();
ALTER TABLE public.checklists ALTER COLUMN group_id SET NOT NULL;

-- Meals: any name, not only breakfast, lunch, snack and dinner
ALTER TABLE public.meals DROP CONSTRAINT IF EXISTS meals_slot_check;
DO $$ BEGIN
IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'meals_slot_shape') THEN
  ALTER TABLE public.meals ADD CONSTRAINT meals_slot_shape
    CHECK (slot ~ '^[a-z0-9][a-z0-9 ''-]{0,29}$');
END IF;
END $$;
