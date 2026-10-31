import { useQuery } from "@tanstack/react-query";
import { CloudRain } from "lucide-react";

import type { Task } from "@/lib/api";
import { useUi } from "@/lib/api";
import { fetchForecast, rainClashes, skyWord } from "@/lib/weather";

/** The day's weather under the greeting, and a word if rain lines up with outdoor plans. */
export function WeatherLine({ date, tasks }: { date: string; tasks: Task[] }) {
  const { ui } = useUi();
  const at = ui.weather;
  const forecast = useQuery({
    queryKey: ["weather", at?.lat, at?.lon, date],
    enabled: !!at,
    staleTime: 30 * 60_000,
    retry: 1,
    queryFn: () => fetchForecast(at!.lat, at!.lon, date),
  });
  const f = forecast.data;
  if (!at || !f || Number.isNaN(f.high)) return null;
  const clashes = rainClashes(f, tasks);
  return (
    <div className="space-y-1 text-body-sm">
      <p className="text-inksoft tnum">
        {skyWord(f.code)}
        {Number.isNaN(f.now) ? "" : `, ${f.now}°`} · high {f.high}°, low {f.low}°
      </p>
      {clashes.slice(0, 2).map(({ task, chance }) => (
        <p key={task.id} className="flex items-center gap-1.5 font-semibold text-ink">
          <CloudRain size={15} className="shrink-0 text-sky" aria-hidden />
          {chance}% chance of rain around {task.title}. Maybe move it or take it indoors.
        </p>
      ))}
    </div>
  );
}
