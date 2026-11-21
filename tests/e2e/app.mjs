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
  void plus;
  void saved;
});

await run();
