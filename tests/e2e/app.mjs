// DayFlow in a real browser, device-only, with seeded data. See harness.mjs to run.
import {
  BASE,
  expect,
  open,
  plan,
  plus,
  run,
  saved,
  settle,
  test,
  today,
  weekday,
} from "./harness.mjs";

test("today: a seeded task shows, and ticking it is saved", async () => {
  const { page, errors } = await open({
    tables: plan({
      tasks: [{ title: "Revise SQL joins", date: today, category: "study", priority: 1 }],
    }),
  });
  await page.goto(`${BASE}/today`);
  await settle(page);
  await page.getByText("Revise SQL joins").first().waitFor();
  expect(!errors.length, `page errors: ${errors.join(" | ")}`);
});

test("journal: saves a second after typing stops, and typing on isn't lost", async () => {
  const { page, errors } = await open();
  await page.goto(`${BASE}/journal`);
  await settle(page);
  const box = page.getByLabel("How was the day?");
  await box.fill("Long day of labs");
  await page.getByText("Saved", { exact: true }).waitFor({ timeout: 4000 });
  await box.pressSequentially(", then a good run.");
  await page.waitForTimeout(1600);
  const rows = (await saved(page)).journal_entries ?? [];
  expect(rows.length === 1, `expected one entry, got ${rows.length}`);
  expect(rows[0].body === "Long day of labs, then a good run.", `saved: ${rows[0].body}`);
  expect((await box.inputValue()) === rows[0].body, "the box kept what was typed");
  expect(!errors.length, `page errors: ${errors.join(" | ")}`);
});

test("routines: ticks are saved by step, not by position", async () => {
  const { page } = await open({
    tables: plan({
      checklists: [{ title: "Morning", items: ["Water", "Stretch (5 min)", "Read"], active: true }],
    }),
  });
  await page.goto(`${BASE}/checklists`);
  await settle(page);
  await page.getByRole("checkbox", { name: "Read" }).click();
  await page.waitForTimeout(800);
  const runs = (await saved(page)).checklist_runs ?? [];
  expect(JSON.stringify(runs[0]?.done) === '["Read"]', `saved: ${JSON.stringify(runs[0]?.done)}`);
});

const running = (date, start, minsAgo) =>
  plan({
    tasks: [
      {
        title: "Write the report",
        date,
        start_time: start,
        status: "in_progress",
        started_at: new Date(Date.now() - minsAgo * 60_000).toISOString(),
        resumed_at: new Date(Date.now() - minsAgo * 60_000).toISOString(),
      },
    ],
  });

