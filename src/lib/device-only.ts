/**
 * Device-only mode: DayFlow with no sign-in and no server. Every request the app makes to its
 * database is answered here, from this browser's storage, following the same rules as the
 * real database (column defaults, upserts, one running task, finishing a task). Nothing
 * leaves the device. Features that need the server (AI, photo reading, sharing, reminders on
 * a locked phone, calendar links) say so instead of failing.
 */
import schemaJson from "@/lib/device-schema.json";

type Row = Record<string, unknown>;
type Column = [kind: "null" | "value" | "uuid" | "now" | "today", value: unknown, time: boolean];
const SCHEMA = schemaJson as unknown as Record<string, Record<string, Column>>;

const MODE_KEY = "dayflow-device";
const DB_KEY = "dayflow-device-db";
// set while the plan on this device is on its way into an account
const MOVE_KEY = "dayflow-device-move";
// read lazily-safe: outside Vite (the planner checks) there is no import.meta.env
const SUPA = import.meta.env?.["VITE_SUPABASE_URL"] as string | undefined;

export const NEEDS_ACCOUNT =
  "That needs an account. DayFlow is keeping everything on this device only, so AI, photo reading, sharing and calendar links are off.";

/* ---------------- the mode itself ---------------- */

type Mode = { on: boolean; uid: string };

function readMode(): Mode | null {
  try {
    const m = JSON.parse(localStorage.getItem(MODE_KEY) ?? "null") as Mode | null;
    return m && typeof m.uid === "string" ? m : null;
  } catch {
    return null;
  }
}
const writeMode = (m: Mode) => localStorage.setItem(MODE_KEY, JSON.stringify(m));

/** On while someone uses DayFlow on this device only. */
export const isDeviceOnly = () => typeof window !== "undefined" && !!readMode()?.on;

/** A device that has used device-only mode before, so its plan is still here. */
export const hasDeviceData = () => typeof window !== "undefined" && !!readMode();

/** Starts (or returns to) device-only mode; the sign-in that follows is answered here. */
export function enterDeviceOnly() {
  localStorage.removeItem(MOVE_KEY);
  writeMode({ on: true, uid: readMode()?.uid ?? crypto.randomUUID() });
}

/** The plan on this device goes into the next account signed in here. */
export function startMove() {
  localStorage.setItem(MOVE_KEY, "1");
  leaveDeviceOnly();
}
/** Stops trying to move the plan; it stays on this device. */
export const stopMove = () => localStorage.removeItem(MOVE_KEY);
export const movePending = () => {
  try {
    return localStorage.getItem(MOVE_KEY) === "1" && !!readMode() && !isDeviceOnly();
  } catch {
    return false;
  }
};

/** Everything kept on this device, for moving it into an account. */
export function devicePlan(): { uid: string; tables: Record<string, Row[]> } | null {
  const m = readMode();
  return m ? { uid: m.uid, tables: structuredClone(db()) } : null;
}

/** Leaves device-only mode; the plan stays on the device for next time. */
export function leaveDeviceOnly() {
  const m = readMode();
  if (m) writeMode({ ...m, on: false });
}

/** Erases everything device-only mode kept here. */
export function eraseDeviceData() {
  localStorage.removeItem(DB_KEY);
  localStorage.removeItem(MODE_KEY);
  localStorage.removeItem(MOVE_KEY);
  cache = null;
}

/* ---------------- storage ---------------- */

let cache: Record<string, Row[]> | null = null;

function db(): Record<string, Row[]> {
  if (!cache) {
    try {
      cache = JSON.parse(localStorage.getItem(DB_KEY) ?? "{}") as Record<string, Row[]>;
    } catch {
      cache = {};
    }
  }
  return cache;
}
const rowsOf = (table: string) => (db()[table] ??= []);
function save() {
  localStorage.setItem(DB_KEY, JSON.stringify(db()));
}

/* ---------------- what the database would add ---------------- */

