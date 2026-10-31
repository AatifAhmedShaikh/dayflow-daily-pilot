import type { Task } from "@/lib/api";
import { taskSpan } from "@/lib/scheduler";

/** Today's forecast from Open-Meteo: free, no key, and only rough coordinates leave the device. */
export type Forecast = {
  now: number;
  high: number;
  low: number;
  /** chance of rain (percent) for each hour, 0 to 23 */
  rain: number[];
  code: number;
};

export async function fetchForecast(lat: number, lon: number, date: string): Promise<Forecast> {
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
    `&hourly=precipitation_probability&daily=temperature_2m_max,temperature_2m_min` +
    `&current=temperature_2m,weather_code&timezone=auto&start_date=${date}&end_date=${date}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error("The weather service didn't answer.");
  const j = (await res.json()) as {
    current?: { temperature_2m?: number; weather_code?: number };
    daily?: { temperature_2m_max?: number[]; temperature_2m_min?: number[] };
    hourly?: { precipitation_probability?: (number | null)[] };
  };
  return {
    now: Math.round(j.current?.temperature_2m ?? NaN),
    high: Math.round(j.daily?.temperature_2m_max?.[0] ?? NaN),
    low: Math.round(j.daily?.temperature_2m_min?.[0] ?? NaN),
    rain: (j.hourly?.precipitation_probability ?? []).slice(0, 24).map((p) => p ?? 0),
    code: j.current?.weather_code ?? 0,
  };
}

/** A word for the sky, from the WMO weather code Open-Meteo uses. */
export function skyWord(code: number): string {
  if (code === 0) return "Clear";
  if (code <= 3) return "Partly cloudy";
  if (code <= 48) return "Foggy";
  if (code <= 67 || (code >= 80 && code <= 82)) return "Rain";
  if (code <= 77 || code === 85 || code === 86) return "Snow";
  return "Storms";
}

const OUTDOOR =
  /\b(run|running|jog|walk|hike|cycle|cycling|bike|football|cricket|tennis|park|outside|outdoor|picnic|swim)\b/i;

/** Plans that might mind the rain: outdoor-sounding ones in an hour with a 60% chance or more. */
export function rainClashes(forecast: Forecast, tasks: Task[]): { task: Task; chance: number }[] {
  return tasks.flatMap((t) => {
    const span = taskSpan(t);
    if (!span || t.status !== "planned" || !OUTDOOR.test(t.title)) return [];
    const hours = forecast.rain.slice(Math.floor(span.start / 60), Math.ceil(span.end / 60));
    const chance = Math.max(0, ...hours);
    return chance >= 60 ? [{ task: t, chance }] : [];
  });
}