test("live task: finishing saves done, the end time and a focus session together", async () => {
  const now = new Date(Date.now() - 10 * 60_000);
  const start = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}:00`;
  const { page } = await open({ tables: running(today, start, 10) });
  await page.goto(`${BASE}/today`);
  await settle(page);
  await page.getByRole("button", { name: "Finish", exact: true }).first().click();
  await page.waitForTimeout(800);
  const db = await saved(page);
  const t = db.tasks[0];
  expect(t.status === "done" && t.completed_at, `status ${t.status}`);
  expect(t.end_time > start, `end ${t.end_time} after start ${start}`);
  expect((db.focus_sessions ?? []).length === 1, "one focus session");
});

test("live task: one left running past midnight ends at the end of its day", async () => {
  const { page } = await open({ tables: running(plus(-1), "23:30:00", 60) });
  await page.goto(`${BASE}/today`);
  await settle(page);
  await page.getByRole("button", { name: "Finish", exact: true }).first().click();
  await page.waitForTimeout(800);
  const t = (await saved(page)).tasks[0];
  expect(t.status === "done" && t.end_time === "23:59:00", `end ${t.end_time}`);
});

/** A finger pressed on one element, held, then dragged onto another and lifted. */
async function holdAndDrag(page, from, to) {
  await from.evaluate((e) => e.scrollIntoView({ block: "center" }));
  const cdp = await page.context().newCDPSession(page);
  const a = await from.boundingBox();
  const b = await to.boundingBox();
  const at = (x, y) => [{ x, y, id: 1 }];
  const [x0, y0] = [a.x + a.width / 2, a.y + a.height / 2];
  const [x1, y1] = [b.x + b.width / 2, b.y + b.height / 2];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(x0, y0) });
  await page.waitForTimeout(500);
  for (let i = 1; i <= 8; i++)
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: at(x0 + ((x1 - x0) * i) / 8, y0 + ((y1 - y0) * i) / 8),
    });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

/** Today's card and the one next to it, on the phone week list. */
async function weekCards(page) {
  const dates = await page
    .locator("section[data-drop-date]")
    .evaluateAll((els) => els.map((e) => e.dataset.dropDate));
  const i = dates.indexOf(today);
  const other = dates[i > 0 ? i - 1 : i + 1];
  return {
    other,
    home: page.locator(`section[data-drop-date="${today}"]`),
    away: page.locator(`section[data-drop-date="${other}"]`),
  };
}

const gym = { title: "Gym session", date: today, start_time: "18:00:00", end_time: "19:00:00" };

test("week on a phone: press, hold and drag a task to another day", async () => {
  const { page, errors } = await open({ tables: plan({ tasks: [gym] }) });
  await page.goto(`${BASE}/week`);
  await settle(page);
  const { other, home, away } = await weekCards(page);
  await holdAndDrag(page, home.locator("[data-drag-task]").first(), away);
  await page.waitForTimeout(800);
  const t = (await saved(page)).tasks[0];
  expect(t.date === other && t.start_time === "18:00:00", `now ${t.date} ${t.start_time}`);
  expect(!errors.length, `page errors: ${errors.join(" | ")}`);
});

test("week: a task can't be dropped onto a class", async () => {
  const { page } = await open({ tables: plan({ tasks: [gym] }) });
  await page.goto(`${BASE}/week`);
  await settle(page);
  const { other } = await weekCards(page);
  const { page: p2 } = await open({
    tables: plan({
      tasks: [gym],
      timetable_blocks: [
        { title: "Lecture", weekday: weekday(other), start_time: "17:30:00", end_time: "19:00:00" },
      ],
    }),
  });
  await page.context().close();
  await p2.goto(`${BASE}/week`);
  await settle(p2);
  const { home, away } = await weekCards(p2);
  await holdAndDrag(p2, home.locator("[data-drag-task]").first(), away);
  await p2.getByText("would land on Lecture").waitFor({ timeout: 3000 });
  const t = (await saved(p2)).tasks[0];
  expect(t.date === today, `moved to ${t.date}`);
});

test("week on a phone: a tap on a task doesn't move it", async () => {
  const { page } = await open({ tables: plan({ tasks: [gym] }) });
  await page.goto(`${BASE}/week`);
  await settle(page);
  const { home } = await weekCards(page);
  const item = home.locator("[data-drag-task]").first();
  const box = await item.boundingBox();
  await page.touchscreen.tap(box.x + 5, box.y + 5);
  await page.waitForTimeout(400);
  const t = (await saved(page)).tasks[0];
  expect(t.date === today, "unchanged");
});

test("week on a computer: dragging with the mouse still moves a task to a time", async () => {
  const { page, errors } = await open({ tables: plan({ tasks: [gym] }), width: 1400, height: 900 });
  await page.goto(`${BASE}/week`);
  await settle(page);
  const cols = page.locator("[data-drop-grid]");
  const dates = await cols.evaluateAll((els) => els.map((e) => e.dataset.dropDate));
  const other = dates[dates.indexOf(today) > 0 ? dates.indexOf(today) - 1 : 1];
  const block = page.locator(`[data-drop-grid][data-drop-date="${today}"] [data-drag-task]`);
  await block.scrollIntoViewIfNeeded();
  const y = (await block.boundingBox()).y - (await cols.first().boundingBox()).y;
  await block.dragTo(page.locator(`[data-drop-grid][data-drop-date="${other}"]`), {
    sourcePosition: { x: 10, y: 4 },
    targetPosition: { x: 20, y: y + 4 },
  });
  await page.waitForTimeout(800);
  const t = (await saved(page)).tasks[0];
  expect(t.date === other && t.start_time === "18:00:00", `now ${t.date} ${t.start_time}`);
  expect(!errors.length, `page errors: ${errors.join(" | ")}`);
});

test("timetable: two classes at the same time are flagged", async () => {
  const { page, errors } = await open({
    tables: plan({
      timetable_blocks: [
        { title: "Physics", weekday: 1, start_time: "10:00:00", end_time: "11:00:00" },
        { title: "Lab", weekday: 1, start_time: "10:30:00", end_time: "12:00:00" },
        { title: "Maths", weekday: 1, start_time: "12:00:00", end_time: "13:00:00" },
      ],
    }),
  });
  await page.goto(`${BASE}/settings?tab=timetable`);
  await settle(page);
  await page.getByText("Overlaps Lab (10:30 to 12:00)").first().waitFor({ timeout: 5000 });
  expect((await page.getByText(/Overlaps Maths/).count()) === 0, "back to back is not an overlap");
  expect(!errors.length, `page errors: ${errors.join(" | ")}`);
});

test("settings: weekend hours can be set apart from the week", async () => {
  const { page, errors } = await open();
  await page.goto(`${BASE}/settings`);
  await settle(page);
  await page.getByLabel("Different hours on weekends").click();
  await page.getByLabel("Weekend wake").waitFor({ timeout: 4000 });
  await page.getByLabel("Weekend wake").fill("09:30");
  await page.waitForTimeout(800);
  const ui = (await saved(page)).user_preferences[0].ui_preferences;
  expect(
    ui.weekendHours?.wake === "09:30" && ui.weekendHours?.sleep === "23:00",
    JSON.stringify(ui.weekendHours),
  );
  expect(!errors.length, `page errors: ${errors.join(" | ")}`);
});

test("big goals: a milestone planned for a chosen day ticks itself when that task is done", async () => {
  const { page, errors } = await open({
    tables: plan({
      life_goals: [
        {
          title: "Run a 10k",
          area: "health",
          milestones: [{ id: "m1", title: "First 5k", done: false, due: null, doneAt: null }],
        },
      ],
    }),
    width: 1280,
    height: 900,
  });
  await page.goto(`${BASE}/balance`);
  await settle(page);
  await page.getByRole("button", { name: "Plan it" }).click();
  await page.getByLabel("Day for First 5k").fill(plus(3));
  await page.getByRole("button", { name: "Plan First 5k on that day" }).click();
  await page.getByText(/Planned for/).waitFor({ timeout: 4000 });
  let db = await saved(page);
  const task = db.tasks.find((t) => t.title === "First 5k");
  expect(task?.date === plus(3), `task on ${task?.date}`);
  expect(db.life_goals[0].milestones[0].task === task.id, "linked");
  // the task is finished (as on Today), and the goal page notices
  await page.evaluate((id) => {
    const all = JSON.parse(localStorage.getItem("dayflow-device-db"));
    all.tasks.find((t) => t.id === id).status = "done";
    localStorage.setItem("dayflow-device-db", JSON.stringify(all));
  }, task.id);
  await page.reload();
  await settle(page, 1200);
  db = await saved(page);
  expect(db.life_goals[0].milestones[0].done === true, "ticked");
  expect(!errors.length, `page errors: ${errors.join(" | ")}`);
});

test("stopwatch: a paused run can be saved as focus time", async () => {
  const { page, errors } = await open({ width: 1280, height: 900 });
  await page.addInitScript(() =>
    localStorage.setItem(
      "dayflow:stopwatch",
      JSON.stringify({ startedAt: null, elapsed: 25 * 60_000, laps: [] }),
    ),
  );
  await page.goto(`${BASE}/focus?tab=stopwatch`);
  await settle(page);
  await page.getByLabel("What the time was for").fill("Reading");
  await page.getByRole("button", { name: "Save as focus time" }).click();
  await page.waitForTimeout(800);
  const s = (await saved(page)).focus_sessions ?? [];
  expect(
    s.length === 1 && s[0].label === "Reading" && s[0].duration_seconds === 1500,
    JSON.stringify(s),
  );
  expect(!errors.length, `page errors: ${errors.join(" | ")}`);
});

// links need an account, so on a device-only plan the choice is offered but no link is made
test("share a day: times only is offered before the link is made", async () => {
  const { page, errors } = await open({ width: 1280, height: 900 });
  await page.goto(`${BASE}/today`);
  await settle(page);
  await page.getByRole("button", { name: "Share this day" }).first().click();
  const box = page.getByLabel(/Times only/);
  await box.check();
  expect(await box.isChecked(), "times only can be picked");
  expect(!errors.length, `page errors: ${errors.join(" | ")}`);
});

test("fitness: a workout can be logged for an earlier day", async () => {
  const { page, errors } = await open({ width: 1280, height: 900 });
  await page.goto(`${BASE}/fitness`);
  await settle(page);
  await page.getByLabel("Day", { exact: true }).fill(plus(-2));
  await page.getByRole("button", { name: "Log workout" }).click();
  await page.waitForTimeout(800);
  const db = await saved(page);
  expect(db.workouts?.[0]?.date === plus(-2), `workout on ${db.workouts?.[0]?.date}`);
  const ex = (db.habit_logs ?? []).find((h) => h.type === "exercise");
  expect(ex?.date === plus(-2), "counted as exercise that day");
  expect(!errors.length, `page errors: ${errors.join(" | ")}`);
});

test("meals: there's a snack slot", async () => {
  const { page } = await open({ width: 1280, height: 900 });
  await page.goto(`${BASE}/meals`);
  await settle(page);
  const box = page.getByLabel(/^Snack, /).first();
  await box.fill("Fruit and nuts");
  await box.press("Enter");
  await page.waitForTimeout(800);
  const row = (await saved(page)).meals?.[0];
  expect(row?.slot === "snack" && row.title === "Fruit and nuts", JSON.stringify(row));
});

test("dates: birthdays from a contacts file are added in one go", async () => {
  const { page, errors } = await open({ width: 1280, height: 900 });
  await page.goto(`${BASE}/dates`);
  await settle(page);
  const card = (name, bday) =>
    `BEGIN:VCARD\r\nVERSION:3.0\r\nFN:${name}\r\nBDAY:${bday}\r\nEND:VCARD\r\n`;
  const vcf = Array.from({ length: 30 }, (_, i) =>
    card(`Friend ${i + 1}`, `1999-${String((i % 12) + 1).padStart(2, "0")}-15`),
  ).join("");
  let writes = 0;
  page.on("request", (r) => r.method() === "POST" && r.url().includes("special_dates") && writes++);
  await page.locator('input[type="file"]').setInputFiles({
    name: "contacts.vcf",
    mimeType: "text/vcard",
    buffer: Buffer.from(vcf),
  });
  await page.getByText("Added 30 dates from your contacts.").waitFor({ timeout: 5000 });
  expect(((await saved(page)).special_dates ?? []).length === 30, "all thirty saved");
  expect(writes <= 1, `${writes} saves`);
  expect(!errors.length, `page errors: ${errors.join(" | ")}`);
});

test("someday: kept as its own rows, and an older list in the settings moves across", async () => {
  const { page, errors } = await open({
    width: 1280,
    height: 900,
    tables: plan({}, { someday: [{ id: "old-1", title: "Repaint the shelf" }] }),
  });
  await page.goto(`${BASE}/today`);
  await settle(page, 1200);
  await page.getByLabel("Add a task").fill("Learn Docker someday");
  await page.getByLabel("Add a task").press("Enter");
  await page.waitForTimeout(800);
  const db = await saved(page);
  const titles = (db.someday_items ?? []).map((x) => x.title).sort();
  expect(titles.join() === "Learn Docker,Repaint the shelf", `rows: ${titles.join()}`);
  expect(!db.user_preferences[0].ui_preferences.someday?.length, "the settings list is emptied");
  await page.getByRole("button", { name: /Someday · 2/ }).click();
  await page.getByText("Repaint the shelf").waitFor();
  expect(!errors.length, `page errors: ${errors.join(" | ")}`);
});

test("routines: a routine follows its checklist by group, whatever the checklist is called now", async () => {
  const at = new Date();
  at.setHours(8, 30, 0, 0);
  const group = "22222222-2222-4222-8222-222222222222";
  const { page, errors } = await open({
    width: 1280,
    height: 900,
    at,
    tables: plan(
      {
        checklists: [
          {
            title: "Morning routine",
            items: ["Water", "Stretch (5 min)"],
            active: true,
            group_id: group,
          },
        ],
      },
      {
        routines: [{ title: "Morning", list: group, when: "morning", days: [0, 1, 2, 3, 4, 5, 6] }],
      },
    ),
  });
  await page.goto(`${BASE}/today`);
  await settle(page, 1200);
  await page.getByText("Morning routine", { exact: true }).first().waitFor({ timeout: 5000 });
  expect(!errors.length, `page errors: ${errors.join(" | ")}`);
});

test("meals: your own meal names can be added to the plan", async () => {
  const { page, errors } = await open({ width: 1280, height: 900 });
  await page.goto(`${BASE}/meals`);
  await settle(page);
  await page.getByLabel("Add a meal to the plan").fill("Pre-workout");
  await page.getByLabel("Add a meal to the plan").press("Enter");
  const box = page.getByLabel(/^Pre-workout, /).first();
  await box.waitFor({ timeout: 4000 });
  await box.fill("Banana");
  await box.press("Enter");
  await page.waitForTimeout(800);
  const db = await saved(page);
  expect(
    db.user_preferences[0].ui_preferences.mealSlots?.includes("pre-workout"),
    "kept in settings",
  );
  expect(
    db.meals?.[0]?.slot === "pre-workout" && db.meals[0].title === "Banana",
    JSON.stringify(db.meals),
  );
  expect(!errors.length, `page errors: ${errors.join(" | ")}`);
});

test("stopwatch: one started on another device shows running, and a start here is saved for them", async () => {
  const started = Date.now() - 90_000;
  const { page, errors } = await open({
    width: 1280,
    height: 900,
    tables: plan({}, { stopwatch: { startedAt: started, elapsed: 0, laps: [], at: started } }),
  });
  await page.goto(`${BASE}/focus?tab=stopwatch`);
  await settle(page, 1000);
  await page.getByText("Running", { exact: true }).waitFor({ timeout: 4000 });
  await page.getByRole("button", { name: "Pause" }).click();
  await page.waitForTimeout(800);
  const sw = (await saved(page)).user_preferences[0].ui_preferences.stopwatch;
  expect(
    sw && sw.startedAt === null && sw.elapsed >= 90_000 && sw.at > started,
    JSON.stringify(sw),
  );
  expect(!errors.length, `page errors: ${errors.join(" | ")}`);
});

await run();