const pad = (n: number) => String(n).padStart(2, "0");
const localDate = (d = new Date()) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const localTime = (d = new Date()) =>
  `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;

/** A row as the database stores it: every column present, defaults filled, times with seconds. */
function complete(table: string, row: Row): Row {
  const cols = SCHEMA[table] ?? {};
  const out: Row = {};
  for (const [name, [kind, value]] of Object.entries(cols)) {
    if (name in row) continue;
    out[name] =
      kind === "uuid"
        ? crypto.randomUUID()
        : kind === "now"
          ? new Date().toISOString()
          : kind === "today"
            ? localDate()
            : kind === "value"
              ? structuredClone(value)
              : null;
  }
  return withRules(table, { ...out, ...row });
}

/** Time columns read back as HH:MM:SS, and tasks, goals and suggestions get a category key. */
function withRules(table: string, row: Row): Row {
  for (const [name, [, , time]] of Object.entries(SCHEMA[table] ?? {}))
    if (time && typeof row[name] === "string" && /^\d{2}:\d{2}$/.test(row[name] as string))
      row[name] = `${row[name] as string}:00`;
  if (["tasks", "goals", "ai_suggestions"].includes(table) && row["category_key"] == null)
    row["category_key"] = row["category"] ?? null;
  return row;
}

class DbError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details: string | null = null,
  ) {
    super(message);
  }
}

/** The database's own checks that the app relies on. */
function check(table: string, row: Row, all: Row[]) {
  const key = row["category_key"];
  if (
    typeof key === "string" &&
    key.startsWith("custom:") &&
    !rowsOf("custom_categories").some((c) => `custom:${c["id"] as string}` === key)
  )
    throw new DbError(400, "P0001", "Category not available");
  const live = (r: Row) => r["started_at"] != null && r["completed_at"] == null;
  if (
    table === "tasks" &&
    live(row) &&
    all.some((r) => r !== row && r["id"] !== row["id"] && live(r))
  )
    throw new DbError(
      409,
      "23505",
      'duplicate key value violates unique constraint "one_live_task_per_user"',
    );
}

/* ---------------- PostgREST filters ---------------- */

/** Splits on commas that aren't inside brackets or quotes. */
function splitTop(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let quoted = false;
  let cur = "";
  for (const ch of s) {
    if (ch === '"') quoted = !quoted;
    if (!quoted && (ch === "(" || ch === "{")) depth++;
    if (!quoted && (ch === ")" || ch === "}")) depth--;
    if (ch === "," && depth === 0 && !quoted) {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out;
}
const unquote = (s: string) => (s.startsWith('"') && s.endsWith('"') ? s.slice(1, -1) : s);
const listOf = (s: string) =>
  splitTop(s.replace(/^[({]|[)}]$/g, ""))
    .map((x) => unquote(x.trim()))
    .filter((x) => x !== "");

function compare(a: unknown, b: string): number {
  if (typeof a === "number") return a - Number(b);
  const x = String(a);
  return x < b ? -1 : x > b ? 1 : 0;
}
const like = (v: unknown, pattern: string, flags: string) =>
  new RegExp(
    `^${pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/[%*]/g, ".*")}$`,
    flags,
  ).test(String(v ?? ""));

/** One condition: "op.value", "not.op.value". */
function test(v: unknown, expr: string): boolean {
  if (expr.startsWith("not.")) return !test(v, expr.slice(4));
  const dot = expr.indexOf(".");
  const op = expr.slice(0, dot);
  const val = expr.slice(dot + 1);
  switch (op) {
    case "eq":
      return v != null && String(v) === unquote(val);
    case "neq":
      return v != null && String(v) !== unquote(val);
    case "gt":
      return v != null && compare(v, val) > 0;
    case "gte":
      return v != null && compare(v, val) >= 0;
    case "lt":
      return v != null && compare(v, val) < 0;
    case "lte":
      return v != null && compare(v, val) <= 0;
    case "is":
      return val === "null" ? v == null : String(v) === val;
    case "in":
      return v != null && listOf(val).includes(String(v));
    case "like":
      return like(v, val, "");
    case "ilike":
      return like(v, val, "i");
    case "cs":
      return Array.isArray(v)
        ? listOf(val).every((x) => v.map(String).includes(x))
        : typeof v === "object" && v !== null;
    case "ov":
      return Array.isArray(v) && listOf(val).some((x) => v.map(String).includes(x));
    default:
      return true;
  }
}

/** "or=(a.eq.1,b.is.null)" and "and=(...)", nested. */
function group(row: Row, kind: "or" | "and", inner: string): boolean {
  const parts = splitTop(inner.replace(/^\(|\)$/g, "")).map((p) => p.trim());
  const one = (p: string) => {
    const m = p.match(/^(or|and)(\(.*\))$/);
    if (m) return group(row, m[1] as "or" | "and", m[2]!);
    const dot = p.indexOf(".");
    return test(row[p.slice(0, dot)], p.slice(dot + 1));
  };
  return kind === "or" ? parts.some(one) : parts.every(one);
}

const RESERVED = new Set(["select", "order", "limit", "offset", "on_conflict", "columns"]);
export function matches(row: Row, params: URLSearchParams): boolean {
  for (const [col, expr] of params) {
    if (RESERVED.has(col)) continue;
    if (col === "or" || col === "and") {
      if (!group(row, col, expr)) return false;
    } else if (!test(row[col], expr)) return false;
  }
  return true;
}

/** order=date.asc,start_time.desc.nullslast, then offset and limit. */
export function arrange(rows: Row[], params: URLSearchParams): Row[] {
  const order = params.get("order");
  let out = [...rows];
  if (order)
    out.sort((a, b) => {
      for (const part of order.split(",")) {
        const [col, dir = "asc", nulls] = part.split(".") as [string, string?, string?];
        const desc = dir === "desc";
        const nullsFirst = nulls ? nulls === "nullsfirst" : desc;
        const x = a[col];
        const y = b[col];
        if (x == null && y == null) continue;
        if (x == null) return nullsFirst ? -1 : 1;
        if (y == null) return nullsFirst ? 1 : -1;
        const c = typeof x === "number" ? x - Number(y) : String(x).localeCompare(String(y));
        if (c) return desc ? -c : c;
      }
      return 0;
    });
  const offset = Number(params.get("offset") ?? 0);
  const limit = params.get("limit");
  out = out.slice(offset, limit === null ? undefined : offset + Number(limit));
  return out;
}

/* ---------------- answering requests ---------------- */

const json = (body: unknown, status = 200) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
const fail = (e: DbError) =>
  json({ code: e.code, message: e.message, details: e.details, hint: null }, e.status);

const b64 = (o: unknown) =>
  btoa(JSON.stringify(o)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

function session(uid: string) {
  const exp = Math.floor(Date.now() / 1000) + 365 * 24 * 3600;
  const user = {
    id: uid,
    aud: "authenticated",
    role: "authenticated",
    email: "",
    phone: "",
    app_metadata: { provider: "device", providers: ["device"] },
    user_metadata: {},
    identities: [],
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    is_anonymous: false,
  };
  return {
    access_token: `${b64({ alg: "none", typ: "JWT" })}.${b64({ sub: uid, exp, role: "authenticated", aud: "authenticated" })}.device`,
    token_type: "bearer",
    expires_in: exp - Math.floor(Date.now() / 1000),
    expires_at: exp,
    refresh_token: `device-${uid}`,
    user,
  };
}

/** What signing up makes on the real server: a profile and preferences. */
function firstStart(uid: string) {
  if (!rowsOf("profiles").some((p) => p["id"] === uid))
    rowsOf("profiles").push(complete("profiles", { id: uid, name: "" }));
  if (!rowsOf("user_preferences").some((p) => p["user_id"] === uid))
    rowsOf("user_preferences").push(complete("user_preferences", { user_id: uid }));
  save();
}

function auth(url: URL, method: string, uid: string): Response {
  const path = url.pathname.replace(/^\/auth\/v1/, "");
  if (path === "/signup" || path === "/token") {
    firstStart(uid);
    return json(session(uid));
  }
  if (path === "/user" && method === "GET") return json(session(uid).user);
  if (path === "/logout") {
    leaveDeviceOnly();
    return new Response(null, { status: 204 });
  }
  return json(
    {
      code: "device_only",
      msg: "This plan lives on this device only. Sign out first to create an account.",
    },
    422,
  );
}

// tables whose rows only mean something on the server: links others open, feeds, reminders
const SERVER_ONLY = new Set([
  "shared_days",
  "shared_timetables",
  "calendar_feeds",
  "push_subscriptions",
]);

async function rest(req: Request, url: URL, uid: string): Promise<Response> {
  const rpc = url.pathname.match(/^\/rest\/v1\/rpc\/(\w+)$/);
  if (rpc) {
    const body = (await req.json().catch(() => ({}))) as Row;
    if (rpc[1] === "finish_live_task")
      return json(
        finishLiveTask(String(body["task_uuid"]), uid, body["finished_at"] as string | undefined),
      );
    // someone else's shared day or timetable is public: ask the real server, without our sign-in
    if (rpc[1] === "shared_day" || rpc[1] === "shared_timetable") return passThrough(req, body);
    if (rpc[1]!.startsWith("push_"))
      throw new DbError(400, "P0001", "Reminders on a locked phone need an account.");
    return json(null);
  }
  const table = url.pathname.split("/").pop()!;
  const params = url.searchParams;
  const prefer = req.headers.get("prefer") ?? "";
  const single = (req.headers.get("accept") ?? "").includes("vnd.pgrst.object");
  const represent = prefer.includes("return=representation");
  const rows = rowsOf(table);
  const reply = (list: Row[], status = 200) => {
    if (single) {
      if (list.length !== 1)
        throw new DbError(
          406,
          "PGRST116",
          "JSON object requested, multiple (or no) rows returned",
          `The result contains ${list.length} rows`,
        );
      return json(list[0], status);
    }
    return json(list, status);
  };

  if (req.method === "GET" || req.method === "HEAD")
    return reply(
      arrange(
        rows.filter((r) => matches(r, params)),
        params,
      ),
    );

  if (SERVER_ONLY.has(table)) throw new DbError(400, "P0001", NEEDS_ACCOUNT);

  if (req.method === "POST") {
    const body = (await req.json()) as Row | Row[];
    const upsert = /resolution=(merge|ignore)-duplicates/.exec(prefer)?.[1] ?? null;
    // without on_conflict an upsert matches on the primary key, as in PostgREST
    const keys = (params.get("on_conflict") ?? "id").split(",");
    const out: Row[] = [];
    for (const item of Array.isArray(body) ? body : [body]) {
      const same = (r: Row) => keys.every((k) => k in item && String(r[k]) === String(item[k]));
      const existing = rows.find(same);
      if (existing) {
        if (!upsert)
          throw new DbError(409, "23505", "duplicate key value violates unique constraint");
        if (upsert === "ignore") continue;
        const next = withRules(table, { ...existing, ...item });
        if ("updated_at" in existing) next["updated_at"] = new Date().toISOString();
        check(table, next, rows);
        Object.assign(existing, next);
        out.push(existing);
        continue;
      }
      const row = complete(table, item);
      check(table, row, rows);
      rows.push(row);
      out.push(row);
    }
    save();
    return represent ? reply(out, 201) : new Response(null, { status: 201 });
  }

  if (req.method === "PATCH") {
    const patch = (await req.json()) as Row;
    const hit = rows.filter((r) => matches(r, params));
    for (const r of hit) {
      const next = withRules(table, { ...r, ...patch });
      if ("updated_at" in r) next["updated_at"] = new Date().toISOString();
      check(table, next, rows);
      Object.assign(r, next);
    }
    save();
    return represent ? reply(hit) : new Response(null, { status: 204 });
  }

  if (req.method === "DELETE") {
    const gone = rows.filter((r) => matches(r, params));
    db()[table] = rows.filter((r) => !gone.includes(r));
    save();
    return represent ? reply(gone) : new Response(null, { status: 204 });
  }
  return json({});
}

/** The database's finish_live_task: done, timed, and a focus session recorded. */
function finishLiveTask(id: string, uid: string, finishedAt?: string): Row {
  const t = rowsOf("tasks").find((r) => r["id"] === id);
  if (!t) throw new DbError(400, "P0001", "Task unavailable");
  if (t["started_at"] == null || t["completed_at"] != null) return t;
  const resumed = t["resumed_at"] as string | null;
  const seconds =
    Number(t["elapsed_seconds"] ?? 0) +
    (resumed ? Math.max(0, Math.round((Date.now() - Date.parse(resumed)) / 1000)) : 0);
  const now = new Date();
  Object.assign(t, {
    status: "done",
    end_time: finishedAt ? `${finishedAt.slice(0, 5)}:00` : localTime(now),
    completed_at: now.toISOString(),
    resumed_at: null,
    elapsed_seconds: seconds,
    updated_at: now.toISOString(),
  });
  rowsOf("focus_sessions").push(
    complete("focus_sessions", {
      user_id: uid,
      task_id: t["id"],
      label: t["title"],
      started_at: t["started_at"],
      ended_at: now.toISOString(),
      duration_seconds: seconds,
      category_key: t["category_key"],
    }),
  );
  save();
  return t;
}

let realFetch: typeof fetch = (...args) => fetch(...args);

function passThrough(req: Request, body: Row): Promise<Response> {
  const headers = new Headers(req.headers);
  headers.delete("authorization");
  return realFetch(req.url, { method: "POST", headers, body: JSON.stringify(body) });
}

async function answer(req: Request, url: URL): Promise<Response> {
  const uid = readMode()!.uid;
  try {
    if (url.pathname.startsWith("/auth/v1/")) return auth(url, req.method, uid);
    if (url.pathname.startsWith("/rest/v1/")) return await rest(req, url, uid);
    throw new DbError(400, "P0001", NEEDS_ACCOUNT);
  } catch (e) {
    if (e instanceof DbError) return fail(e);
    if (e instanceof DOMException && e.name === "QuotaExceededError")
      return fail(
        new DbError(
          507,
          "P0001",
          "This device is out of space for DayFlow. Free some up, then try again.",
        ),
      );
    throw e;
  }
}

/** Puts device-only mode between the app and the network. Requests pass through untouched
 * while the mode is off. */
function install() {
  const original = window.fetch.bind(window);
  realFetch = original;
  const supabase = SUPA ? new URL(SUPA).origin : null;
  window.fetch = (input, init) => {
    if (!isDeviceOnly()) return original(input, init);
    const req = new Request(input, init);
    const url = new URL(req.url);
    if (supabase && url.origin === supabase) return answer(req, url);
    // DayFlow's server checks the sign-in, which only exists on this device
    if (url.origin === location.origin && url.pathname.startsWith("/_serverFn/"))
      return Promise.reject(new Error(NEEDS_ACCOUNT));
    return original(input, init);
  };
  // another tab changed the plan
  window.addEventListener("storage", (e) => {
    if (e.key === DB_KEY) cache = null;
  });
}

if (typeof window !== "undefined") install();
