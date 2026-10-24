import type { CalendarEvent } from "@/lib/calendar";

/**
 * Public holidays and festivals for the country someone is in, from Google's public
 * holiday calendars. Each event's description says whether it's a public holiday or
 * an observance (festivals, religious days and the like).
 */

export type Holiday = {
  id: string;
  title: string;
  /** first day, and the exclusive last day */
  date: string;
  end: string;
  kind: "public" | "festival";
  /** what it is, when it comes from your year calendar rather than a holiday calendar */
  note?: string;
};

/** ISO country code → the name Google uses in its holiday calendar address, where it differs. */
const GOOGLE_NAMES: Record<string, string> = {
  at: "austrian",
  au: "australian",
  bg: "bulgarian",
  br: "brazilian",
  ca: "canadian",
  cn: "china",
  cz: "czech",
  de: "german",
  dk: "danish",
  es: "spain",
  fi: "finnish",
  fr: "french",
  gb: "uk",
  gr: "greek",
  hk: "hong_kong",
  hr: "croatian",
  hu: "hungarian",
  id: "indonesian",
  ie: "irish",
  il: "jewish",
  in: "indian",
  it: "italian",
  jp: "japanese",
  kr: "south_korea",
  lt: "lithuanian",
  lv: "latvian",
  mx: "mexican",
  my: "malaysia",
  nl: "dutch",
  no: "norwegian",
  nz: "new_zealand",
  ph: "philippines",
  pl: "polish",
  pt: "portuguese",
  ro: "romanian",
  ru: "russian",
  sa: "saudiarabian",
  se: "swedish",
  sg: "singapore",
  si: "slovenian",
  sk: "slovak",
  tr: "turkish",
  tw: "taiwan",
  ua: "ukrainian",
  us: "usa",
  vn: "vietnamese",
  za: "sa",
};

/** Countries with a Google holiday calendar (the rest use their ISO code in the address). */
export const HOLIDAY_COUNTRIES = (
  "ae af al am ar at au az ba bb bd be bg bh bn bo br bs bt bw by bz ca ch cl cm cn co cr cu " +
  "cy cz de dk do dz ec ee eg es et fi fj fr gb ge gh gr gt hk hn hr ht hu id ie il in iq ir is " +
  "it jm jo jp ke kg kh kr kw kz la lb lk lt lu lv ly ma md me mg mk mm mn mt mu mv mw mx my mz " +
  "na ng ni nl no np nz om pa pe pg ph pk pl pr pt py qa ro rs ru rw sa se sg si sk sn sv sy th " +
  "tj tn tr tt tw tz ua ug us uy uz ve vn ye za zm zw"
).split(" ");

export function holidayCalendarUrl(country: string): string {
  const id = `en.${GOOGLE_NAMES[country] ?? country}#holiday@group.v.calendar.google.com`;
  return `https://calendar.google.com/calendar/ical/${encodeURIComponent(id)}/public/basic.ics`;
}

