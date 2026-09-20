CREATE UNIQUE INDEX IF NOT EXISTS ai_suggestions_user_date_rule_key_uidx
  ON public.ai_suggestions (user_id, date, rule_key);