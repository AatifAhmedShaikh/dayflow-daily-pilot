import { useEffect, useMemo, useRef, useState } from "react";
import {
  useBlocks,
  useDeadlines,
  usePrefs,
  useProfile,
  useSaveFocusSession,
  useSyncNotifications,
  useTasks,
} from "@/lib/api";
import { readFocus, useFocusState, writeFocus } from "@/lib/focus-timer";
import { planReminders, readReminderSettings } from "@/lib/notifications";
import { notificationPermission, notify } from "@/lib/notify";
import { blocksForDate } from "@/lib/scheduler";
import { fmtTime, isoDate } from "@/lib/time";

/**
 * Runs on every signed-in screen: keeps today's reminders in the database, fires
 * them on time (toast on screen, system notification otherwise) and closes out
 * focus sessions even if you've left the focus page.
 */
export function useReminders() {
  const [today, setToday] = useState(isoDate());
  useEffect(() => {
    const id = setInterval(() => setToday(isoDate()), 60_000);
    return () => clearInterval(id);
  }, []);

  const prefs = usePrefs();
  const profile = useProfile();
  const blocks = useBlocks();
  // shares its cache with Today's timeline, so changes from your other devices show up within a minute
  const tasks = useTasks(today, today, { refetchInterval: 60_000 });
  const deadlines = useDeadlines(today);
  const sync = useSyncNotifications();
  const saveFocus = useSaveFocusSession();

  const ready = !!prefs.data && !!profile.data && !!blocks.data && !!tasks.data && !!deadlines.data;
  const reminders = useMemo(
    () =>
      ready
        ? planReminders({
            date: today,
            blocks: blocksForDate(blocks.data ?? [], today),
            tasks: tasks.data ?? [],
            deadlines: deadlines.data ?? [],
            prefs: prefs.data,
            sleepTime: fmtTime(profile.data?.sleep_time) || "23:00",
          })
        : [],
    [ready, today, blocks.data, tasks.data, deadlines.data, prefs.data, profile.data],
  );
  const signature = JSON.stringify(reminders);

  const synced = useRef<string | null>(null);
  useEffect(() => {
    if (!ready || synced.current === signature) return;
    synced.current = signature;
    sync.mutate(reminders);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, signature]);

  useEffect(() => {
    if (notificationPermission() === "granted" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }
  }, []);

  useEffect(() => {
    const timers = reminders.map((r) => {
      const delay = Date.parse(r.scheduled_for) - Date.now();
      if (delay < 0 || delay > 86_400_000) return null;
      return setTimeout(
        () => void notify(r.title, r.message, `${r.type}:${r.title}:${r.scheduled_for}`),
        delay,
      );
    });
    return () => timers.forEach((t) => t && clearTimeout(t));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);

  const focus = useFocusState();
  const focusAlerts = readReminderSettings(prefs.data).focus;
  useEffect(() => {
    if (!focus?.endsAt) return;
    const startedAt = focus.startedAt;
    const t = setTimeout(
      () => {
        // another tab may have closed it out already
        const current = readFocus();
        if (!current || current.startedAt !== startedAt) return;
        writeFocus(null);
        saveFocus.mutate({
          label: current.label,
          task_id: current.taskId,
          category_key: current.categoryKey,
          started_at: current.startedAt,
          duration_seconds: current.minutes * 60,
        });
        if (focusAlerts)
          void notify(
            "Focus session done",
            `${current.minutes} minutes on ${current.label}. Take a break.`,
            `focus:${startedAt}`,
          );
      },
      Math.max(0, focus.endsAt - Date.now()),
    );
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.endsAt, focus?.startedAt, focusAlerts]);
}
