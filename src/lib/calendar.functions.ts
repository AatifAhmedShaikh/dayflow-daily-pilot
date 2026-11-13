import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { expandEvents, icalUrl, providerOf, schoolFeedUrl } from "@/lib/calendar";

const DAY = 86_400_000;

const Input = z.object({
  url: z.string().max(2000),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

/**
 * Reads someone's Google or Outlook calendar through the private iCal address they
 * pasted in Settings (and the holiday calendars). Browsers can't fetch those addresses
 * themselves, so the server does. Only Google Calendar and Outlook calendar addresses
 * are accepted (redirects included), so this can't be pointed anywhere else, and it
 * never touches DayFlow's own data.
 */
export const readCalendar = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => Input.parse(data))
  .handler(async ({ data }) => {
    let url = icalUrl(data.url);
    const from = Date.parse(data.from);
    const to = Date.parse(data.to);
    if (!url) throw new Error("That isn't a Google Calendar or Outlook calendar address.");
    const who = providerOf(url) === "google" ? "Google" : "Outlook";
    if (!(to > from) || to - from > 62 * DAY) throw new Error("Pick a shorter date range.");

    let res: Response | null = null;
    for (let hop = 0; hop < 4 && url; hop++) {
      res = await fetch(url, {
        redirect: "manual",
        headers: { accept: "text/calendar" },
        signal: AbortSignal.timeout(15_000),
      });
      if (res.status < 300 || res.status >= 400) break;
      url = icalUrl(new URL(res.headers.get("location") ?? "", url).href);
      res = null;
    }
    if (!res) throw new Error(`${who} sent that calendar somewhere DayFlow doesn't read from.`);
    if (res.status === 404)
      throw new Error(`${who} couldn't find that calendar. Copy the address again.`);
    if (res.status === 401 || res.status === 403)
      throw new Error(
        who === "Google"
          ? "Google refused that address. Use the secret address in iCal format."
          : "Outlook refused that address. Publish the calendar again and copy the ICS link.",
      );
    if (!res.ok) throw new Error(`${who} didn't answer (error ${res.status}). Try again soon.`);
    const ics = await res.text();
    if (ics.length > 20_000_000) throw new Error("That calendar is too big to read.");
    if (!ics.includes("BEGIN:VCALENDAR")) throw new Error("That address didn't return a calendar.");
    // a day either side, so every time zone's version of these dates is covered
    return expandEvents(ics, from - DAY, to + 2 * DAY);
  });

/**
 * Reads a course site's calendar feed (Canvas, Moodle, Blackboard, Brightspace) for the
 * next six months, so assignments and exams can go on the Deadlines board in one go.
 * Only those systems' feed addresses are fetched, redirects included.
 */
export const readSchoolFeed = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    z
      .object({ url: z.string().max(2000), from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) })
      .parse(data),
  )
  .handler(async ({ data }) => {
    let url = schoolFeedUrl(data.url);
    if (!url)
      throw new Error("That isn't a Canvas, Moodle, Blackboard or Brightspace calendar link.");
    let res: Response | null = null;
    for (let hop = 0; hop < 4 && url; hop++) {
      res = await fetch(url, {
        redirect: "manual",
        headers: { accept: "text/calendar" },
        signal: AbortSignal.timeout(15_000),
      });
      if (res.status < 300 || res.status >= 400) break;
      url = schoolFeedUrl(new URL(res.headers.get("location") ?? "", url).href);
      res = null;
    }
    if (!res) throw new Error("That link sent DayFlow somewhere it doesn't read from.");
    if (res.status === 401 || res.status === 403 || res.status === 404)
      throw new Error("Your course site refused that link. Copy the calendar feed link again.");
    if (!res.ok) throw new Error(`Your course site didn't answer (error ${res.status}).`);
    const ics = await res.text();
    if (ics.length > 20_000_000) throw new Error("That calendar is too big to read.");
    if (!ics.includes("BEGIN:VCALENDAR")) throw new Error("That link didn't return a calendar.");
    const from = Date.parse(data.from);
    return expandEvents(ics, from - DAY, from + 183 * DAY).events;
  });
