import { Link, createFileRoute, useLocation, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useIsMutating, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { AppShell, PageHeader } from "@/components/dayflow/AppShell";
import { DFButton } from "@/components/dayflow/Button";
import { Sheet } from "@/components/dayflow/Sheet";
import { LoadingRows } from "@/components/dayflow/States";
import { ModeSwitcher } from "@/components/dayflow/ModePanel";
import { RewardSettings } from "@/components/dayflow/Achievements";
import { funFactFor } from "@/lib/fun-facts";
import {
  AddBlockForm,
  TimetableEditor,
  TimetableUpload,
  type BlockDraft,
} from "@/components/dayflow/TimetableEditor";
import { ShareDay } from "@/components/dayflow/ShareDay";
import { followShared } from "@/lib/shared-timetable";
import { signOut, useAuth } from "@/hooks/useAuth";
import {
  useBlockMutations,
  useBlocks,
  usePrefs,
  useProfile,
  useHolidays,
  useResetAccount,
  useUi,
  useUpdatePrefs,
  useUpdateProfile,
  useUpdateUi,
  useUpdateWellness,
} from "@/lib/api";
import {
  GENDERS,
  MODES,
  THEMES,
  WHO,
  type ConnectedCalendar,
  type Gender,
  type ThemeName,
  type UiPrefs,
  type Who,
} from "@/lib/modes";
import { ManageCategories } from "@/components/dayflow/Categories";
import {
  enableNotifications,
  notificationBlocker,
  notificationPermission,
  pushActive,
  showSystemNotification,
  subscribePush,
  type NotifyPermission,
} from "@/lib/notify";
import { supabase } from "@/integrations/supabase/client";
import { currentUserId, missingTable } from "@/lib/api";
import { deleteAccount } from "@/lib/account.functions";
import { forgetGuest } from "@/lib/guest";
import { eraseDeviceData, isDeviceOnly, startMove } from "@/lib/device-only";
import { icalUrl, type CalendarProvider } from "@/lib/calendar";
import { HOLIDAY_COUNTRIES, countryName, detectCountry } from "@/lib/holidays";
import { readCalendar } from "@/lib/calendar.functions";
import { callName } from "@/lib/personal";
import { addDays, deviceZone, fmtClock, fmtTime, isoDate, longDate } from "@/lib/time";
import { readRotation } from "@/lib/scheduler";
import { CALENDAR_STEPS } from "@/components/dayflow/ConnectSteps";
import { haptic } from "@/lib/haptics";
import { needsIosInstall, useInstall } from "@/lib/install";
import { removeWithUndo } from "@/lib/undo";
import { readWellness, wellnessPrefs, WELLNESS_DEFAULTS } from "@/lib/wellness";
import { Stepper } from "@/components/dayflow/Stepper";
import { Plus, X } from "lucide-react";
import { dbError } from "@/lib/errors";

const TABS = [
  { key: "you", label: "You" },
  { key: "timetable", label: "Fixed week" },
  { key: "calendars", label: "Calendars" },
  { key: "reminders", label: "Reminders" },
  { key: "wellness", label: "Wellness" },
] as const;
type Tab = (typeof TABS)[number]["key"];
// older links point at a card by its id, so they open the tab that holds it
const HASH_TAB: Record<string, Tab> = {
  "google-calendar": "calendars",
  "outlook-calendar": "calendars",
  "google-classroom": "calendars",
  wellness: "wellness",
};

export const Route = createFileRoute("/_authenticated/settings")({
  // an explicit undefined replaces a bad value, which the router would otherwise keep as typed
  validateSearch: (search: Record<string, unknown>): { tab?: Tab | undefined } => ({
    tab: TABS.some((t) => t.key === search["tab"]) ? (search["tab"] as Tab) : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Settings | DayFlow" },
      {
        name: "description",
        content: "Your timetable, reminders, quiet hours and wellness goals.",
      },
      { property: "og:title", content: "Settings | DayFlow" },
      {
        property: "og:description",
        content: "Your timetable, reminders, quiet hours and wellness goals.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: SettingsPage,
});

type Reminders = {
  classes: boolean;
  tasks: boolean;
  deadlines: boolean;
  focus: boolean;
  wind_down: boolean;
  morning: boolean;
  fun_facts: boolean;
  lead_minutes: number;
};

type SuggestionPrefs = {
  study: boolean;
  fitness: boolean;
  social: boolean;
  rest: boolean;
  max_per_day: number;
};

function SettingsPage() {
  const navigate = useNavigate();
  const search = Route.useSearch();
  const hash = useLocation({ select: (l) => l.hash });
  const tab = search.tab ?? HASH_TAB[hash] ?? "you";
  const profile = useProfile();
  const prefs = usePrefs();
  const updateProfile = useUpdateProfile();
  const updatePrefs = useUpdatePrefs();
  const blocks = useBlocks();
  const blockM = useBlockMutations();
  const qc = useQueryClient();

  const [name, setName] = useState("");
  const [preferred, setPreferred] = useState("");
  const [wake, setWake] = useState("07:00");
  const [sleep, setSleep] = useState("23:00");
  const [drafts, setDrafts] = useState<BlockDraft[]>([]);

  useEffect(() => {
    if (!profile.data) return;
    setName(profile.data.name);
    setPreferred(profile.data.preferred_name ?? "");
    setWake(fmtTime(profile.data.wake_time) || "07:00");
    setSleep(fmtTime(profile.data.sleep_time) || "23:00");
  }, [profile.data]);

  useEffect(() => {
    if (!blocks.data) return;
    setDrafts(
      blocks.data.map((b) => ({
        id: b.id,
        weekday: b.weekday,
        title: b.title,
        start_time: fmtTime(b.start_time),
        end_time: fmtTime(b.end_time),
        location: b.location ?? "",
        type: b.type,
        rotation: readRotation(b.rotation),
        starts_on: b.starts_on ?? null,
        ends_on: b.ends_on ?? null,
      })),
    );
  }, [blocks.data]);

  const reminders: Reminders = {
    classes: true,
    tasks: true,
    deadlines: true,
    focus: true,
    wind_down: true,
    morning: true,
    fun_facts: true,
    lead_minutes: 10,
    ...((prefs.data?.reminder_settings ?? {}) as Partial<Reminders>),
  };
  const sugg: SuggestionPrefs = {
    study: true,
    fitness: true,
    social: true,
    rest: true,
    max_per_day: 4,
    ...((prefs.data?.suggestion_preferences ?? {}) as Partial<SuggestionPrefs>),
  };

  // every field saves as soon as you leave it, so nothing is lost by switching page
  function saveBasics(patch: {
    name?: string;
    preferred_name?: string | null;
    wake_time?: string;
    sleep_time?: string;
  }) {
    const was = profile.data;
    if (!was) return;
    const changed = Object.entries(patch).some(
      ([k, v]) =>
        (k === "wake_time" || k === "sleep_time"
          ? fmtTime(was[k])
          : (was[k as "name" | "preferred_name"] ?? null)) !== v,
    );
    if (!changed) return;
    updateProfile.mutate(patch, {
      onSuccess: () => {
        if ("preferred_name" in patch || "name" in patch) {
          const n = callName({ name, preferred_name: preferred });
          if (n) toast.success(`Got it, ${n}.`);
        }
      },
    });
  }

  // each class saves the moment you leave it, so there's no Save button to forget
  function saveBlock(i: number) {
    const d = drafts[i];
    const original = d?.id ? (blocks.data ?? []).find((b) => b.id === d.id) : undefined;
    if (!d || !original) return;
    const changed =
      original.title !== d.title.trim() ||
      fmtTime(original.start_time) !== d.start_time ||
      fmtTime(original.end_time) !== d.end_time ||
      (original.location ?? "") !== d.location.trim() ||
      original.type !== d.type ||
      original.weekday !== d.weekday ||
      JSON.stringify(readRotation(original.rotation)) !== JSON.stringify(d.rotation ?? null);
    // sent only when changed, so a database without term dates yet still saves the rest
    const term = {
      ...((original.starts_on ?? null) !== (d.starts_on ?? null)
        ? { starts_on: d.starts_on ?? null }
        : {}),
      ...((original.ends_on ?? null) !== (d.ends_on ?? null) ? { ends_on: d.ends_on ?? null } : {}),
    };
    if (!changed && !Object.keys(term).length) return;
    if (d.starts_on && d.ends_on && d.ends_on < d.starts_on)
      return void toast.error(`"${d.title}" ends its term before it starts.`);
    if (!d.title.trim()) return void toast.error("This needs a name.");
    if (d.start_time >= d.end_time) return void toast.error(`"${d.title}" ends before it starts.`);
    blockM.update.mutate(
      {
        id: original.id,
        title: d.title.trim(),
        start_time: d.start_time,
        end_time: d.end_time,
        location: d.location.trim() || null,
        type: d.type,
        weekday: d.weekday,
        rotation: d.rotation ?? null,
        ...term,
      },
      { onError: (e) => toast.error(e.message) },
    );
  }

  function createBlocks(list: BlockDraft[]) {
    blockM.create.mutate(
      list.map((b) => ({
        weekday: b.weekday,
        title: b.title.trim(),
        start_time: b.start_time,
        end_time: b.end_time,
        location: b.location.trim() || null,
        type: b.type,
        rotation: b.rotation ?? null,
        locked: true,
      })),
      {
        onSuccess: () =>
          toast.success(list.length === 1 ? `Added ${list[0]!.title}.` : `Added ${list.length}.`),
        onError: (e) => toast.error(e.message),
      },
    );
  }

  // until your settings arrive, the controls would show (and save) defaults
  if (!prefs.data)
    return (
      <AppShell>
        <PageHeader eyebrow="Your setup" title="Settings" />
        <div className="mt-6">
          {prefs.error ? (
            <p role="alert" className="rounded-xl bg-rose/10 px-4 py-3 text-body-sm">
              Couldn't load your settings: {prefs.error.message}. Check your connection and refresh.
            </p>
          ) : (
            <LoadingRows label="Loading your settings" />
          )}
        </div>
      </AppShell>
    );

  return (
    <AppShell>
      <div className="space-y-6 sm:space-y-8">
        <PageHeader eyebrow="Your setup" title="Settings" />

        <div className="sticky top-[57px] z-10 -mx-4 flex items-end gap-2 border-b border-line bg-paper px-4 sm:mx-0 sm:px-0 min-[900px]:top-0">
          <nav
            aria-label="Settings sections"
            className="flex min-w-0 flex-1 gap-1 overflow-x-auto [scrollbar-width:none]"
          >
            {TABS.map((t) => (
              <Link
                key={t.key}
                to="/settings"
                search={{ tab: t.key }}
                replace
                aria-current={t.key === tab ? "page" : undefined}
                className={`-mb-px shrink-0 border-b-2 px-3 pb-2.5 pt-1 text-body-sm font-semibold transition-colors ${
                  t.key === tab
                    ? "border-ink text-ink"
                    : "border-transparent text-inksoft hover:text-ink"
                }`}
              >
                {t.label}
              </Link>
            ))}
          </nav>
          <SaveStatus />
        </div>

        {tab === "you" && <AccountAccess />}

        {tab === "you" && (
          <section className="card p-5">
            <h2 className="text-title font-bold">You and your day</h2>
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="block">
                <span className={label}>Name</span>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  onBlur={() => name.trim() && saveBasics({ name: name.trim() })}
                  className={input}
                />
              </label>
              <label className="block sm:col-span-2">
                <span className={label}>What should DayFlow call you?</span>
                <input
                  value={preferred}
                  maxLength={40}
                  onChange={(e) => setPreferred(e.target.value)}
                  onBlur={() => saveBasics({ preferred_name: preferred.trim() || null })}
                  placeholder={name.trim().split(/\s+/)[0] || "A nickname"}
                  className={input}
                />
              </label>
              <WhoYouAre />
              <PronounPicker />
              <label className="block">
                <span className={label}>Wake</span>
                <input
                  type="time"
                  value={wake}
                  onChange={(e) => {
                    setWake(e.target.value);
                    if (e.target.value) saveBasics({ wake_time: e.target.value });
                  }}
                  className={input}
                />
              </label>
              <label className="block">
                <span className={label}>Sleep</span>
                <input
                  type="time"
                  value={sleep}
                  onChange={(e) => {
                    setSleep(e.target.value);
                    if (e.target.value) saveBasics({ sleep_time: e.target.value });
                  }}
                  className={input}
                />
              </label>
              <WeekendHours wake={wake} sleep={sleep} />
              <TravelTime />
              <PlanningRhythm />
              <WeatherSetting />
            </div>
          </section>
        )}

        {tab === "you" && <LookAndModes />}
        {tab === "you" && <RewardSettings />}

        {tab === "timetable" && (
          <section className="card px-5 pb-5 pt-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-title font-bold">Your fixed week</h2>
                <p className="mt-1 text-body-sm text-inksoft">
                  Everything here is treated as unmovable. DayFlow plans around it.
                </p>
              </div>
              {drafts.some((b) => b.id) && <ShareDay />}
            </div>
            <LinkedTimetables />
            <TimetableEditor
              blocks={drafts}
              onChange={(i, patch) =>
                setDrafts((prev) => prev.map((b, idx) => (idx === i ? { ...b, ...patch } : b)))
              }
              onCommit={saveBlock}
              onRemove={(i) => {
                const target = drafts[i];
                if (!target?.id) return;
                removeWithUndo({
                  qc,
                  queryKey: "blocks",
                  id: target.id,
                  message: `Removed ${target.title}.`,
                  commit: () => blockM.remove.mutateAsync(target.id!),
                });
              }}
            />
            <AddBlockForm onAdd={createBlocks} />
            <div className="mt-4">
              <TimetableUpload
                onBlocks={(found) => {
                  const key = (b: BlockDraft) =>
                    `${b.weekday}|${b.start_time}|${b.title.trim().toLowerCase()}`;
                  const known = new Set(drafts.map(key));
                  const fresh = found.filter((b) => b.title.trim() && !known.has(key(b)));
                  if (fresh.length) createBlocks(fresh);
                  if (fresh.length < found.length)
                    toast(
                      `${found.length - fresh.length} were already in your timetable and were skipped.`,
                    );
                }}
              />
            </div>
          </section>
        )}

        {tab === "calendars" && (
          <>
            <p className="text-body-sm text-inksoft">
              New to this?{" "}
              <Link to="/connect" className="font-semibold text-ink underline">
                See how to connect, step by step
              </Link>
            </p>
            <CalendarSettings provider="google" />
            <CalendarSettings provider="outlook" />
            <CalendarFeedSettings />
            <ClassroomSettings />
            <HolidaySettings />
          </>
        )}

        {tab === "reminders" && (
          <>
            <section className="card p-5">
              <h2 className="text-title font-bold">Reminders</h2>
              <NotificationSetup />
              <SampleNotifications />
              <p className="mt-3 text-body-sm text-inksoft">
                Every day you'll get a good-morning hello when you wake up and a wind-down nudge 45
                minutes before bed. Those two are always on.
              </p>
              <div className="mt-3 space-y-2">
                {(
                  [
                    ["classes", "Before your fixed times"],
                    ["tasks", "Before things you planned"],
                    ["deadlines", "The evening before and the morning of a deadline"],
                    ["focus", "When a focus session or timed task ends"],
                    ["fun_facts", "A fun fact ten minutes after good morning"],
                  ] as const
                ).map(([key, text]) => (
                  <label key={key} className="flex items-center gap-3 text-body">
                    <input
                      type="checkbox"
                      checked={reminders[key]}
                      onChange={(e) =>
                        updatePrefs.mutate({
                          reminder_settings: { ...reminders, [key]: e.target.checked },
                        })
                      }
                      className="h-4 w-4 accent-[oklch(0.5343_0.0946_154.63)]"
                    />
                    {text}
                  </label>
                ))}
              </div>

              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="block">
                  <span className={label}>Remind me this early</span>
                  <select
                    value={reminders.lead_minutes}
                    onChange={(e) =>
                      updatePrefs.mutate({
                        reminder_settings: { ...reminders, lead_minutes: Number(e.target.value) },
                      })
                    }
                    className={input}
                  >
                    {[0, 5, 10, 15, 30, 60].map((m) => (
                      <option key={m} value={m}>
                        {m === 0
                          ? "When it starts"
                          : m === 60
                            ? "1 hour before"
                            : `${m} minutes before`}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className={label}>Quiet from</span>
                  <input
                    type="time"
                    value={fmtTime(prefs.data?.quiet_hours_start) || "22:30"}
                    onChange={(e) => updatePrefs.mutate({ quiet_hours_start: e.target.value })}
                    className={input}
                  />
                </label>
                <label className="block">
                  <span className={label}>Quiet until</span>
                  <input
                    type="time"
                    value={fmtTime(prefs.data?.quiet_hours_end) || "07:00"}
                    onChange={(e) => updatePrefs.mutate({ quiet_hours_end: e.target.value })}
                    className={input}
                  />
                </label>
              </div>
            </section>

            <section className="card p-5">
              <h2 className="text-title font-bold">Suggestions</h2>
              <p className="mt-1 text-body-sm text-inksoft">
                Turn off anything you'd rather DayFlow didn't bring up.
              </p>
              <div className="mt-3 space-y-2">
                {(
                  [
                    ["study", "Study and revision"],
                    ["fitness", "Movement and exercise"],
                    ["social", "Friends and family"],
                    ["rest", "Rest and downtime"],
                  ] as const
                ).map(([key, text]) => (
                  <label key={key} className="flex items-center gap-3 text-body">
                    <input
                      type="checkbox"
                      checked={sugg[key]}
                      onChange={(e) =>
                        updatePrefs.mutate({
                          suggestion_preferences: { ...sugg, [key]: e.target.checked },
                        })
                      }
                      className="h-4 w-4 accent-[oklch(0.5343_0.0946_154.63)]"
                    />
                    {text}
                  </label>
                ))}
              </div>
              <label className="mt-4 block max-w-xs">
                <span className={label}>At most per day</span>
                <select
                  value={sugg.max_per_day}
                  onChange={(e) =>
                    updatePrefs.mutate({
                      suggestion_preferences: { ...sugg, max_per_day: Number(e.target.value) },
                    })
                  }
                  className={input}
                >
                  {[2, 3, 4, 5, 6].map((n) => (
                    <option key={n} value={n}>
                      {n} suggestions
                    </option>
                  ))}
                </select>
              </label>
            </section>
          </>
        )}

        {tab === "wellness" && (
          <>
            <WellnessTargets />
            <ManageCategories />
          </>
        )}

        {tab === "you" && <InstallApp />}

        {tab === "you" && (
          <section className="card p-5">
            <h2 className="text-title font-bold">Account</h2>
            <p className="mt-1 text-body-sm text-inksoft">
              Redo setup walks you through your basics, fixed week and priorities again, starting
              from what you have now.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <DFButton variant="outline" size="sm" onClick={() => navigate({ to: "/onboarding" })}>
                Redo setup
              </DFButton>
              <DownloadData />
              <ResetAccount />
              <DeleteAccount />
              <PasswordButton />
              <DFButton
                variant="quiet"
                size="sm"
                onClick={async () => {
                  if (await signOut()) navigate({ to: "/auth" });
                }}
              >
                Sign out
              </DFButton>
            </div>
          </section>
        )}
      </div>
    </AppShell>
  );
}

const label = "field-label";
const input = "field w-full";

/** Shows what each kind of DayFlow notification looks like, on this device or from the server. */
/** Water, exercise and sleep start on sensible defaults; change them or add your own. */
function WellnessTargets() {
  const prefs = usePrefs();
  const wellness = useUpdateWellness();
  const targets = readWellness(prefs.data?.wellness_preferences);
  const custom = wellnessPrefs(prefs.data?.wellness_preferences).targets ?? [];
  const [adding, setAdding] = useState(false);
  const builtIn: Record<
    string,
    { field: keyof typeof WELLNESS_DEFAULTS; min: number; max: number }
  > = {
    water: { field: "water_target_ml", min: 250, max: 9000 },
    exercise: { field: "exercise_target_week", min: 1, max: 14 },
    sleep: { field: "sleep_target_hours", min: 4, max: 12 },
  };
  const changed = targets.some(
    (t) => !t.custom && t.target !== WELLNESS_DEFAULTS[builtIn[t.key]!.field],
  );

  return (
    <section id="wellness" className="scroll-mt-24 card p-5">
      <h2 className="text-title font-bold">Wellness goals</h2>
      <p className="mt-1 text-body-sm text-inksoft">
        Leave these as they are to keep the defaults, or set your own. Anything you add shows up in
        Today's quick log.
      </p>
      <ul className="mt-3 divide-y divide-line">
        {targets.map((t) => {
          const limits = builtIn[t.key];
          return (
            <li key={t.key} className="flex items-center gap-2 py-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-body font-semibold">{t.name}</p>
                <p className="text-caption text-inksoft">
                  {t.unit} {t.key === "sleep" ? "a night" : t.per === "week" ? "a week" : "a day"}
                  {limits && t.target === WELLNESS_DEFAULTS[limits.field] && " · default"}
                </p>
              </div>
              <Stepper
                label={`${t.name} target`}
                hideLabel
                value={t.target}
                step={t.step}
                min={limits?.min ?? t.step}
                max={limits?.max ?? 99999}
                onChange={(value) =>
                  limits
                    ? wellness.save({ [limits.field]: value })
                    : wellness.save({
                        targets: custom.map((c) =>
                          `target:${c.id}` === t.key ? { ...c, target: value } : c,
                        ),
                      })
                }
              />
              {t.custom ? (
                <button
                  aria-label={`Remove ${t.name}`}
                  className="grid size-8 shrink-0 place-items-center rounded-full text-inksoft hover:bg-ink/5"
                  onClick={() => {
                    wellness.save({ targets: custom.filter((c) => `target:${c.id}` !== t.key) });
                    toast(`${t.name} removed.`);
                  }}
                >
                  <X size={16} aria-hidden />
                </button>
              ) : (
                <span className="size-8 shrink-0" aria-hidden />
              )}
            </li>
          );
        })}
      </ul>

      {adding ? (
        <form
          className="mt-2 space-y-3 rounded-xl border border-line bg-paper p-3"
          onSubmit={(e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            const name = String(form.get("name")).trim();
            const target = Number(form.get("target"));
            if (!name || !(target > 0)) {
              toast.error("Give it a name and an amount.");
              return;
            }
            wellness.save({
              targets: [
                ...custom,
                {
                  id: crypto.randomUUID().replace(/-/g, "").slice(0, 10),
                  name,
                  unit: String(form.get("unit")).trim() || "times",
                  target,
                  per: form.get("per") === "week" ? "week" : "day",
                },
              ],
            });
            setAdding(false);
            toast.success(`${name} added. Log it from Today.`);
          }}
        >
          <label className="block">
            <span className={label}>What do you want to keep up?</span>
            <input name="name" required maxLength={40} placeholder="Reading" className={input} />
          </label>
          <div className="grid grid-cols-[5rem_minmax(0,1fr)_minmax(0,1fr)] gap-2">
            <label className="block">
              <span className={label}>Amount</span>
              <input
                name="target"
                type="number"
                inputMode="decimal"
                min={0.5}
                step="any"
                required
                defaultValue={20}
                className={input}
              />
            </label>
            <label className="block">
              <span className={label}>Unit</span>
              <input name="unit" maxLength={16} placeholder="pages" className={input} />
            </label>
            <label className="block">
              <span className={label}>Every</span>
              <select name="per" defaultValue="day" className={input}>
                <option value="day">Day</option>
                <option value="week">Week</option>
              </select>
            </label>
          </div>
          <div className="flex gap-2">
            <DFButton type="submit" size="sm">
              Add target
            </DFButton>
            <DFButton size="sm" variant="quiet" onClick={() => setAdding(false)}>
              Cancel
            </DFButton>
          </div>
        </form>
      ) : (
        <div className="mt-2 flex flex-wrap gap-2">
          {custom.length < 10 && (
            <DFButton size="sm" variant="outline" onClick={() => setAdding(true)}>
              <Plus size={15} aria-hidden /> Add your own target
            </DFButton>
          )}
          {changed && (
            <DFButton size="sm" variant="quiet" onClick={() => wellness.save(WELLNESS_DEFAULTS)}>
              Back to defaults
            </DFButton>
          )}
        </div>
      )}
    </section>
  );
}

function SampleNotifications() {
  const profile = useProfile();
  const blocks = useBlocks();
  const name = callName(profile.data);
  const who = name ? `, ${name}` : "";
  const cls = blocks.data?.[0];
  const samples = [
    {
      key: "morning",
      label: "Good morning",
      title: `Good morning${who}`,
      body: `Hope we have a great day ahead.${cls ? ` First up ${cls.title} at ${fmtClock(fmtTime(cls.start_time))}.` : ""}`,
    },
    {
      key: "fact",
      label: "Fun fact",
      title: "Fun fact for today",
      body: funFactFor(isoDate()),
    },
    {
      key: "class",
      label: "Fixed time starting",
      title: cls?.title ?? "Computer Networks",
      body: cls?.location ? `Starting now · ${cls.location}` : "Starting now",
    },
    {
      key: "task",
      label: "Task reminder",
      title: "Revise chapter 4",
      body: `Starts at ${fmtClock("18:00")}, in 10 min`,
    },
    {
      key: "deadline",
      label: "Deadline",
      title: "Tomorrow: Databases final",
      body: "Your exam is tomorrow.",
    },
    {
      key: "wind",
      label: "Wind down",
      title: `Time to wind down${who}`,
      body: "Screens off soon. Tomorrow starts easier.",
    },
    { key: "alarm", label: "Alarm", title: "Wake up", body: `${fmtClock("07:00")} alarm` },
  ];

  async function ready(): Promise<boolean> {
    let permission = notificationPermission();
    if (permission === "default" && !notificationBlocker())
      permission = await enableNotifications();
    if (permission === "granted") return true;
    toast.error(
      notificationBlocker() === "ios-install"
        ? "Add DayFlow to your Home Screen first, then open it from there."
        : "Notifications are off for DayFlow. Allow them in your phone or browser settings.",
    );
    return false;
  }

  return (
    <div className="mt-4 rounded-xl border border-line bg-paper p-4">
      <p className="text-body-sm font-semibold">Try sample notifications</p>
      <p className="mt-0.5 text-meta text-inksoft">Tap one to see how it looks on this device.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {samples.map((n) => (
          <DFButton
            key={n.key}
            size="sm"
            variant="quiet"
            onClick={async () => {
              haptic();
              if (!(await ready())) return;
              if (!(await showSystemNotification(n.title, n.body, `sample:${n.key}`)))
                toast.error("This device didn't show it. Check its notification settings.");
            }}
          >
            {n.label}
          </DFButton>
        ))}
      </div>
      <DFButton
        size="sm"
        variant="outline"
        className="mt-3"
        onClick={async () => {
          haptic();
          if (!(await ready())) return;
          if (!pushActive() && !(await subscribePush())) {
            toast.error("This device isn't set up to receive notifications from the server yet.");
            return;
          }
          // through the server, exactly like real reminders, so you can lock your phone first
          const at = new Date(Date.now() + 60_000).toISOString();
          const { error } = await supabase.from("notifications").insert(
            samples.map((n) => ({
              user_id: profile.data!.id,
              type: "test",
              title: n.title,
              message: n.body,
              scheduled_for: at,
            })),
          );
          toast(
            error
              ? error.message
              : "On their way. Lock your phone and they'll arrive in about a minute.",
          );
        }}
      >
        Send them all to my phone in a minute
      </DFButton>
    </div>
  );
}

/**
 * Guests keep their progress by adding an email (it's the same account, so nothing
 * moves). The email link brings them back here to choose a password.
 */
function AccountAccess() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [justSaved, setJustSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(
    () => setJustSaved(new URLSearchParams(location.search).get("account") === "saved"),
    [],
  );
  useEffect(() => {
    // the email link may have been opened in another browser, so ask the server
    if (user?.is_anonymous)
      void supabase.auth.getUser().then(({ data }) => {
        if (data.user && !data.user.is_anonymous) void supabase.auth.refreshSession();
      });
  }, [user?.is_anonymous]);
  if (!user) return null;

  if (isDeviceOnly())
    return (
      <section className="card p-5">
        <h2 className="text-title font-bold">On this device only</h2>
        <p className="mt-1 text-body-sm leading-snug text-inksoft">
          Your plan is kept in this browser and never leaves it, so it works without internet. It
          isn't backed up anywhere: clearing this browser's data removes it, and Download my data
          keeps a copy. AI planning, photo reading, sharing, calendar links and reminders on a
          locked phone need an account.
        </p>
        <DFButton
          className="mt-3"
          onClick={async () => {
            // the plan goes into whichever account is signed in next on this device
            startMove();
            await supabase.auth.signOut({ scope: "local" });
            navigate({ to: "/auth", search: { mode: "signup" } });
          }}
        >
          Move this plan into an account
        </DFButton>
        <p className="mt-2 text-meta text-inksoft">
          Create one or sign in to one you have. Everything here goes with you, and AI and sharing
          switch on.
        </p>
      </section>
    );

  if (user.is_anonymous)
    return (
      <section className="rounded-2xl border border-amber/50 bg-amber/15 p-5">
        <h2 className="text-title font-bold">You're using DayFlow as a guest</h2>
        <p className="mt-1 text-body-sm leading-snug">
          Your progress is saved on this device. Add your email to keep it safe and open it on your
          other devices too.
        </p>
        {sentTo ? (
          <p className="mt-3 text-body-sm font-semibold">
            Check {sentTo} for a link. Open it and everything you've done so far stays with your
            account.
          </p>
        ) : (
          <form
            className="mt-3 flex flex-wrap gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              const { error } = await supabase.auth.updateUser(
                { email: email.trim() },
                { emailRedirectTo: `${location.origin}/settings?account=saved` },
              );
              setBusy(false);
              if (error)
                toast.error(
                  error.code === "email_exists"
                    ? "That email already has a DayFlow account. Use a different one."
                    : error.message,
                );
              else setSentTo(email.trim());
            }}
          >
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              aria-label="Your email"
              autoComplete="email"
              className={`${input} min-w-0 flex-1`}
            />
            <DFButton type="submit" disabled={busy}>
              Save my progress
            </DFButton>
          </form>
        )}
      </section>
    );

  if (!justSaved) return null;
  return (
    <section className="card p-5">
      <h2 className="text-title font-bold">Your progress is saved</h2>
      <p className="mt-1 text-body-sm text-inksoft">
        Everything is in your account now, {user.email}. Choose a password so you can sign in with
        it anywhere.
      </p>
      <PasswordForm
        onDone={() => {
          setJustSaved(false);
          history.replaceState(null, "", location.pathname);
        }}
      />
    </section>
  );
}

function PasswordForm({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="mt-3 flex flex-wrap gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        const { error } = await supabase.auth.updateUser({ password });
        setBusy(false);
        if (error) {
          toast.error(error.message);
          return;
        }
        toast.success("Password saved.");
        onDone();
      }}
    >
      <input
        type="password"
        required
        minLength={8}
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        aria-label="New password"
        autoComplete="new-password"
        className={`${input} min-w-0 flex-1`}
      />
      <DFButton type="submit" size="sm" disabled={busy}>
        Save password
      </DFButton>
    </form>
  );
}

/** For email accounts: set or change the password without the reset email. */
function PasswordButton() {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  if (!user || user.is_anonymous || !user.email) return null;
  return open ? (
    <div className="basis-full">
      <PasswordForm onDone={() => setOpen(false)} />
    </div>
  ) : (
    <DFButton variant="quiet" size="sm" onClick={() => setOpen(true)}>
      Change password
    </DFButton>
  );
}

/** Deletes everything you've added, after you type RESET, and starts setup again. */
function ResetAccount() {
  const reset = useResetAccount();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const confirmed = typed.trim().toUpperCase() === "RESET";
  return (
    <>
      <DFButton
        variant="danger"
        size="sm"
        onClick={() => {
          setTyped("");
          setOpen(true);
        }}
      >
        Reset DayFlow
      </DFButton>
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        size="sm"
        title="Reset DayFlow and start over?"
        description="This deletes your timetable, tasks, goals, deadlines, moods, habits, focus sessions, checklists, courses, categories and alarms, and resets your settings. Your account and name stay. This can't be undone."
      >
        <label className="field-label">
          Type RESET to confirm
          <input
            value={typed}
            autoCapitalize="characters"
            autoComplete="off"
            onChange={(e) => setTyped(e.target.value)}
            className={`${input} mt-1.5`}
          />
        </label>
        <div className="mt-5 flex flex-wrap gap-2">
          <DFButton
            variant="destructive"
            className="flex-1"
            disabled={!confirmed || reset.isPending}
            onClick={() =>
              reset.mutate(undefined, {
                onSuccess: () => {
                  toast.success("DayFlow is reset. Let's set it up again.");
                  navigate({ to: "/onboarding", replace: true });
                },
                onError: (e) => toast.error(e.message),
              })
            }
          >
            {reset.isPending ? "Resetting…" : "Delete everything"}
          </DFButton>
          <DFButton variant="quiet" onClick={() => setOpen(false)}>
            Cancel
          </DFButton>
        </div>
      </Sheet>
    </>
  );
}

/** Deletes the account and everything in it, after typing DELETE. */
function DeleteAccount() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const confirmed = typed.trim().toUpperCase() === "DELETE";
  return (
    <>
      <DFButton
        variant="danger"
        size="sm"
        onClick={() => {
          setTyped("");
          setOpen(true);
        }}
      >
        Delete my account
      </DFButton>
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        size="sm"
        title="Delete your account for good?"
        description="This deletes your account and everything in it: your timetable, tasks, goals, journal and its photos, money, meals, fitness and settings. You can download your data first. This can't be undone."
      >
        <label className="field-label">
          Type DELETE to confirm
          <input
            value={typed}
            autoCapitalize="characters"
            autoComplete="off"
            onChange={(e) => setTyped(e.target.value)}
            className={`${input} mt-1.5`}
          />
        </label>
        <div className="mt-5 flex flex-wrap gap-2">
          <DFButton
            variant="destructive"
            className="flex-1"
            disabled={!confirmed || busy}
            onClick={async () => {
              setBusy(true);
              try {
                const { data } = await supabase.auth.getSession();
                // a device-only plan has no account: erasing this browser's copy is everything
                const local = isDeviceOnly();
                if (local) eraseDeviceData();
                else await deleteAccount();
                // a guest's saved way back in goes too, so it can't be reopened
                if (data.session?.user.is_anonymous) forgetGuest();
                await supabase.auth.signOut({ scope: "local" });
                qc.clear();
                toast.success(
                  local
                    ? "Everything DayFlow kept on this device has been erased."
                    : "Your account and everything in it has been deleted.",
                );
                navigate({ to: "/", replace: true });
              } catch (e) {
                toast.error(e instanceof Error ? e.message : "That didn't work. Try again.");
                setBusy(false);
              }
            }}
          >
            {busy ? "Deleting…" : "Delete my account"}
          </DFButton>
          <DFButton variant="quiet" onClick={() => setOpen(false)}>
            Cancel
          </DFButton>
        </div>
      </Sheet>
    </>
  );
}

const CALENDARS = {
  google: {
    name: "Google Calendar",
    key: "calendar",
    placeholder: "https://calendar.google.com/calendar/ical/...",
    field: "Secret address in iCal format",
    bad: "Paste the secret address in iCal format. It starts with https://calendar.google.com/calendar/ical/",
    steps: CALENDAR_STEPS.google,
  },
  outlook: {
    name: "Outlook Calendar",
    key: "outlook",
    placeholder: "https://outlook.office365.com/owa/calendar/.../calendar.ics",
    field: "Outlook ICS link",
    bad: "Paste the ICS link Outlook gives you when you publish a calendar. It starts with https://outlook.",
    steps: CALENDAR_STEPS.outlook,
  },
} as const;

/** Each person connects their own Google or Outlook calendar with its private iCal address. */
function CalendarSettings({ provider }: { provider: CalendarProvider }) {
  const { ui } = useUi();
  const update = useUpdateUi();
  const [link, setLink] = useState("");
  const [checking, setChecking] = useState(false);
  const meta = CALENDARS[provider];
  const cal = ui[meta.key];
  const save = (value: ConnectedCalendar | null) => update.save({ [meta.key]: value });

  async function connect() {
    const url = icalUrl(link, provider);
    if (!url) {
      toast.error(meta.bad);
      return;
    }
    setChecking(true);
    try {
      const today = isoDate();
      const res = await readCalendar({ data: { url, from: today, to: addDays(today, 14) } });
      save({ url, name: res.name, enabled: true });
      setLink("");
      const n = res.events.length;
      toast.success(
        `Connected${res.name ? ` ${res.name}` : ""}. ${n} event${n === 1 ? "" : "s"} in the next two weeks.`,
      );
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setChecking(false);
    }
  }

  return (
    <section id={`${provider}-calendar`} className="scroll-mt-24 card p-5">
      <h2 className="text-title font-bold">{meta.name}</h2>
      {cal ? (
        <>
          <p className="mt-1 text-body-sm text-inksoft">
            Connected{cal.name ? `: ${cal.name}` : ""}. DayFlow only reads it, shows your events on
            Today and This week, and keeps suggestions out of their way.
          </p>
          <label className="mt-3 flex items-center gap-3 text-body">
            <input
              type="checkbox"
              checked={cal.enabled}
              onChange={(e) => save({ ...cal, enabled: e.target.checked })}
              className="h-4 w-4 accent-[var(--olive)]"
            />
            Include my {meta.name} in DayFlow
          </label>
          <DFButton
            size="sm"
            variant="danger"
            className="mt-4"
            onClick={() => {
              save(null);
              toast(`${meta.name} disconnected.`);
            }}
          >
            Disconnect
          </DFButton>
        </>
      ) : (
        <>
          <p className="mt-1 text-body-sm text-inksoft">
            See your {meta.name} events alongside your plan, and let DayFlow schedule around them.
            Only you can see them.
          </p>
          <ol className="mt-3 list-decimal space-y-1 pl-5 text-body-sm">
            {meta.steps.map((step, i) => (
              <li key={i}>{step}</li>
            ))}
          </ol>
          <div className="mt-3 flex flex-wrap gap-2">
            <input
              value={link}
              onChange={(e) => setLink(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && connect()}
              placeholder={meta.placeholder}
              aria-label={meta.field}
              className={`${input} min-w-[220px] flex-1`}
            />
            <DFButton disabled={!link.trim() || checking} onClick={connect}>
              {checking ? "Checking…" : "Connect"}
            </DFButton>
          </div>
          <p className="mt-2 text-caption text-inksoft">
            <Link
              to="/connect"
              search={{ service: provider }}
              className="font-semibold text-ink underline"
            >
              Stuck? See how to connect.
            </Link>{" "}
            Keep that address private: anyone who has it can see your calendar.
            {provider === "outlook" &&
              " Some work and school accounts don't allow publishing; ask your IT team if the option is missing."}
          </p>
        </>
      )}
    </section>
  );
}

/** Classroom assignments come in from a screenshot, so this just points to where that happens. */
function ClassroomSettings() {
  return (
    <section id="google-classroom" className="scroll-mt-24 card p-5">
      <h2 className="text-title font-bold">Google Classroom</h2>
      <p className="mt-1 text-body-sm text-inksoft">
        Screenshot your Classroom to-do list and DayFlow turns the assignments into deadlines, with
        reminders the evening before and the morning they're due.
      </p>
      <Link
        to="/deadlines"
        hash="classroom"
        className="mt-3 inline-flex h-9 items-center rounded-full border border-ink/25 px-4 text-body-sm font-semibold"
      >
        Add from Classroom
      </Link>
      <Link
        to="/connect"
        search={{ service: "classroom" }}
        className="ml-3 text-body-sm font-semibold underline"
      >
        How it works
      </Link>
    </section>
  );
}

/** Government holidays and festivals for the country they're in, detected from the device. */
function HolidaySettings() {
  const { ui } = useUi();
  const update = useUpdateUi();
  const today = isoDate();
  const upcoming = useHolidays(today, addDays(today, 60));
  const [detected, setDetected] = useState<string | null>(null);
  useEffect(() => setDetected(detectCountry()), []);
  const countries = useMemo(
    () =>
      HOLIDAY_COUNTRIES.map((c) => ({ code: c, name: countryName(c) })).sort((a, b) =>
        a.name.localeCompare(b.name),
      ),
    [],
  );
  const festivals = ui.holidays?.festivals ?? true;
  const country = ui.holidays?.country ?? detected ?? "off";
  // built from the latest saved values, not this screen's last render
  const save = (patch: { country?: string; festivals?: boolean }) =>
    update.save((ui) => ({
      holidays: {
        country: ui.holidays?.country ?? detected ?? "off",
        festivals: ui.holidays?.festivals ?? true,
        ...patch,
      },
    }));

  return (
    <section className="card p-5">
      <h2 className="text-title font-bold">Holidays and festivals</h2>
      <p className="mt-1 text-body-sm text-inksoft">
        Government holidays and festivals for where you are, on Today, This week and the month
        calendar.
      </p>
      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="block">
          <span className={label}>Country</span>
          <select
            value={country}
            onChange={(e) => save({ country: e.target.value })}
            className={input}
          >
            <option value="off">Don't show holidays</option>
            {countries.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
                {c.code === detected ? " (where you are)" : ""}
              </option>
            ))}
          </select>
        </label>
      </div>
      {country !== "off" && (
        <>
          <label className="mt-3 flex items-center gap-3 text-body">
            <input
              type="checkbox"
              checked={festivals}
              onChange={(e) => save({ festivals: e.target.checked })}
              className="h-4 w-4 accent-[var(--olive)]"
            />
            Include festivals and observances, not just public holidays
          </label>
          <div className="mt-3 text-body-sm">
            {upcoming.isLoading ? (
              <p className="text-inksoft">Looking up holidays…</p>
            ) : upcoming.error ? (
              <p className="text-rose">
                Couldn't load holidays for {countryName(country)}. {upcoming.error.message}
              </p>
            ) : upcoming.holidays.length ? (
              <>
                <p className={label}>Coming up</p>
                <ul className="space-y-1">
                  {upcoming.holidays.slice(0, 4).map((h) => (
                    <li key={h.id}>
                      <span className="font-semibold">{h.title}</span>
                      <span className="text-inksoft">
                        {" "}
                        · {longDate(h.date)} ·{" "}
                        {h.kind === "public" ? "public holiday" : "festival or observance"}
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="text-inksoft">No holidays in the next two months.</p>
            )}
          </div>
        </>
      )}
    </section>
  );
}

function LookAndModes() {
  const { ui } = useUi();
  const update = useUpdateUi();
  const themes = THEMES.map((t) => (
    <option key={t.key} value={t.key}>
      {t.label}
    </option>
  ));
  return (
    <section className="card p-5">
      <h2 className="text-title font-bold">Look and modes</h2>
      <p className="mt-1 text-body-sm text-inksoft">
        A mode shows only what matters for it. Themes can follow the time of day, the mode you're
        in, or a running focus session.
      </p>
      <p className={`${label} mt-4`}>Mode</p>
      <ModeSwitcher />
      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <label className="block">
          <span className={label}>Theme</span>
          <select
            value={ui.theme}
            onChange={(e) => update.save({ theme: e.target.value as UiPrefs["theme"] })}
            className={input}
          >
            {themes}
            <option value="auto">Automatic: dark at night</option>
          </select>
        </label>
        {ui.theme === "auto" && (
          <>
            <label className="block">
              <span className={label}>Dark from</span>
              <input
                type="time"
                value={ui.darkFrom}
                onChange={(e) => e.target.value && update.save({ darkFrom: e.target.value })}
                className={input}
              />
            </label>
            <label className="block">
              <span className={label}>Until</span>
              <input
                type="time"
                value={ui.darkUntil}
                onChange={(e) => e.target.value && update.save({ darkUntil: e.target.value })}
                className={input}
              />
            </label>
          </>
        )}
      </div>
      <details className="mt-5 rounded-xl border border-line px-4 py-3">
        <summary className="cursor-pointer list-none text-body-sm font-semibold [&::-webkit-details-marker]:hidden">
          More theme options
          <span className="block text-meta font-normal text-inksoft">
            Per mode and during a focus session
          </span>
        </summary>
        <p className={`${label} mt-4`}>Theme for each mode</p>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {MODES.map((m) => (
            <label key={m.key} className="flex items-center gap-3 text-body-sm">
              <span className="w-24 shrink-0">{m.label}</span>
              <select
                aria-label={`Theme in ${m.label} mode`}
                value={ui.modeThemes[m.key] ?? ""}
                onChange={(e) => {
                  const next = { ...ui.modeThemes };
                  if (e.target.value) next[m.key] = e.target.value as ThemeName;
                  else delete next[m.key];
                  update.save({ modeThemes: next });
                }}
                className={input}
              >
                <option value="">Main theme</option>
                {themes}
              </select>
            </label>
          ))}
        </div>
        <label className="mt-4 block max-w-xs">
          <span className={label}>During a focus session</span>
          <select
            value={ui.focusTheme ?? ""}
            onChange={(e) =>
              update.save({ focusTheme: (e.target.value || null) as ThemeName | null })
            }
            className={input}
          >
            <option value="">No change</option>
            {themes}
          </select>
        </label>
        <DFButton
          size="sm"
          variant="quiet"
          className="mt-4 whitespace-normal text-left"
          onClick={() =>
            update.save({ modeThemes: { ...ui.modeThemes, study: "calm", builder: "contrast" } })
          }
        >
          Calm for studying, high contrast for coding
        </DFButton>
      </details>
    </section>
  );
}

/** Gets this device to the point where reminders actually arrive, one clear step at a time. */
function NotificationSetup() {
  const [permission, setPermission] = useState<NotifyPermission>("default");
  const [blocker, setBlocker] = useState<ReturnType<typeof notificationBlocker>>(null);
  const [push, setPush] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setPermission(notificationPermission());
    setBlocker(notificationBlocker());
    setPush(pushActive());
  }, []);

  async function turnOn() {
    setBusy(true);
    const result = await enableNotifications();
    setPermission(result);
    setPush(pushActive());
    setBusy(false);
    if (result === "granted" && !pushActive())
      toast("Notifications are on while DayFlow is open. Phone delivery isn't ready yet.");
  }

  async function connect() {
    setBusy(true);
    const ok = await subscribePush();
    setPush(ok);
    setBusy(false);
    toast(
      ok
        ? "Connected. Reminders will reach this device even when DayFlow is closed."
        : "Couldn't connect yet. Try again in a minute.",
    );
  }

  async function test() {
    // a real system notification right away, so you can see they work on this device
    const shown = await showSystemNotification(
      "Reminders are working",
      "This is how DayFlow will nudge you.",
      "test",
    );
    if (!shown) {
      toast.error(
        "This device didn't show it. Check notifications are allowed for your browser in your computer's or phone's settings.",
      );
      return;
    }
    if (!pushActive()) {
      toast(
        "Sent. If nothing popped up, check your computer's or phone's notification settings (and Do Not Disturb) for your browser.",
      );
      return;
    }
    // and one through the server, which is what reaches you when DayFlow is closed
    const { error } = await supabase.from("notifications").insert({
      user_id: await currentUserId(),
      type: "test",
      title: "Delivered from the server",
      message: "Reminders will reach you like this even when DayFlow is closed.",
      scheduled_for: new Date().toISOString(),
    });
    toast(
      error
        ? error.message
        : "Sent. A second one from the server should arrive within a minute. Try closing DayFlow.",
    );
  }

  const [title, detail] =
    blocker === "framed"
      ? [
          "Open DayFlow in its own tab to turn notifications on.",
          "Browsers don't allow notifications inside the Lovable editor preview.",
        ]
      : blocker === "ios-install"
        ? [
            "On iPhone, add DayFlow to your Home Screen first.",
            "In Safari, tap the Share button, choose Add to Home Screen, then open DayFlow from your Home Screen and come back here. iPhones only allow notifications from apps on the Home Screen.",
          ]
        : permission === "unsupported"
          ? [
              "This browser can't show notifications.",
              "Try Chrome, Edge or Firefox, or DayFlow from your phone's Home Screen.",
            ]
          : permission === "denied"
            ? [
                "Notifications are blocked for DayFlow.",
                "Allow them in your browser or phone settings for this site, then come back here.",
              ]
            : permission === "default"
              ? [
                  "Get reminders as phone or desktop notifications.",
                  "Before fixed times, planned tasks, deadlines and bedtime, even when DayFlow is closed.",
                ]
              : push
                ? [
                    "Notifications are on for this device.",
                    "Reminders arrive even when DayFlow is closed. While it's on screen, they show as a small banner.",
                  ]
                : [
                    "Notifications are on while DayFlow is open.",
                    "Connect this device so reminders also arrive when DayFlow is closed.",
                  ];

  return (
    <div className="mt-3 rounded-xl border border-line bg-paper p-3">
      <p className="text-body-sm font-semibold">{title}</p>
      <p className="mt-1 text-meta text-inksoft">{detail}</p>
      {!blocker && permission !== "unsupported" && permission !== "denied" && (
        <div className="mt-2 flex flex-wrap gap-2">
          {permission === "default" && (
            <DFButton size="sm" disabled={busy} onClick={turnOn}>
              Turn on notifications
            </DFButton>
          )}
          {permission === "granted" && !push && (
            <DFButton size="sm" disabled={busy} onClick={connect}>
              Connect this device
            </DFButton>
          )}
          {permission === "granted" && (
            <DFButton size="sm" variant="quiet" onClick={test}>
              Send a test
            </DFButton>
          )}
        </div>
      )}
    </div>
  );
}

/** "Saving…" while any change is on its way, then "Saved ✓" for a moment. */
function SaveStatus() {
  const busy = useIsMutating() > 0;
  const [shown, setShown] = useState<"saving" | "saved" | null>(null);
  useEffect(() => {
    if (busy) return setShown("saving");
    setShown((was) => (was ? "saved" : null));
    const id = setTimeout(() => setShown(null), 1800);
    return () => clearTimeout(id);
  }, [busy]);
  return (
    <span aria-live="polite" className="shrink-0 pb-2.5 text-meta font-semibold text-olive">
      {shown === "saving" ? "Saving…" : shown === "saved" ? "Saved ✓" : ""}
    </span>
  );
}

/** A private link that puts the DayFlow plan into Google Calendar, Outlook or Apple Calendar. */
function CalendarFeedSettings() {
  const qc = useQueryClient();
  const feed = useQuery({
    queryKey: ["calendar-feed"],
    queryFn: async () => {
      const { data, error } = await supabase.from("calendar_feeds").select("token").maybeSingle();
      if (error) throw dbError(error);
      return data?.token ?? null;
    },
  });
  const [busy, setBusy] = useState(false);
  const url = feed.data ? `${location.origin}/api/calendar/${feed.data}.ics` : "";

  async function change(make: boolean) {
    setBusy(true);
    try {
      const uid = await currentUserId();
      const del = await supabase.from("calendar_feeds").delete().eq("user_id", uid);
      if (del.error) throw dbError(del.error);
      if (make) {
        const ins = await supabase.from("calendar_feeds").insert({ user_id: uid });
        if (ins.error) throw dbError(ins.error);
      }
      await qc.invalidateQueries({ queryKey: ["calendar-feed"] });
      toast.success(
        make ? "Your private link is ready." : "The link is off. Calendars using it stop updating.",
      );
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card p-5">
      <h2 className="text-title font-bold">See DayFlow in your calendar</h2>
      <p className="mt-1 text-body-sm text-inksoft">
        A private link that shows your plan, your classes and shifts, deadlines and birthdays in
        Google Calendar, Outlook or Apple Calendar. It updates by itself, and only reads from
        DayFlow.
      </p>
      {feed.isLoading ? null : !feed.data ? (
        <DFButton className="mt-3" size="sm" disabled={busy} onClick={() => change(true)}>
          Create my private link
        </DFButton>
      ) : (
        <>
          <div className="mt-3 flex gap-2">
            <input
              readOnly
              value={url}
              aria-label="Your private calendar link"
              className={`${input} text-meta`}
              onFocus={(e) => e.target.select()}
            />
            <DFButton
              size="sm"
              className="h-11"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(url);
                  toast.success("Copied.");
                } catch {
                  toast("Select the link and copy it.");
                }
              }}
            >
              Copy
            </DFButton>
          </div>
          <ul className="mt-3 space-y-1 text-body-sm">
            <li>
              <b>Google Calendar</b> on a computer: Other calendars, +, From URL, then paste.
            </li>
            <li>
              <b>Outlook</b>: Add calendar, Subscribe from web, then paste.
            </li>
            <li>
              <b>Apple Calendar</b>:{" "}
              <a href={url.replace(/^https?:/, "webcal:")} className="underline">
                open it here
              </a>
              .
            </li>
          </ul>
          <p className="mt-2 text-meta text-inksoft">
            Keep it private: anyone with the link can see your plan. Google can take a few hours to
            show changes.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <DFButton size="sm" variant="quiet" disabled={busy} onClick={() => change(true)}>
              Make a new link
            </DFButton>
            <DFButton size="sm" variant="quiet" disabled={busy} onClick={() => change(false)}>
              Turn it off
            </DFButton>
          </div>
        </>
      )}
    </section>
  );
}

