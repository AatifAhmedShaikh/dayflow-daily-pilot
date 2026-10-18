// Run with: bun scripts/check-planner.ts
import assert from "node:assert/strict";
import type { Block, Goal, Habit, Mood, Prefs, Task } from "@/lib/api";
import { computeBalance, balanceInsights } from "@/lib/balance";
import { analyzeMood } from "@/lib/mood";
import { planReminders } from "@/lib/notifications";
import { normalizeBlocks, normalizeTopics } from "@/lib/ocr-parse";
import { stepValue } from "@/lib/planner-rules";
import {
  blocksForDate,
  buildTimeline,
  currentAndNext,
  freeGaps,
  generateSuggestions,
  nextFreeSlot,
  planStudySessions,
} from "@/lib/scheduler";
import { acceptAiSuggestions } from "@/lib/ai-validate";
import { callName, cheer, daySummary, greetingLine } from "@/lib/personal";
import { b64url, encryptPayload, generateVapidKeys, vapidHeader } from "@/lib/webpush.server";
import { addDays, parseClock, toMinutes, weekdayOf } from "@/lib/time";

const MON = "2026-10-19";
const block = (weekday: number, start: string, end: string, title = "Class"): Block => ({
  id: `${weekday}-${start}`,
  user_id: "u",
  weekday,
  title,
  start_time: `${start}:00`,
  end_time: `${end}:00`,
  location: null,
  type: "class",
  locked: true,
  created_at: "",
  updated_at: "",
});
const task = (
  date: string,
  start: string | null,
  end: string | null,
  extra: Partial<Task> = {},
): Task => ({
  id: `${date}-${start}-${Math.random()}`,
  user_id: "u",
  title: "Task",
  description: null,
  date,
  start_time: start,
  end_time: end,
  category: "study",
  category_key: "study",
  status: "planned",
  source: "manual",
  priority: 2,
  created_at: "",
  updated_at: "",
  started_at: null,
  resumed_at: null,
  elapsed_seconds: 0,
  completed_at: null,
  deadline_id: null,
  remind_before: null,
  ...extra,
});

/* free time only counts that day's classes */
assert.equal(weekdayOf(MON), 1);
const blocks = [block(1, "09:00", "12:00"), block(2, "13:00", "17:00")];
const monGaps = freeGaps(blocksForDate(blocks, MON), [], "08:00", "22:00");
assert.deepEqual(
  monGaps.map((g) => [g.start, g.end]),
  [
    [480, 540],
    [720, 1320],
  ],
);
assert.equal(
  freeGaps(blocksForDate(blocks, MON), [], "08:00", "22:00", 25, { after: 15 * 60 })[0]!.start,
  900,
);
const slot = nextFreeSlot(blocksForDate(blocks, MON), [], "08:00", "22:00", 60, 8 * 60);
assert.deepEqual(slot, { start: "12:05", end: "13:05" });

/* a suggestion splits the free time around it instead of hiding the whole gap */
const withSuggestion = buildTimeline(
  blocksForDate(blocks, MON),
  [],
  [
    {
      id: "s",
      user_id: "u",
      date: MON,
      title: "Walk",
      description: null,
      category: "rest",
      category_key: "rest",
      start_time: "20:00:00",
      end_time: "20:45:00",
      reason: "",
      status: "pending",
      rule_key: "x",
      created_at: "",
    },
  ],
  "08:00",
  "22:00",
);
assert.deepEqual(
  withSuggestion.filter((e) => e.kind === "free").map((e) => [e.start, e.end]),
  [
    [480, 540],
    [720, 1200],
    [1245, 1320],
  ],
);

/* a finished task is never "right now" */
const doneNow = currentAndNext(
  buildTimeline(
    [],
    [task(MON, "14:00", "15:00", { status: "done" }), task(MON, "16:00", "17:00")],
    [],
    "08:00",
    "22:00",
  ),
  14 * 60 + 30,
);
assert.equal(doneNow.current, null);
assert.equal(doneNow.next?.start, 16 * 60);

