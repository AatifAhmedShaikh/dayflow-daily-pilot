CREATE UNIQUE INDEX one_live_task_per_user ON public.tasks(user_id) WHERE started_at IS NOT NULL AND completed_at IS NULL;
CREATE OR REPLACE FUNCTION public.delete_custom_category(category_uuid uuid) RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$ DECLARE key text := 'custom:' || category_uuid::text; BEGIN
IF NOT EXISTS(SELECT 1 FROM public.custom_categories WHERE id=category_uuid AND user_id=auth.uid()) THEN RAISE EXCEPTION 'Category unavailable'; END IF;
UPDATE public.tasks SET category_key='personal',category='personal' WHERE category_key=key AND user_id=auth.uid();
UPDATE public.ai_suggestions SET category_key='personal',category='personal' WHERE category_key=key AND user_id=auth.uid();
UPDATE public.focus_sessions SET category_key='personal' WHERE category_key=key AND user_id=auth.uid();
UPDATE public.goals SET archived=true WHERE category_key=key AND user_id=auth.uid();
DELETE FROM public.custom_categories WHERE id=category_uuid AND user_id=auth.uid();
END $$;
GRANT EXECUTE ON FUNCTION public.delete_custom_category(uuid) TO authenticated;