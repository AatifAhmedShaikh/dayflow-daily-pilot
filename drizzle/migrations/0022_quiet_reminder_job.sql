-- The reminder job runs every minute, but it now calls the app only when a reminder is due.
-- Before, it woke the app and read the database every minute of the day, 1,440 times a day,
-- even with nothing to send.

-- finds due reminders without reading the whole table
CREATE INDEX IF NOT EXISTS notifications_due_idx
  ON public.notifications (scheduled_for)
  WHERE status = 'scheduled';

-- same job name, so this replaces the old schedule
SELECT cron.schedule('dayflow-push-reminders', '* * * * *', $job$
SELECT net.http_post(
  url := 'https://dayflow-daily-pilot.lovable.app/api/push/dispatch',
  headers := jsonb_build_object(
    'Content-Type', 'application/json',
    'Authorization', 'Bearer ' || (SELECT value FROM private.app_secrets WHERE name = 'push_cron_token')),
  body := '{}'::jsonb,
  timeout_milliseconds := 20000)
WHERE EXISTS (
  SELECT 1 FROM public.notifications
  WHERE status = 'scheduled'
    AND scheduled_for <= now()
    AND scheduled_for > now() - interval '10 minutes')
$job$);

-- once a day: reminders from over a week ago go, sent or not (one whose moment passed
-- unsent would otherwise stay forever)
SELECT cron.schedule('dayflow-old-reminders', '17 3 * * *', $job$
DELETE FROM public.notifications WHERE scheduled_for < now() - interval '7 days'
$job$);