/* suggestions never land on a fixed block, and Tuesday's classes don't block Monday */
const drafts = generateSuggestions({
  date: MON,
  now: null,
  blocks,
  tasks: [],
  weekTasks: [],
  goals: [],
  deadlines: [
    {
      id: "d1",
      user_id: "u",
      title: "Databases",
      date: addDays(MON, 4),
      type: "exam",
      priority: 1,
      created_at: "",
    },
  ],
  moods: [],
  wake: "08:00",
  sleep: "22:00",
  priorities: ["coding"],
  prefs: { study: true, fitness: true, rest: true, social: true, maxPerDay: 5 },
  exerciseSessionsThisWeek: 0,
  sleepHoursLastNight: null,
});
assert.ok(drafts.length >= 2, "expected several suggestions on a mostly free Monday");
for (const d of drafts) {
  const s = toMinutes(d.start_time),
    e = toMinutes(d.end_time);
  assert.ok(!(s < 12 * 60 && e > 9 * 60), `${d.title} overlaps the 9–12 class`);
}
assert.ok(drafts.some((d) => d.rule_key === "revision-d1"));

/* study plans fit around classes, respect the daily cap and stop before the exam */
const plan = planStudySessions({
  items: [
    { title: "Normalization", minutes: 180 },
    { title: "SQL", minutes: 120 },
  ],
  from: MON,
  until: addDays(MON, 5),
  blocks,
  tasksByDate: {},
  wake: "08:00",
  sleep: "22:00",
  dailyCap: 120,
  sessionMax: 60,
});
assert.equal(plan.unplacedMinutes, 0);
assert.equal(
  plan.sessions.reduce((s, x) => s + toMinutes(x.end_time) - toMinutes(x.start_time), 0),
  300,
);
for (const date of new Set(plan.sessions.map((s) => s.date))) {
  const day = plan.sessions.filter((s) => s.date === date);
  assert.ok(
    day.reduce((s, x) => s + toMinutes(x.end_time) - toMinutes(x.start_time), 0) <= 120,
    `${date} is over the cap`,
  );
  for (const s of day) {
    assert.ok(s.date < addDays(MON, 5));
    for (const b of blocksForDate(blocks, date))
      assert.ok(
        toMinutes(s.end_time) <= toMinutes(b.start_time) ||
          toMinutes(s.start_time) >= toMinutes(b.end_time),
        "session on a class",
      );
  }
}
const squeezed = planStudySessions({
  items: [{ title: "R", minutes: 600 }],
  from: MON,
  until: addDays(MON, 6),
  blocks,
  tasksByDate: {},
  wake: "07:00",
  sleep: "23:00",
  dailyCap: 120,
  sessionMax: 60,
});
assert.equal(
  squeezed.unplacedMinutes,
  0,
  "the daily cap on the last days must not strand time earlier days could take",
);
assert.ok(
  squeezed.sessions.every(
    (s) => toMinutes(s.start_time) % 5 === 0 && toMinutes(s.start_time) >= 7 * 60 + 30,
  ),
);
const small = planStudySessions({
  items: [{ title: "One hour", minutes: 60 }],
  from: MON,
  until: addDays(MON, 10),
  blocks,
  tasksByDate: {},
  wake: "08:00",
  sleep: "22:00",
});
assert.equal(small.unplacedMinutes, 0, "a small need over a long range must still be placed");
const full = planStudySessions({
  items: [{ title: "Huge", minutes: 600 }],
  from: MON,
  until: addDays(MON, 1),
  blocks: [block(1, "00:00", "23:59")],
  tasksByDate: {},
  wake: "08:00",
  sleep: "22:00",
});
assert.equal(full.sessions.length, 0);
assert.equal(full.unplacedMinutes, 600);

/* balance: pace, planned time and statuses */
const goal = (key: string, target: number, unit = "hours"): Goal => ({
  id: key,
  user_id: "u",
  category: "study",
  category_key: key,
  target_value: target,
  target_unit: unit,
  week_start: MON,
  archived: false,
  created_at: "",
});
const rows = computeBalance(
  [goal("study", 10), goal("fitness", 3, "sessions"), goal("reading", 4)],
  [task(MON, "09:00", "12:00", { status: "done" }), task(addDays(MON, 3), "09:00", "16:00")],
  [{ id: "h", user_id: "u", date: MON, type: "exercise", value: 1, created_at: "" } as Habit],
  { week: MON, today: addDays(MON, 3) },
);
const study = rows.find((r) => r.categoryKey === "study")!;
assert.equal(study.actual, 3);
assert.equal(study.planned, 7);
assert.equal(study.status, "planned");
assert.equal(rows.find((r) => r.categoryKey === "fitness")!.actual, 1);
assert.equal(rows.find((r) => r.categoryKey === "reading")!.status, "behind");
assert.equal(
  computeBalance([goal("study", 10)], [], [], { week: MON, today: MON })[0]!.status,
  "on-track",
  "Monday morning is never behind",
);
assert.ok(balanceInsights(rows, { name: (k) => k }).length > 0);

