/**
 * The one box on Today also logs things that already happened: money spent, a workout
 * done, something eaten. It only claims a line when it's clearly one of those, so
 * "Gym 6pm" or "Call mum tomorrow" still become tasks.
 */

export type QuickLog =
  | {
      type: "expense";
      amount: number;
      category: string;
      note: string | null;
      /** the currency typed with it ("$12", "10 euros"), when there was one */
      currency: string | null;
    }
  | { type: "workout"; kind: string; minutes: number; note: string | null }
  | { type: "food"; title: string; calories: number | null; protein: number | null };

const EXPENSE_WORDS: [string, RegExp][] = [
  [
    "Groceries",
    /\b(grocer(y|ies)|vegetables?|veggies|fruits?|milk|bigbasket|blinkit|zepto|instamart|kirana)\b/,
  ],
  [
    "Food",
    /\b(lunch|dinner|breakfast|brunch|coffee|tea|chai|snacks?|food|meal|zomato|swiggy|restaurant|cafe|pizza|burger|biryani|dosa)\b/,
  ],
  [
    "Travel",
    /\b(uber|ola|rapido|auto|cab|taxi|bus|train|metro|petrol|diesel|fuel|flight|parking|toll|travel)\b/,
  ],
  ["Rent", /\brent\b/],
  [
    "Bills",
    /\b(bills?|electricity|wifi|internet|broadband|recharge|phone|mobile|gas|water bill)\b/,
  ],
  ["Health", /\b(medicines?|pharmacy|doctor|hospital|clinic|chemist|dentist)\b/],
  ["Study", /\b(books?|course|fees|stationery|tuition|exam fee|notebook)\b/],
  ["Fun", /\b(movies?|netflix|spotify|games?|concert|party|outing|bowling)\b/],
  ["Shopping", /\b(clothes|shirt|shoes|amazon|flipkart|myntra|shopping|gift)\b/],
];

const WORKOUTS: [string, RegExp][] = [
  ["Walk", /\b(walk(ed|ing)?|hike|hiked|hiking)\b/],
  ["Yoga", /\b(yoga|stretch(ed|ing)?|pilates)\b/],
  [
    "Cardio",
    /\b(ran|run|running|jog(ged|ging)?|cycl(ed|ing)|bike|biked|swim|swam|swimming|cardio|hiit|skipping|zumba)\b/,
  ],
  ["Upper body", /\b(upper body|chest|arms|back day|shoulders|push day|pull day)\b/],
  ["Lower body", /\b(lower body|leg day|legs|squats)\b/],
  [
    "Sport",
    /\b(football|cricket|badminton|tennis|basketball|volleyball|table tennis|squash|played)\b/,
  ],
  ["Full body", /\b(gym|work(ed)? ?out|training|trained|lifted|weights|exercise[d]?|full body)\b/],
];

// a clock time or a day means it's being planned, so it's a task, not a log
const PLANNED =
  /\b(\d{1,2}(:\d{2})?\s*(am|pm)|at \d{1,2}(:\d{2})?|tomorrow|tonight|today at|next week|someday|(mon|tues|wednes|thurs|fri|satur|sun)day)\b/;

const MONEY =
  /(?:₹|rs\.?\s*|inr\s*|\$|€|£)\s*(\d+(?:[.,]\d{1,2})?)|(\d+(?:[.,]\d{1,2})?)\s*(?:₹|rs\b|rupees|inr\b|bucks|dollars|euros|pounds)/i;

const tidy = (s: string) =>
  s
    .replace(/\s+/g, " ")
    .replace(/^[\s,.:;-]+|[\s,.:;-]+$/g, "")
    .trim();

