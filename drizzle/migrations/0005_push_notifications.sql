-- Phone notifications through Web Push: devices, a private secrets store, and a
-- once-a-minute job that asks the app to send whatever reminders are due.
CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;

CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;
CREATE TABLE IF NOT EXISTS private.app_secrets (name text PRIMARY KEY, value text NOT NULL);
INSERT INTO private.app_secrets (name, value)
VALUES ('push_cron_token', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
ON CONFLICT (name) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  endpoint text NOT NULL UNIQUE,
  p256dh text NOT NULL,
  auth text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS push_subscriptions_user_idx ON public.push_subscriptions (user_id);
GRANT SELECT, DELETE ON public.push_subscriptions TO authenticated;
GRANT ALL ON public.push_subscriptions TO service_role;
ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'push_subscriptions' AND policyname = 'own push subscriptions') THEN
CREATE POLICY "own push subscriptions" ON public.push_subscriptions FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
END IF;
END $$;

-- a device belongs to whoever signed in on it last
CREATE OR REPLACE FUNCTION public.push_subscribe(sub_endpoint text, sub_p256dh text, sub_auth text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not signed in'; END IF;
INSERT INTO public.push_subscriptions (user_id, endpoint, p256dh, auth)
VALUES (auth.uid(), sub_endpoint, sub_p256dh, sub_auth)
ON CONFLICT (endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth;
END $$;

CREATE OR REPLACE FUNCTION public.push_public_key() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
SELECT value FROM private.app_secrets WHERE name = 'vapid_public'
$$;

-- hands the due reminders to the dispatcher exactly once; only the job's token may call it
CREATE OR REPLACE FUNCTION public.push_dispatch_batch(token text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE result jsonb;
BEGIN
IF NOT EXISTS (SELECT 1 FROM private.app_secrets WHERE name = 'push_cron_token' AND value = token) THEN
RAISE EXCEPTION 'not allowed';
END IF;
WITH due AS (
  UPDATE public.notifications n SET status = 'sent'
  WHERE n.id IN (
    SELECT id FROM public.notifications
    WHERE status = 'scheduled' AND scheduled_for <= now() AND scheduled_for > now() - interval '10 minutes'
    FOR UPDATE SKIP LOCKED)
  RETURNING n.user_id, n.type, n.title, n.message, n.scheduled_for
)
SELECT jsonb_build_object(
  'vapid_public', (SELECT value FROM private.app_secrets WHERE name = 'vapid_public'),
  'vapid_private', (SELECT value FROM private.app_secrets WHERE name = 'vapid_private'),
  'messages', coalesce((
    SELECT jsonb_agg(jsonb_build_object(
      'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth,
      'title', d.title, 'body', d.message,
      'tag', d.type || ':' || d.title || ':' || floor(extract(epoch FROM d.scheduled_for) / 60)::bigint))
    FROM due d JOIN public.push_subscriptions s ON s.user_id = d.user_id), '[]'::jsonb)
) INTO result;
DELETE FROM public.notifications WHERE status = 'sent' AND scheduled_for < now() - interval '7 days';
RETURN result;
END $$;

CREATE OR REPLACE FUNCTION public.push_store_keys(token text, public_key text, private_key text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
IF NOT EXISTS (SELECT 1 FROM private.app_secrets WHERE name = 'push_cron_token' AND value = token) THEN
RAISE EXCEPTION 'not allowed';
END IF;
INSERT INTO private.app_secrets (name, value) VALUES ('vapid_public', public_key), ('vapid_private', private_key)
ON CONFLICT (name) DO NOTHING;
RETURN jsonb_build_object(
  'public', (SELECT value FROM private.app_secrets WHERE name = 'vapid_public'),
  'private', (SELECT value FROM private.app_secrets WHERE name = 'vapid_private'));
END $$;

CREATE OR REPLACE FUNCTION public.push_forget(token text, endpoints text[]) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
IF NOT EXISTS (SELECT 1 FROM private.app_secrets WHERE name = 'push_cron_token' AND value = token) THEN
RAISE EXCEPTION 'not allowed';
END IF;
DELETE FROM public.push_subscriptions WHERE endpoint = ANY (endpoints);
END $$;

REVOKE ALL ON FUNCTION public.push_subscribe(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.push_subscribe(text, text, text) TO authenticated;
REVOKE ALL ON FUNCTION public.push_public_key() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.push_public_key() TO authenticated;
REVOKE ALL ON FUNCTION public.push_dispatch_batch(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.push_dispatch_batch(text) TO anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.push_store_keys(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.push_store_keys(text, text, text) TO anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.push_forget(text, text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.push_forget(text, text[]) TO anon, authenticated, service_role;

-- every minute: ask the published app to send whatever reminders are due
SELECT cron.schedule('dayflow-push-reminders', '* * * * *', $job$
SELECT net.http_post(
  url := 'https://dayflow-daily-pilot.lovable.app/api/push/dispatch',
  headers := jsonb_build_object(
    'Content-Type', 'application/json',
    'Authorization', 'Bearer ' || (SELECT value FROM private.app_secrets WHERE name = 'push_cron_token')),
  body := '{}'::jsonb,
  timeout_milliseconds := 20000)
$job$);
