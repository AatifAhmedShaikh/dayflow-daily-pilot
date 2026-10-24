import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  normalizeBlocks,
  normalizeDeadlines,
  normalizePeriods,
  normalizeTopics,
  type ParsedBlock,
  type ParsedDeadline,
  type ParsedPeriod,
  type ParsedTopic,
} from "@/lib/ocr-parse";

export type { ParsedBlock, ParsedDeadline, ParsedPeriod, ParsedTopic };

/** What the browser sends after reading a file: page images and/or extracted text. */
const Document = z
  .object({
    images: z
      .array(
        z
          .string()
          .regex(/^data:image\/(png|jpe?g|webp);base64,/)
          .max(8_000_000),
      )
      .max(8)
      .default([]),
    text: z.string().max(80_000).default(""),
  })
  .refine(
    (d) => d.images.length > 0 || d.text.trim().length > 0,
    "There was nothing to read in that file.",
  );

const TIMETABLE = `You read weekly timetables (photos, screenshots, scans or PDF pages of college or office schedules) and extract every scheduled block.
Return JSON only: {"blocks":[{"weekday":1,"title":"Computer Networks","start_time":"09:00","end_time":"10:30","location":"Room 204","type":"lecture"}]}
- weekday: 0=Sunday, 1=Monday … 6=Saturday. Grids may have days as columns or rows; abbreviations like "Mon", "M", "Tu" count.
- Times in 24-hour HH:MM. Convert am/pm. If a period number is used (e.g. "P3"), use the time printed for that period in the header or legend.
- A block that spans several periods or a merged cell is ONE block from the first start to the last end.
- If the same subject repeats on several days, output one block per day.
- title: the subject or meeting name as written (expand obvious codes only if the full name is shown somewhere on the page).
- location: room or place if shown, else null. type: one of class, lecture, meeting, office_hours, other (labs and tutorials are "class").
- Skip breaks, lunch, free periods and empty cells. Do not invent blocks; if a cell is unreadable, leave it out.`;

const SYLLABUS = `You turn a course syllabus, outline, table of contents or list of chapters into a study list someone can schedule.
Return JSON only: {"subject":"Database Systems","topics":[{"title":"Normalization (1NF to BCNF)","hours":3}]}
- One topic per unit, chapter or major theme, in the order it is taught. Fold tiny sub-points into their parent; split a very large unit into 2 or 3 parts.
- Between 3 and 30 topics. Keep the course's own wording, under 60 characters each.
- hours: realistic self-study time to learn and revise that topic properly for an exam (0.5 to 8), judged from how dense it looks.
- Ignore admin: grading, attendance, policies, contact details, office hours, textbook lists.
- subject: the course name if shown, else a short descriptive name.`;

const DEADLINES = (
  today: string,
) => `You read anything that lists due dates (assignment sheets, exam timetables, syllabus schedules, notices, emails, screenshots of a class portal, bills) and pull out every dated thing someone has to be ready for.
Return JSON only: {"deadlines":[{"title":"Database Systems final exam","date":"2026-11-24","time":"09:30","type":"exam"}]}
- date: YYYY-MM-DD. Today is ${today}. When no year is written, use the next time that date comes round.
- time: 24-hour HH:MM if one is shown, else null.
- type: one of exam, assignment, deadline, event, submission, presentation, interview, bill, milestone. Quizzes, tests, midterms and finals are exam; homework, labs and problem sets are assignment; reports, essays and projects handed in are submission.
- title: short and specific, with the course or subject if shown (e.g. "DBMS quiz 2", "OS lab report"), under 80 characters.
- One item per dated thing. Skip weekly class times, holidays and anything without a date. Don't invent dates: leave out anything you can't read.`;

const YEAR = (
  today: string,
  who: string,
) => `You read a whole-year calendar (a college or school academic calendar, a term calendar, an office holiday list) and list every dated period and day on it.
Return JSON only: {"periods":[{"title":"Term end exams · Term I","start":"2026-11-16","end":"2026-12-03","kind":"exam"}]}
- start and end: YYYY-MM-DD, end inclusive. A single day has end equal to start. Today is ${today}; when a date has no year, use the year the calendar covers.
- kind: term (a semester or term, first day to last), exam (tests, exams, re-exams, lab exams, assessment weeks), break (vacations, holidays, closures), event (anything else: orientation, results, fests, office events, the next year starting).
- A row with a start and an end date is ONE period. A "commencement of term" row with a start and an end is the term itself: name it after the term, e.g. "Odd semester (Term I)".
- Titles short and specific, under 60 characters, in the calendar's own words. When the same name appears in several terms, add the term, e.g. "Mid term test I · Term II".
- ${
  who
    ? `The calendar may have columns for different programs, years or groups. Use only the dates for: ${who}. Skip rows marked NA or not applicable for them.`
    : "If the calendar has columns for different programs, years or groups, use the first, most general one and skip rows marked NA."
}
- Skip anything without a date. Don't invent dates: leave out anything you can't read.`;

async function read(system: string, intro: string, doc: z.infer<typeof Document>) {
  const { aiJson } = await import("@/lib/ai.server");
  return aiJson(system, [
    { type: "text", text: intro },
    ...(doc.text.trim()
      ? [{ type: "text" as const, text: `Text found in the document:\n${doc.text}` }]
      : []),
    ...doc.images.map((url) => ({ type: "image_url" as const, image_url: { url } })),
  ]);
}

export const readTimetable = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => Document.parse(data))
  .handler(async ({ data }): Promise<{ blocks: ParsedBlock[] }> => {
    const raw = await read(TIMETABLE, "Extract every timetable block from this.", data);
    return { blocks: normalizeBlocks(raw) };
  });

export const readSyllabus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => Document.parse(data))
  .handler(async ({ data }): Promise<{ subject: string; topics: ParsedTopic[] }> => {
    const raw = await read(SYLLABUS, "Turn this syllabus into a study list.", data);
    return normalizeTopics(raw);
  });

export const readDeadlines = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    z.object({ doc: Document, today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).parse(data),
  )
  .handler(async ({ data }): Promise<{ deadlines: ParsedDeadline[] }> => {
    const raw = await read(DEADLINES(data.today), "List every deadline in this.", data.doc);
    return { deadlines: normalizeDeadlines(raw, data.today) };
  });

export const readYearCalendar = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    z
      .object({
        doc: Document,
        today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        who: z.string().max(120).default(""),
      })
      .parse(data),
  )
  .handler(async ({ data }): Promise<{ periods: ParsedPeriod[] }> => {
    const raw = await read(
      YEAR(data.today, data.who.trim()),
      "List every term, exam, break and event on this calendar.",
      data.doc,
    );
    return { periods: normalizePeriods(raw, data.today) };
  });
