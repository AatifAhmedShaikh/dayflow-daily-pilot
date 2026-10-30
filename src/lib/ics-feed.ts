export type FeedData = {
  tasks: {
    id: string;
    title: string;
    date: string;
    start: string | null;
    end: string | null;
    done: boolean;
    note: string | null;
  }[];
  deadlines: { id: string; title: string; date: string; time: string | null; type: string }[];
};

const esc = (s: string) =>
  s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const day = (iso: string) => iso.replace(/-/g, "");
// no time zone on purpose: a plan made for 6pm shows at 6pm wherever the calendar is
const local = (iso: string, hhmm: string) => `${day(iso)}T${hhmm.slice(0, 5).replace(":", "")}00`;
const nextDay = (iso: string) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};
const plus = (hhmm: string, minutes: number) => {
  const m = Math.min(
    23 * 60 + 59,
    Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5)) + minutes,
  );
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

/** Lines longer than 75 bytes are folded, as the iCalendar format requires. */
function fold(line: string): string {
  const out: string[] = [];
  let rest = line;
  while (new TextEncoder().encode(rest).length > 74) {
    let cut = 70;
    while (new TextEncoder().encode(rest.slice(0, cut)).length > 74) cut--;
    out.push(rest.slice(0, cut));
    rest = ` ${rest.slice(cut)}`;
  }
  out.push(rest);
  return out.join("\r\n");
}

/** The plan and deadlines as an .ics calendar that Google, Outlook and Apple can subscribe to. */
export function buildFeed(data: FeedData, now = new Date()): string {
  const stamp = now.toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//DayFlow//Plan//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:DayFlow",
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
    "X-PUBLISHED-TTL:PT1H",
  ];
  const event = (uid: string, summary: string, when: string[], note?: string | null) =>
    lines.push(
      "BEGIN:VEVENT",
      `UID:${uid}@dayflow`,
      `DTSTAMP:${stamp}`,
      ...when,
      `SUMMARY:${esc(summary)}`,
      ...(note ? [`DESCRIPTION:${esc(note)}`] : []),
      "END:VEVENT",
    );
  for (const t of data.tasks) {
    const when =
      t.start && t.end
        ? [`DTSTART:${local(t.date, t.start)}`, `DTEND:${local(t.date, t.end)}`]
        : [`DTSTART;VALUE=DATE:${day(t.date)}`, `DTEND;VALUE=DATE:${day(nextDay(t.date))}`];
    event(`task-${t.id}`, `${t.done ? "✓ " : ""}${t.title}`, when, t.note);
  }
  for (const d of data.deadlines) {
    const when = d.time
      ? [`DTSTART:${local(d.date, d.time)}`, `DTEND:${local(d.date, plus(d.time, 15))}`]
      : [`DTSTART;VALUE=DATE:${day(d.date)}`, `DTEND;VALUE=DATE:${day(nextDay(d.date))}`];
    event(
      `deadline-${d.id}`,
      `Due: ${d.title} (${d.type.charAt(0).toUpperCase()}${d.type.slice(1)})`,
      when,
    );
  }
  lines.push("END:VCALENDAR");
  return `${lines.map(fold).join("\r\n")}\r\n`;
}