/* mood: low streaks lighten the day, no data stays neutral */
const mood = (date: string, score: number): Mood => ({
  id: date,
  user_id: "u",
  date,
  score,
  note: null,
  created_at: "",
});
assert.equal(analyzeMood({ moods: [], today: MON }).state, "none");
const low = analyzeMood({
  moods: [mood(addDays(MON, -2), 2), mood(addDays(MON, -1), 1), mood(MON, 2)],
  today: MON,
});
assert.equal(low.state, "low");
assert.ok(low.lighten && low.actions.length > 0);
assert.equal(
  analyzeMood({ moods: [4, 5, 4, 5].map((s, i) => mood(addDays(MON, i - 3), s)), today: MON })
    .state,
  "good",
);

/* OCR clean-up */
assert.deepEqual(parseClock("2:30 p.m."), { time: "14:30", meridiem: true });
assert.equal(parseClock("09.15")!.time, "09:15");
assert.equal(parseClock("25:00"), null);
const parsed = normalizeBlocks({
  blocks: [
    { weekday: "Mon", title: "Networks", start_time: "9:00", end_time: "10:30", location: "R1" },
    { weekday: 1, title: "Networks", start_time: "09:00", end_time: "10:30" },
    { day: "Tuesday", subject: "Lab", start: "1:00", end: "3:00", type: "class" },
    { weekday: 9, title: "Nope", start_time: "10:00", end_time: "11:00" },
  ],
});
assert.equal(parsed.length, 2);
assert.deepEqual(
  [parsed[1]!.weekday, parsed[1]!.start_time, parsed[1]!.end_time],
  [2, "13:00", "15:00"],
);
const topics = normalizeTopics({
  subject: "DB",
  topics: [
    { title: "ER model", hours: 2.3 },
    { title: "er model" },
    "SQL",
    { title: "", hours: 1 },
  ],
});
assert.deepEqual(topics, {
  subject: "DB",
  topics: [
    { title: "ER model", hours: 2.5 },
    { title: "SQL", hours: 1.5 },
  ],
});

/* AI output is only accepted inside proven free time */
const gaps = [{ start: 12 * 60, end: 14 * 60 }];
const accepted = acceptAiSuggestions(
  {
    suggestions: [
      { start: "12:10", minutes: 50, category_key: "study", title: "Revise SQL" },
      { start: "12:30", minutes: 30, category_key: "study", title: "Overlaps the first" },
      { start: "13:30", minutes: 60, category_key: "study", title: "Runs past the gap" },
      { start: "13:05", minutes: 40, category_key: "nope", title: "Unknown category" },
      { start: "13:05", minutes: 40, category_key: "rest", title: "Short walk" },
    ],
  },
  MON,
  gaps,
  new Set(["study", "rest"]),
  4,
);
assert.deepEqual(
  accepted.map((a) => a.title),
  ["Revise SQL", "Short walk"],
);

/* reminders: per-task lead, "off", quiet hours, real timestamps */
const prefs = {
  quiet_hours_start: "22:30:00",
  quiet_hours_end: "07:00:00",
  reminder_settings: { lead_minutes: 10 },
} as unknown as Prefs;
const reminders = planReminders({
  date: MON,
  blocks: [block(1, "06:30", "08:00", "Early")],
  prefs,
  sleepTime: "23:00",
  deadlines: [],
  tasks: [
    task(MON, "15:00", "16:00", { title: "A", remind_before: 30 }),
    task(MON, "17:00", "18:00", { title: "B", remind_before: -1 }),
    task(MON, "18:00", "19:00", { title: "C" }),
  ],
});
const at = (title: string) => reminders.find((r) => r.title === title)?.scheduled_for;
assert.equal(new Date(at("A")!).getHours() * 60 + new Date(at("A")!).getMinutes(), 14 * 60 + 30);
assert.equal(at("B"), undefined);
assert.ok(at("C"));
assert.equal(at("Early"), undefined, "06:20 is inside quiet hours");

/* counters */
assert.equal(stepValue(250, 1, 250), 500);
assert.equal(stepValue(0, -1, 250), 0);
assert.equal(stepValue(7.5, 1, 0.5, 0, 8), 8);

