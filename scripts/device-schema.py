"""Columns and their defaults for device-only mode, read from the database migrations.

Run after a migration changes a table:  python3 scripts/device-schema.py
Writes src/lib/device-schema.json: {table: {column: [kind, value, is_time]}}, kind being
"null", "value", "uuid", "now" or "today". scripts/check-planner.ts fails when it falls
behind the app's database types.
"""
import re, json, glob

# columns Lovable added outside these migrations, with what the app's types say about them
EXTRA = {
    "exams_deadlines": {"topics": ["value", [], False]},
    "mood_entries": {"energy": ["null", None, False]},
}
tables = {}
def default_of(spec):
    m = re.search(r"\bdefault\s+(.+?)(?:\s+(?:not null|null|check|references|unique|primary key|generated|constraint)\b|$)", spec, re.I)
    if not m: return ("null", None)
    d = m.group(1).strip().rstrip(",")
    dl = d.lower()
    if "gen_random_uuid" in dl: return ("uuid", None)
    if dl.startswith("now()") or "current_timestamp" in dl: return ("now", None)
    if dl.startswith("current_date"): return ("today", None)
    if dl in ("true", "false"): return ("value", dl == "true")
    if re.fullmatch(r"-?\d+(\.\d+)?", dl): return ("value", float(d) if "." in d else int(d))
    m2 = re.fullmatch(r"'(.*)'(::[a-z_\[\]. ]+)?", d, re.S | re.I)
    if m2:
        lit, cast = m2.group(1), (m2.group(2) or "").lower()
        if "json" in cast: return ("value", json.loads(lit))
        if cast.endswith("[]") or (lit.startswith("{") and lit.endswith("}") and "json" not in cast):
            inner = lit[1:-1]
            return ("value", [x.strip().strip('"') for x in inner.split(",")] if inner else [])
        return ("value", lit)
    return ("unknown", d)

def split_cols(body):
    parts, depth, cur, quoted = [], 0, "", False
    for ch in body:
        if ch == "'": quoted = not quoted
        if not quoted and ch == "(": depth += 1
        if not quoted and ch == ")": depth -= 1
        if ch == "," and depth == 0 and not quoted: parts.append(cur); cur = ""
        else: cur += ch
    parts.append(cur)
    return [p.strip() for p in parts if p.strip()]

for f in sorted(glob.glob("drizzle/migrations/*.sql")):
    sql = re.sub(r"--[^\n]*", "", open(f).read())
    for m in re.finditer(r"create table (?:if not exists )?(?:public\.)?([a-z_]+)\s*\((.*?)\);", sql, re.S | re.I):
        name, body = m.group(1), m.group(2)
        if name.startswith("private"): continue
        cols = {}
        for p in split_cols(body):
            w = p.split() + [""]
            if w[0].lower() in ("check", "unique", "primary", "constraint", "foreign", "exclude"): continue
            cols[w[0]] = list(default_of(p)) + [w[1].lower().startswith("time") and "zone" not in p.lower()[:40] and not w[1].lower().startswith("timestamp")]
        tables[name] = cols
    for m in re.finditer(r"alter table (?:if exists )?(?:only )?(?:public\.)?([a-z_]+)\s+(.*?);", sql, re.S | re.I):
        name, rest = m.group(1), m.group(2)
        for a in re.finditer(r"add column (?:if not exists )?([a-z_]+)\s+([^,]*(?:\([^)]*\)[^,]*)*)", rest, re.I):
            spec = a.group(2)
            tables.setdefault(name, {})[a.group(1)] = list(default_of(spec)) + [spec.split()[0].lower() == "time"]
for t, cols in EXTRA.items():
    tables.setdefault(t, {}).update(cols)
for t in tables:
    tables[t] = {c: v for c, v in tables[t].items() if re.fullmatch(r"[a-z_0-9]+", c)}
unknown = {(t, c): v[1] for t, cols in tables.items() for c, v in cols.items() if v[0] == "unknown"}
if unknown:
    raise SystemExit(f"defaults this script can't read yet: {unknown}")
with open("src/lib/device-schema.json", "w") as out:
    json.dump(tables, out, separators=(",", ":"), sort_keys=True)
    out.write("\n")
print(f"{len(tables)} tables written to src/lib/device-schema.json")
