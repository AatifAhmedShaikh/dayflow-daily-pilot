-- Push addresses must belong to a real push service and are capped per person, so a
-- signed-in user (guests included) can't point the reminder job at someone else's server.
DO $$ BEGIN
IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'push_subscriptions_endpoint_check') THEN
ALTER TABLE public.push_subscriptions ADD CONSTRAINT push_subscriptions_endpoint_check CHECK (
  length(endpoint) <= 2048
  AND endpoint ~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)/[^[:space:]]+$'
);
END IF;
END $$;

CREATE OR REPLACE FUNCTION public.push_limit_devices() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.push_subscriptions WHERE endpoint = NEW.endpoint)
     AND (SELECT count(*) FROM public.push_subscriptions WHERE user_id = NEW.user_id) >= 10 THEN
    RAISE EXCEPTION 'too many devices';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS push_limit_devices ON public.push_subscriptions;
CREATE TRIGGER push_limit_devices BEFORE INSERT ON public.push_subscriptions
FOR EACH ROW EXECUTE FUNCTION public.push_limit_devices();

-- the secrets table is for the database's own functions only, even if its schema is ever exposed
ALTER TABLE private.app_secrets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.app_secrets FROM PUBLIC, anon, authenticated;