/* personal touches */
assert.equal(callName({ name: "Aatif Ahmed Shaikh", preferred_name: null }), "Aatif");
assert.equal(callName({ name: "Aatif Shaikh", preferred_name: "  Ace " }), "Ace");
assert.equal(callName(null), "");
assert.equal(greetingLine(8 * 60, "Aatif"), "Good morning, Aatif");
assert.equal(greetingLine(14 * 60, "Aatif"), "Good afternoon, Aatif");
assert.equal(greetingLine(19 * 60, ""), "Good evening");
assert.equal(greetingLine(60, "Aatif"), "Still up, Aatif?");
const dayEntries = buildTimeline(
  blocksForDate(blocks, MON),
  [
    task(MON, "14:00", "15:00", { title: "Read", status: "done" }),
    task(MON, "16:00", "17:00", { title: "Gym", category: "fitness", category_key: "fitness" }),
  ],
  [],
  "08:00",
  "22:00",
);
assert.equal(
  daySummary({ entries: dayEntries, now: 8 * 60, date: MON, deadlines: [] }),
  "1 class and 1 task left today — next up: Class at 09:00. You've already finished 1 thing.",
);
assert.equal(
  daySummary({
    entries: dayEntries,
    now: 18 * 60,
    date: MON,
    deadlines: [
      {
        id: "e",
        user_id: "u",
        title: "Databases final",
        date: addDays(MON, 2),
        type: "exam",
        priority: 1,
        created_at: "",
      },
    ],
  }),
  "That's everything scheduled for today. Databases final is in 2 days.",
);
assert.equal(
  daySummary({ entries: [], now: 600, date: addDays(MON, 5), deadlines: [] }),
  "No classes today. Enjoy your Saturday.",
);
assert.equal(cheer(1, 3, "Aatif"), "First one done, Aatif. 2 to go.");
assert.equal(cheer(3, 3, "Aatif"), "That's everything for today, Aatif. Well done.");
const morning = planReminders({
  date: MON,
  blocks: blocksForDate(blocks, MON),
  tasks: [],
  deadlines: [],
  prefs,
  sleepTime: "23:00",
  wakeTime: "07:30",
  name: "Aatif",
}).find((r) => r.type === "morning");
assert.equal(morning?.title, "Good morning, Aatif");
assert.equal(morning?.message, "1 class today. First up: Class at 09:00.");

/* push messages decrypt on the receiving phone (RFC 8291) */
const phone = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, [
  "deriveBits",
]);
const phonePublic = new Uint8Array(await crypto.subtle.exportKey("raw", phone.publicKey));
const authSecret = crypto.getRandomValues(new Uint8Array(16));
const pushed = await encryptPayload(
  new TextEncoder().encode('{"title":"Class"}'),
  b64url(phonePublic),
  b64url(authSecret),
);
const derive = async (
  salt: Uint8Array,
  ikm: Uint8Array,
  info: string | Uint8Array,
  bytes: number,
) =>
  new Uint8Array(
    await crypto.subtle.deriveBits(
      {
        name: "HKDF",
        hash: "SHA-256",
        salt: salt as BufferSource,
        info: (typeof info === "string" ? new TextEncoder().encode(info) : info) as BufferSource,
      },
      await crypto.subtle.importKey("raw", ikm as BufferSource, "HKDF", false, ["deriveBits"]),
      bytes * 8,
    ),
  );
const senderPublic = pushed.slice(21, 21 + pushed[20]!);
const shared = new Uint8Array(
  await crypto.subtle.deriveBits(
    {
      name: "ECDH",
      public: await crypto.subtle.importKey(
        "raw",
        senderPublic,
        { name: "ECDH", namedCurve: "P-256" },
        false,
        [],
      ),
    },
    phone.privateKey,
    256,
  ),
);
const info = new Uint8Array([
  ...new TextEncoder().encode("WebPush: info\0"),
  ...phonePublic,
  ...senderPublic,
]);
const ikm = await derive(authSecret, shared, info, 32);
const salt = pushed.slice(0, 16);
const plain = new Uint8Array(
  await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: await derive(salt, ikm, "Content-Encoding: nonce\0", 12) },
    await crypto.subtle.importKey(
      "raw",
      await derive(salt, ikm, "Content-Encoding: aes128gcm\0", 16),
      "AES-GCM",
      false,
      ["decrypt"],
    ),
    pushed.slice(21 + pushed[20]!),
  ),
);
assert.equal(new TextDecoder().decode(plain.slice(0, -1)), '{"title":"Class"}');
assert.equal(plain.at(-1), 2);
assert.match(
  await vapidHeader(
    "https://web.push.apple.com/x",
    await generateVapidKeys(),
    "https://dayflow.app",
  ),
  /^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=[\w-]{87}$/,
);

console.log("planner checks passed");