export function parseQuickLog(text: string): QuickLog | null {
  const line = ` ${text.trim().toLowerCase()} `;
  if (!line.trim()) return null;

  // spending: a currency, or "spent"/"paid" with a number
  const cash = line.match(MONEY);
  const verb = line.match(/\b(spent|paid|bought|cost)\b/);
  const bare = verb ? line.match(/\b(\d+(?:[.,]\d{1,2})?)\b/) : null;
  const amountText = cash ? (cash[1] ?? cash[2]) : bare?.[1];
  // "Buy milk 50 rs" or "Pay rent 15000" is something still to do, so it stays a task
  const todo = /^\s*(buy|pay|get|book|order|renew|send|transfer|top up)\b/.test(line) && !verb;
  if (amountText && (cash || verb) && !todo) {
    const amount = Number(amountText.replace(",", "."));
    if (amount > 0 && amount < 10_000_000) {
      const category = EXPENSE_WORDS.find(([, re]) => re.test(line))?.[0] ?? "Other";
      const note = tidy(
        text
          .replace(MONEY, " ")
          .replace(/\b(spent|paid|bought|cost)\b/gi, " ")
          .replace(new RegExp(`\\b${amountText.replace(".", "\\.")}\\b`), " ")
          .replace(/\b(on|for|at)\b\s*$/i, " ")
          .replace(/^\s*(on|for|at)\b/i, " "),
      );
      const said = (cash?.[0] ?? "").toLowerCase();
      const currency = /₹|rs|inr|rupee/.test(said)
        ? "INR"
        : /\$|bucks|dollar/.test(said)
          ? "USD"
          : /€|euro/.test(said)
            ? "EUR"
            : /£|pound/.test(said)
              ? "GBP"
              : null;
      return {
        type: "expense",
        amount: Math.round(amount * 100) / 100,
        category,
        note: note || null,
        currency,
      };
    }
  }

  // a workout: something active, how long, and not a plan for later
  const time = line.match(/\b(\d+(?:\.\d+)?)\s*(h|hr|hrs|hours?|m|min|mins|minutes?)\b/);
  const sport = WORKOUTS.find(([, re]) => re.test(line));
  if (time && sport && !PLANNED.test(line)) {
    const n = Number(time[1]);
    const minutes = Math.round(time[2]!.startsWith("h") ? n * 60 : n);
    if (minutes >= 1 && minutes <= 600) {
      const note = tidy(
        text.replace(new RegExp(time[0].trim(), "i"), " ").replace(/\bfor\b\s*$/i, " "),
      );
      // "ran" or "gym" alone says nothing the workout type doesn't
      const extra = tidy(
        note
          .toLowerCase()
          .replace(sport[1], " ")
          .replace(/\b(did|a|an|the|some|for)\b/g, " "),
      );
      return { type: "workout", kind: sport[0], minutes, note: extra ? note : null };
    }
  }

  // food: "ate ...", "had ... for lunch", or anything with calories in it
  const kcal = line.match(/\b(\d{2,4})\s*(kcal|cal|calories)\b/);
  const protein = line.match(/\b(\d{1,3}(?:\.\d)?)\s*g\s*(protein)?\b/);
  const ate = /\b(ate|eaten|eating)\b/.test(line);
  const hadMeal = /\bhad\b/.test(line) && /\b(breakfast|lunch|dinner|snacks?|brunch)\b/.test(line);
  if ((ate || hadMeal || kcal) && !PLANNED.test(line)) {
    let title = text;
    if (kcal) title = title.replace(new RegExp(kcal[0], "i"), " ");
    if (protein) title = title.replace(new RegExp(protein[0].replace(".", "\\."), "i"), " ");
    title = tidy(
      title
        .replace(/\b(i\s+)?(ate|eaten|eating|had)\b/gi, " ")
        .replace(/\b(for|at)\s+(breakfast|lunch|dinner|brunch|a snack|snacks?)\b/gi, " ")
        .replace(/\bwith\s*$/i, " "),
    );
    if (title) {
      const cal = kcal ? Number(kcal[1]) : null;
      return {
        type: "food",
        title: title[0]!.toUpperCase() + title.slice(1),
        calories: cal !== null && cal <= 5000 ? cal : null,
        protein: protein ? Math.min(500, Number(protein[1])) : null,
      };
    }
  }
  return null;
}