/** Install DayFlow as an app: one tap where the browser allows it, steps on iPhone. */
function InstallApp() {
  const { canInstall, install } = useInstall();
  const [ios, setIos] = useState(false);
  useEffect(() => setIos(needsIosInstall()), []);
  if (!canInstall && !ios) return null;
  return (
    <section className="card p-5">
      <h2 className="text-title font-bold">Install the app</h2>
      <p className="mt-1 text-body-sm text-inksoft">
        DayFlow then opens from your home screen like any other app, and reminders arrive more
        reliably.
      </p>
      {canInstall ? (
        <DFButton
          className="mt-3"
          size="sm"
          onClick={async () => {
            if (await install()) toast.success("Installed. Find DayFlow on your home screen.");
          }}
        >
          Install DayFlow
        </DFButton>
      ) : (
        <p className="mt-2 text-body-sm">
          In Safari, tap the Share button, then Add to Home Screen.
        </p>
      )}
    </section>
  );
}

const EXPORT_TABLES = [
  "profiles",
  "user_preferences",
  "timetable_blocks",
  "tasks",
  "task_series",
  "goals",
  "exams_deadlines",
  "checklists",
  "checklist_runs",
  "courses",
  "mood_entries",
  "habit_logs",
  "focus_sessions",
  "custom_categories",
  "journal_entries",
  "special_dates",
  "someday_items",
  "meals",
  "food_logs",
  "workouts",
  "expenses",
  "bills",
  "life_goals",
  "reviews",
  "achievements",
  "trash",
  "shared_days",
  "shared_timetables",
] as const;

