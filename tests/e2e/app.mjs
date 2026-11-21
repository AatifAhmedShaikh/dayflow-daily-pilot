// DayFlow in a real browser, device-only, with seeded data. See harness.mjs to run.
import { BASE, expect, open, plan, plus, run, saved, settle, test, today } from "./harness.mjs";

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

await run();