/** Time zones that tell us the country. A zone not listed falls back to the device's language region. */
const ZONES: Record<string, string> = Object.fromEntries(
  (
    "Asia/Kolkata:in Asia/Calcutta:in Asia/Karachi:pk Asia/Dhaka:bd Asia/Colombo:lk " +
    "Asia/Kathmandu:np Asia/Katmandu:np Asia/Dubai:ae Asia/Riyadh:sa Asia/Qatar:qa " +
    "Asia/Kuwait:kw Asia/Bahrain:bh Asia/Muscat:om Asia/Singapore:sg Asia/Kuala_Lumpur:my " +
    "Asia/Kuching:my Asia/Jakarta:id Asia/Makassar:id Asia/Jayapura:id Asia/Manila:ph " +
    "Asia/Bangkok:th Asia/Ho_Chi_Minh:vn Asia/Saigon:vn Asia/Shanghai:cn Asia/Urumqi:cn " +
    "Asia/Hong_Kong:hk Asia/Taipei:tw Asia/Tokyo:jp Asia/Seoul:kr Asia/Jerusalem:il " +
    "Asia/Tel_Aviv:il Asia/Amman:jo Asia/Beirut:lb Asia/Baghdad:iq Asia/Tehran:ir " +
    "Asia/Kabul:af Asia/Tashkent:uz Asia/Almaty:kz Asia/Yangon:mm Asia/Phnom_Penh:kh " +
    "Asia/Thimphu:bt Indian/Maldives:mv Europe/London:gb Europe/Dublin:ie Europe/Paris:fr " +
    "Europe/Berlin:de Europe/Madrid:es Atlantic/Canary:es Europe/Rome:it Europe/Amsterdam:nl " +
    "Europe/Brussels:be Europe/Zurich:ch Europe/Vienna:at Europe/Stockholm:se Europe/Oslo:no " +
    "Europe/Copenhagen:dk Europe/Helsinki:fi Europe/Warsaw:pl Europe/Lisbon:pt Europe/Athens:gr " +
    "Europe/Istanbul:tr Europe/Moscow:ru Europe/Kyiv:ua Europe/Kiev:ua Europe/Prague:cz " +
    "Europe/Budapest:hu Europe/Bucharest:ro Europe/Sofia:bg Europe/Belgrade:rs Europe/Zagreb:hr " +
    "Europe/Ljubljana:si Europe/Bratislava:sk Europe/Vilnius:lt Europe/Riga:lv Europe/Tallinn:ee " +
    "Africa/Cairo:eg Africa/Lagos:ng Africa/Nairobi:ke Africa/Johannesburg:za " +
    "Africa/Casablanca:ma Africa/Accra:gh Africa/Addis_Ababa:et Africa/Dar_es_Salaam:tz " +
    "Africa/Kampala:ug Africa/Algiers:dz Africa/Tunis:tn America/New_York:us America/Chicago:us " +
    "America/Denver:us America/Los_Angeles:us America/Phoenix:us America/Anchorage:us " +
    "America/Detroit:us Pacific/Honolulu:us America/Toronto:ca America/Vancouver:ca " +
    "America/Edmonton:ca America/Winnipeg:ca America/Halifax:ca America/St_Johns:ca " +
    "America/Regina:ca America/Mexico_City:mx America/Monterrey:mx America/Tijuana:mx " +
    "America/Cancun:mx America/Sao_Paulo:br America/Manaus:br America/Fortaleza:br " +
    "America/Recife:br America/Bahia:br America/Argentina/Buenos_Aires:ar " +
    "America/Buenos_Aires:ar America/Santiago:cl America/Bogota:co America/Lima:pe " +
    "America/Caracas:ve America/Montevideo:uy America/Puerto_Rico:pr Australia/Sydney:au " +
    "Australia/Melbourne:au Australia/Brisbane:au Australia/Perth:au Australia/Adelaide:au " +
    "Australia/Hobart:au Australia/Darwin:au Pacific/Auckland:nz"
  )
    .split(" ")
    .map((pair) => pair.split(":") as [string, string]),
);

/** Best guess at the country this device is in: its time zone first, then its language region. */
export function detectCountry(): string | null {
  try {
    const zone = ZONES[Intl.DateTimeFormat().resolvedOptions().timeZone];
    if (zone) return zone;
    for (const tag of typeof navigator === "undefined" ? [] : navigator.languages) {
      const region = new Intl.Locale(tag).maximize().region?.toLowerCase();
      if (region && HOLIDAY_COUNTRIES.includes(region)) return region;
    }
  } catch {
    /* older browsers: no guess */
  }
  return null;
}

export const countryName = (code: string) => {
  try {
    return new Intl.DisplayNames(undefined, { type: "region" }).of(code.toUpperCase()) ?? code;
  } catch {
    return code.toUpperCase();
  }
};

/** All-day events from a holiday calendar, sorted, optionally without festivals and observances. */
export function toHolidays(events: CalendarEvent[], festivals: boolean): Holiday[] {
  return events
    .filter((e) => e.allDay)
    .map((e) => ({
      id: e.id,
      title: e.title,
      date: e.start,
      end: e.end,
      // Google marks government holidays "Public holiday"; anything else is an observance
      kind: !e.note || /public holiday/i.test(e.note) ? ("public" as const) : ("festival" as const),
    }))
    .filter((h) => festivals || h.kind === "public");
}

export const holidaysOn = (list: Holiday[], date: string) =>
  list.filter((h) => h.date <= date && date < h.end);
