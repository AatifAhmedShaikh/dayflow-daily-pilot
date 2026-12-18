import { useCallback, useEffect, useMemo, useRef } from "react";
import {
  useBlocks,
  useCalendarEvents,
  useDeadlines,
  usePrefs,
  useProfile,
  useSaveFocusSession,
  useSyncNotifications,
  useTasks,
  useOwn,
} from "@/lib/api";
import { readFocus, useFocusState, writeFocus } from "@/lib/focus-timer";
import { ringTimes } from "@/lib/alarms";
import { hoursOn, readUi, zoneShift } from "@/lib/modes";
import { alertKey, asBlocks, eventsOn } from "@/lib/calendar";
import { useAuth } from "@/hooks/useAuth";
import {
  dailyGreetings,
  lifeReminders,
  guestReminders,
  localStamp,
  planReminders,
  readReminderSettings,
  yearReminders,
} from "@/lib/notifications";
import { notificationPermission, notify, subscribePush } from "@/lib/notify";
import { callName } from "@/lib/personal";
import { blocksForDate } from "@/lib/scheduler";
import { addDays, fmtClock, fmtTime, isoDate, toMinutes } from "@/lib/time";
import { useClock } from "@/hooks/useClock";

/** Same reminder, same tag, on this device and in what the server pushes. */
export const reminderTag = (r: { type: string; title: string; scheduled_for: string }) =>
  `${r.type}:${r.title}:${Math.floor(Date.parse(r.scheduled_for) / 60_000)}`;

/**
 * Runs on every signed-in screen: keeps the next week's reminders in the database
 * (the server pushes them to your phone even when DayFlow is closed), fires today's
 * on time while the app is open, and closes out focus sessions even if you've left
 * the focus page.
 */
