// Browser tests for DayFlow. The app runs in device-only mode with seeded data, so every
// database request is answered in the browser: no server, no live data, no network.
// Run the dev server (npm run dev -- --port 5173), then: npm run e2e [-- part of a test name]
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";

const { chromium } = createRequire(import.meta.url)("playwright");
const schema = JSON.parse(
  readFileSync(new URL("../../src/lib/device-schema.json", import.meta.url), "utf8"),
);
const env = readFileSync(new URL("../../.env", import.meta.url), "utf8");
// the sign-in is stored under the database project's name, as the app looks for it
const REF = new URL(/VITE_SUPABASE_URL="?([^"\n]+)/.exec(env)[1]).host.split(".")[0];

export const BASE = process.env.BASE ?? "http://127.0.0.1:5173";
export const UID = "11111111-1111-4111-8111-111111111111";

const pad = (n) => String(n).padStart(2, "0");
export const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const today = iso(new Date());
export const plus = (n) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return iso(d);
};
export const weekday = (date) => new Date(`${date}T12:00:00`).getDay();

/** A row as the database would hold it: every column present, defaults filled in. */
export function row(table, values) {
  const out = {};
  for (const [name, [kind, value]] of Object.entries(schema[table] ?? {}))
    out[name] =
      kind === "uuid"
        ? crypto.randomUUID()
        : kind === "now"
          ? new Date().toISOString()
          : kind === "today"
            ? today
            : kind === "value"
              ? structuredClone(value)
              : null;
  const r = { ...out, ...values };
  if ("category_key" in r && r.category_key == null) r.category_key = r.category ?? null;
  return r;
}

/** A set-up person (Aatif, a student) plus any extra rows, by table. */
export function plan(extra = {}, ui = {}) {
  const tables = {
    profiles: [
      row("profiles", {
        id: UID,
        name: "Aatif",
        onboarded: true,
        role: "student",
        wake_time: "07:00:00",
        sleep_time: "23:00:00",
        priorities: ["study", "fitness"],
      }),
    ],
    user_preferences: [row("user_preferences", { user_id: UID, ui_preferences: ui })],
  };
  for (const [t, rows] of Object.entries(extra))
    tables[t] = [
      ...(tables[t] ?? []),
      ...rows.map((r) => row(t, "user_id" in (schema[t] ?? {}) ? { user_id: UID, ...r } : r)),
    ];
  return tables;
}

function session() {
  const exp = Math.floor(Date.now() / 1000) + 30 * 86400;
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return {
    access_token: `${b64({ alg: "none", typ: "JWT" })}.${b64({ sub: UID, exp, role: "authenticated", aud: "authenticated" })}.device`,
    token_type: "bearer",
    expires_in: exp - Math.floor(Date.now() / 1000),
    expires_at: exp,
    refresh_token: `device-${UID}`,
    user: {
      id: UID,
      aud: "authenticated",
      role: "authenticated",
      email: "",
      app_metadata: { provider: "device" },
      user_metadata: {},
      is_anonymous: false,
      created_at: new Date().toISOString(),
    },
  };
}

let browser;

/** A fresh browser tab, signed in on this device only, with the given data. */
export async function open({ tables = plan(), width = 390, height = 844, at } = {}) {
  browser ??= await chromium.launch();
  const context = await browser.newContext({
    viewport: { width, height },
    hasTouch: width < 900,
  });
  await context.addInitScript(
    ([ref, sess, db, uid]) => {
      if (sessionStorage.getItem("seeded")) return;
      sessionStorage.setItem("seeded", "1");
      localStorage.setItem(`sb-${ref}-auth-token`, sess);
      localStorage.setItem("dayflow-device", JSON.stringify({ on: true, uid }));
      localStorage.setItem("dayflow-device-db", db);
    },
    [REF, JSON.stringify(session()), JSON.stringify(tables), UID],
  );
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  if (at) await page.clock.install({ time: at });
  return { context, page, errors };
}

/** Everything the app has saved on the device, by table. */
export const saved = (page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem("dayflow-device-db") ?? "{}"));

export async function settle(page, ms = 600) {
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(ms);
}

export function expect(ok, message) {
  if (!ok) throw new Error(message);
}

const tests = [];
export const test = (name, fn) => tests.push({ name, fn });

/** Runs every test (or those whose name contains the first argument) and reports. */
export async function run() {
  const only = process.argv[2];
  let failed = 0;
  for (const t of tests) {
    if (only && !t.name.includes(only)) continue;
    try {
      await t.fn();
      console.log(`ok   ${t.name}`);
    } catch (e) {
      failed++;
      console.log(`FAIL ${t.name}\n     ${String(e?.message ?? e).split("\n")[0]}`);
    }
  }
  await browser?.close();
  console.log(failed ? `${failed} failed` : "all passed");
  process.exit(failed ? 1 : 0);
}