/** Everything DayFlow holds for you, as one file you keep. */
function DownloadData() {
  const [busy, setBusy] = useState(false);
  return (
    <DFButton
      variant="quiet"
      size="sm"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          const out: Record<string, unknown> = { exported_at: new Date().toISOString() };
          for (const table of EXPORT_TABLES) {
            const { data, error } = await supabase.from(table as "tasks").select("*");
            if (error && missingTable(error)) continue;
            if (error) throw dbError(error);
            out[table] = data;
          }
          const href = URL.createObjectURL(
            new Blob([JSON.stringify(out, null, 2)], { type: "application/json" }),
          );
          const a = Object.assign(document.createElement("a"), {
            href,
            download: `dayflow-${isoDate()}.json`,
          });
          a.click();
          setTimeout(() => URL.revokeObjectURL(href), 1000);
          toast.success("Your data is downloading.");
        } catch (e) {
          toast.error((e as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      {busy ? "Preparing…" : "Download my data"}
    </DFButton>
  );
}

/** Optional, and only ever what they pick: DayFlow never guesses from a name. */
/** Travel time is kept free before the first class or work block and after the last. */
function TravelTime() {
  const { ui } = useUi();
  const updateUi = useUpdateUi();
  return (
    <label className="block">
      <span className={label}>Travel to classes or work</span>
      <select
        value={ui.commute}
        onChange={(e) => updateUi.save({ commute: Number(e.target.value) })}
        className={input}
      >
        {[0, 10, 15, 20, 30, 45, 60, 90].map((m) => (
          <option key={m} value={m}>
            {m === 0
              ? "None"
              : m === 60
                ? "1 hour each way"
                : m === 90
                  ? "1h 30m each way"
                  : `${m} min each way`}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Breathing room around fixed things, and when deep work or only light jobs fit. */
function PlanningRhythm() {
  const { ui } = useUi();
  const updateUi = useUpdateUi();
  const zones = [
    ...new Set([
      deviceZone(),
      ...(ui.homeZone ? [ui.homeZone] : []),
      ...((Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.(
        "timeZone",
      ) ?? []),
    ]),
  ].sort();
  return (
    <>
      <label className="block">
        <span className={label}>Breathing room around classes and meetings</span>
        <select
          value={ui.buffer}
          onChange={(e) => updateUi.save({ buffer: Number(e.target.value) })}
          className={input}
        >
          {[0, 5, 10, 15, 20, 30].map((m) => (
            <option key={m} value={m}>
              {m === 0 ? "None" : `${m} min before and after`}
            </option>
          ))}
        </select>
      </label>
      <fieldset className="block">
        <legend className={label}>Best hours for deep work</legend>
        <div className="flex items-center gap-2">
          <input
            type="time"
            aria-label="Deep work from"
            defaultValue={ui.focusHours?.from ?? ""}
            onBlur={(e) => {
              const to = ui.focusHours?.to ?? "12:00";
              updateUi.save({
                focusHours:
                  e.target.value && e.target.value < to ? { from: e.target.value, to } : null,
              });
            }}
            className={input}
          />
          <span className="text-meta text-inksoft">to</span>
          <input
            type="time"
            aria-label="Deep work until"
            defaultValue={ui.focusHours?.to ?? ""}
            onBlur={(e) => {
              const from = ui.focusHours?.from ?? "09:00";
              updateUi.save({
                focusHours:
                  e.target.value && from < e.target.value ? { from, to: e.target.value } : null,
              });
            }}
            className={input}
          />
        </div>
        <p className="mt-1 text-caption text-inksoft">
          Study and work get planned here first. Leave empty to plan them in any free time.
        </p>
      </fieldset>
      <label className="block">
        <span className={label}>Your fixed week's time zone</span>
        <select
          value={ui.homeZone ?? deviceZone()}
          onChange={(e) => updateUi.save({ homeZone: e.target.value })}
          className={input}
        >
          {zones.map((z) => (
            <option key={z} value={z}>
              {z.replace(/_/g, " ")}
              {z === deviceZone() ? " (this device)" : ""}
            </option>
          ))}
        </select>
        <span className="mt-1 block text-caption text-inksoft">
          When you travel, your classes and other fixed times move to local time on Today, Week and
          Month, and so do their reminders.
        </span>
      </label>
      <label className="block">
        <span className={label}>Only light jobs after</span>
        <input
          type="time"
          defaultValue={ui.lightFrom ?? ""}
          onBlur={(e) => updateUi.save({ lightFrom: e.target.value || null })}
          className={input}
        />
      </label>
    </>
  );
}

/** Weather on Today: asks for the location once and keeps it to about a kilometre. */
function WeatherSetting() {
  const { ui } = useUi();
  const updateUi = useUpdateUi();
  const turnOn = () => {
    if (!("geolocation" in navigator)) {
      toast.error("This device can't share its location.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (p) => {
        const round = (n: number) => Math.round(n * 100) / 100;
        updateUi.save({
          weather: { lat: round(p.coords.latitude), lon: round(p.coords.longitude) },
        });
        toast.success("Weather is on. It shows under the greeting on Today.");
      },
      () => toast.error("DayFlow couldn't get your location, so the weather stays off."),
      { maximumAge: 60 * 60_000, timeout: 15_000 },
    );
  };
  return (
    <label className="flex items-center gap-3 text-body sm:col-span-3">
      <input
        type="checkbox"
        checked={!!ui.weather}
        onChange={(e) => (e.target.checked ? turnOn() : updateUi.save({ weather: null }))}
        className="size-4 accent-[var(--olive)]"
      />
      Show the weather on Today, with a heads-up when rain lines up with outdoor plans
    </label>
  );
}

/** What they do (only students see Academics, marks and grades) and, if they like, gender. */
function WhoYouAre() {
  const profile = useProfile();
  const updateProfile = useUpdateProfile();
  const { ui } = useUi();
  const updateUi = useUpdateUi();
  const who = ui.who ?? (profile.data?.role === "student" ? "student" : "professional");
  return (
    <>
      <label className="block">
        <span className={label}>You are a</span>
        <select
          value={who}
          onChange={(e) => {
            const next = e.target.value as Who;
            updateUi.save({ who: next });
            const role = next === "student" ? "student" : "professional";
            if (profile.data && profile.data.role !== role) updateProfile.mutate({ role });
          }}
          className={input}
        >
          {WHO.map((w) => (
            <option key={w.key} value={w.key}>
              {w.label}
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className={label}>Gender</span>
        <select
          value={ui.gender ?? "unsaid"}
          onChange={(e) => updateUi.save({ gender: e.target.value as Gender })}
          className={input}
        >
          {GENDERS.map((g) => (
            <option key={g.key} value={g.key}>
              {g.label}
            </option>
          ))}
        </select>
      </label>
    </>
  );
}

function PronounPicker() {
  const { ui } = useUi();
  const updateUi = useUpdateUi();
  return (
    <label className="block">
      <span className={label}>How should DayFlow refer to you?</span>
      <select
        value={ui.pronouns ?? ""}
        onChange={(e) =>
          updateUi.save({ pronouns: (e.target.value || null) as typeof ui.pronouns })
        }
        className={input}
      >
        <option value="">Rather not say</option>
        <option value="he">He / him</option>
        <option value="she">She / her</option>
        <option value="they">They / them</option>
      </select>
    </label>
  );
}

/** Later mornings and nights on Saturday and Sunday, if they're different from the week. */
function WeekendHours({ wake, sleep }: { wake: string; sleep: string }) {
  const { ui } = useUi();
  const updateUi = useUpdateUi();
  const hours = ui.weekendHours;
  return (
    <div className="sm:col-span-2">
      <label className="flex items-center gap-2 text-body-sm font-semibold">
        <input
          type="checkbox"
          checked={!!hours}
          onChange={(e) =>
            updateUi.save({ weekendHours: e.target.checked ? { wake, sleep } : null })
          }
          className="size-4 accent-[var(--olive)]"
        />
        Different hours on weekends
      </label>
      {hours && (
        <div className="mt-2 grid grid-cols-2 gap-3">
          <label className="block">
            <span className="field-label">Weekend wake</span>
            <input
              type="time"
              value={hours.wake}
              onChange={(e) =>
                e.target.value &&
                updateUi.save({ weekendHours: { ...hours, wake: e.target.value } })
              }
              className="field w-full"
            />
          </label>
          <label className="block">
            <span className="field-label">Weekend sleep</span>
            <input
              type="time"
              value={hours.sleep}
              onChange={(e) =>
                e.target.value &&
                updateUi.save({ weekendHours: { ...hours, sleep: e.target.value } })
              }
              className="field w-full"
            />
          </label>
        </div>
      )}
    </div>
  );
}

/** Timetables someone shared that this person added: bring in their changes, or let go. */
function LinkedTimetables() {
  const { ui } = useUi();
  const updateUi = useUpdateUi();
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  if (!ui.linkedTimetables.length) return null;
  const update = async (token: string, keys: string[]) => {
    setBusy(token);
    try {
      const r = await followShared(token, keys);
      if (!r) {
        toast.error("That timetable isn't shared any more. Your classes from it stay as they are.");
        return;
      }
      updateUi.save((cur) => ({
        linkedTimetables: cur.linkedTimetables.map((x) =>
          x.token === token ? { ...x, name: r.name, keys: r.keys } : x,
        ),
      }));
      await qc.invalidateQueries({ queryKey: ["blocks"] });
      toast.success(
        r.added || r.removed
          ? `Updated from ${r.name}'s timetable: ${r.added} added, ${r.removed} taken out.`
          : `Already up to date with ${r.name}'s timetable.`,
      );
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  return (
    <ul className="mt-3 space-y-1.5" aria-label="Timetables shared with you">
      {ui.linkedTimetables.map((t) => (
        <li
          key={t.token}
          className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-ink/4 px-3 py-2 text-body-sm"
        >
          <span className="mr-auto">
            From <span className="font-semibold">{t.name}</span>'s shared timetable
          </span>
          <button
            type="button"
            disabled={busy === t.token}
            onClick={() => void update(t.token, t.keys)}
            className="font-semibold underline"
          >
            {busy === t.token ? "Updating…" : "Update"}
          </button>
          <button
            type="button"
            onClick={() =>
              updateUi.save((cur) => ({
                linkedTimetables: cur.linkedTimetables.filter((x) => x.token !== t.token),
              }))
            }
            className="text-inksoft underline"
          >
            Stop following
          </button>
        </li>
      ))}
    </ul>
  );
}