export function useReminders() {
  const { today } = useClock();

  const prefs = usePrefs();
  const profile = useProfile();
  const blocks = useBlocks();
  // today and the week ahead in one read, checked again every ten minutes so tasks
  // changed on another device are picked up; this device's own saves show at once
  const week = useTasks(today, addDays(today, 6), { refetchInterval: 10 * 60_000 });
  const tasks = useMemo(
    () => ({ data: week.data?.filter((t) => t.date === today) }),
    [week.data, today],
  );
  const deadlines = useDeadlines(today);
  const calendar = useCalendarEvents(today, addDays(today, 8));
  const auth = useAuth();
  const sync = useSyncNotifications();
  const saveFocus = useSaveFocusSession();

  const ready =
    !auth.loading &&
    !!prefs.data &&
    !!profile.data &&
    !!blocks.data &&
    !!tasks.data &&
    !!week.data &&
    !!deadlines.data;
  const specialDates = useOwn("special_dates");
  const bills = useOwn("bills");
  // waking hours on a date: weekends can have their own
  const hours = useCallback(
    (date: string) =>
      hoursOn(
        {
          wake: fmtTime(profile.data?.wake_time) || "07:00",
          sleep: fmtTime(profile.data?.sleep_time) || "23:00",
        },
        readUi(prefs.data?.ui_preferences),
        date,
      ),
    [profile.data, prefs.data],
  );
  const reminders = useMemo(
    () =>
      ready
        ? [
            // Google Calendar events you put a bell on, the moment they start
            ...Array.from({ length: 7 }, (_, i) => addDays(today, i)).flatMap((date) =>
              asBlocks(eventsOn(calendar.events, date), date)
                .filter((b) => readUi(prefs.data?.ui_preferences).alerts.includes(alertKey(b)))
                .map((b) => ({
                  type: "starts",
                  title: b.title,
                  message: b.location ? `Starting now · ${b.location}` : "Starting now",
                  scheduled_for: localStamp(date, toMinutes(b.start_time)),
                })),
            ),
            // alarms go through the server too, so they reach a closed app as notifications
            ...readUi(prefs.data?.ui_preferences).alarms.flatMap((a) =>
              ringTimes(a, Date.now(), 7).map((at) => ({
                type: "alarm",
                title: a.label || "Alarm",
                message: `${fmtClock(a.time)} alarm`,
                scheduled_for: new Date(at).toISOString(),
              })),
            ),
            ...Array.from({ length: 7 }, (_, i) => addDays(today, i)).flatMap((date) =>
              planReminders({
                date,
                blocks: blocksForDate(
                  blocks.data ?? [],
                  date,
                  zoneShift(readUi(prefs.data?.ui_preferences), date),
                ),
                // today's list refreshes every minute; later days come from the week query
                tasks:
                  date === today
                    ? (tasks.data ?? [])
                    : (week.data ?? []).filter((t) => t.date === date),
                deadlines: deadlines.data ?? [],
                prefs: prefs.data,
                sleepTime: hours(date).sleep,
                wakeTime: hours(date).wake,
                name: callName(profile.data),
                student: profile.data?.role !== "professional",
                alerts: readUi(prefs.data?.ui_preferences).alerts,
              }),
            ),
            // birthdays and other dates, bills, and the week's workouts or rest days
            ...lifeReminders({
              from: today,
              days: 30,
              wakeTime: fmtTime(profile.data?.wake_time) || "07:00",
              dates: specialDates.data ?? [],
              bills: bills.data ?? [],
              currency: readUi(prefs.data?.ui_preferences).money.currency,
              fitnessPlan: readUi(prefs.data?.ui_preferences).fitnessPlan,
            }),
            // the dates in uploaded office and academic calendars
            ...yearReminders({
              calendars: readUi(prefs.data?.ui_preferences).yearCalendars,
              from: today,
              days: 30,
              prefs: prefs.data,
              // exams already on the Deadlines board are announced from there
              onBoard: readReminderSettings(prefs.data).deadlines
                ? new Set((deadlines.data ?? []).map((d) => `${d.date}|${d.title.toLowerCase()}`))
                : undefined,
            }),
            // a guest is reminded every fourth day that Settings can keep their progress
            ...(auth.user?.is_anonymous
              ? guestReminders({
                  since: isoDate(new Date(auth.user.created_at)),
                  from: today,
                  days: 30,
                  wakeTime: fmtTime(profile.data?.wake_time) || "07:00",
                })
              : []),
            // good morning and wind down go a month ahead, so they keep coming on days
            // you don't open DayFlow
            ...Array.from({ length: 23 }, (_, i) => addDays(today, i + 7)).flatMap((date) =>
              dailyGreetings({
                date,
                wakeTime: hours(date).wake,
                sleepTime: hours(date).sleep,
                name: callName(profile.data),
                funFact: readReminderSettings(prefs.data).fun_facts,
              }),
            ),
          ]
        : [],
    [
      ready,
      today,
      hours,
      blocks.data,
      tasks.data,
      week.data,
      deadlines.data,
      prefs.data,
      profile.data,
      calendar.events,
      auth.user?.is_anonymous,
      auth.user?.created_at,
      specialDates.data,
      bills.data,
    ],
  );
  const signature = JSON.stringify(reminders);

  const synced = useRef<string | null>(null);
  useEffect(() => {
    if (!ready || synced.current === signature) return;
    synced.current = signature;
    // the server already has this exact set from an earlier visit today: nothing to send
    const mark = `${auth.user?.id}:${hashOf(signature)}`;
    if (readSynced() === mark) return;
    // only what's still ahead: anything earlier has already been sent
    sync.mutate(
      reminders.filter((r) => Date.parse(r.scheduled_for) > Date.now()),
      { onSuccess: () => writeSynced(mark) },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, signature]);

  useEffect(() => {
    // keeps this device's push subscription fresh (they can rotate)
    if (notificationPermission() === "granted") void subscribePush();
  }, []);

  useEffect(() => {
    // alarms ring through AlarmWatcher while the app is open
    const timers = reminders.map((r) => {
      if (r.type === "alarm") return null;
      const delay = Date.parse(r.scheduled_for) - Date.now();
      if (delay < 0 || delay > 86_400_000) return null;
      return setTimeout(() => void notify(r.title, r.message, reminderTag(r)), delay);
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

// the reminder set last sent to the server from this device, so opening DayFlow again
// doesn't rewrite the same reminders every time
const SYNCED_KEY = "dayflow-reminders-synced";
const readSynced = () => {
  try {
    return localStorage.getItem(SYNCED_KEY);
  } catch {
    return null;
  }
};
const writeSynced = (mark: string) => {
  try {
    localStorage.setItem(SYNCED_KEY, mark);
  } catch {
    /* blocked storage: it's simply sent again next time */
  }
};
/** A short fingerprint of the reminder set (FNV-1a). */
function hashOf(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36) + text.length.toString(36);
}
