import { useQuery } from "@tanstack/react-query";
import {
  Cloud,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  CloudSun,
  Sun,
  type LucideIcon,
} from "lucide-react";

import type { Task } from "@/lib/api";
import { useUi } from "@/lib/api";
import { addDays } from "@/lib/time";
import { fetchForecast, rainClashes, skyKind, skyWord, type Sky } from "@/lib/weather";

const ICON: Record<Sky, LucideIcon> = {
  clear: Sun,
  partly: CloudSun,
  cloudy: Cloud,
  fog: CloudFog,
  rain: CloudRain,
  snow: CloudSnow,
  storm: CloudLightning,
};
// a wash of colour that matches the sky
const TONE: Record<Sky, string> = {
  clear: "from-amber/50 via-amber/15 to-cream text-ink",
  partly: "from-amber/35 via-sky/20 to-cream text-ink",
  cloudy: "from-inksoft/30 via-sky/15 to-cream text-ink",
  fog: "from-inksoft/25 via-line to-cream text-ink",
  rain: "from-sky/55 via-sky/20 to-cream text-ink",
  snow: "from-sky/20 via-cream to-cream text-ink",
  storm: "from-ink/30 via-sky/20 to-cream text-ink",
};

/** Today's weather as a small strip under the greeting, when it's switched on in Settings. */
export function WeatherLine({
  date,
  tasks,
  hour,
  tomorrow,
}: {
  date: string;
  tasks: Task[];
  hour: number;
  /** tomorrow's plans; from mid-afternoon they get a rain heads-up too */
  tomorrow?: Task[] | undefined;
}) {
  const { ui } = useUi();
  const at = ui.weather;
  const next = addDays(date, 1);
  const ahead = useQuery({
    queryKey: ["weather", at?.lat, at?.lon, next],
    enabled: !!at && !!tomorrow?.length && hour >= 15,
    staleTime: 30 * 60_000,
    retry: 1,
    queryFn: () => fetchForecast(at!.lat, at!.lon, next),
  });
  const forecast = useQuery({
    queryKey: ["weather", at?.lat, at?.lon, date],
    enabled: !!at,
    staleTime: 30 * 60_000,
    retry: 1,
    queryFn: () => fetchForecast(at!.lat, at!.lon, date),
  });
  const f = forecast.data;
  if (!at || !f || Number.isNaN(f.high)) return null;
  const sky = skyKind(f.code);
  const Icon = ICON[sky];
  const clashes = rainClashes(f, tasks);
  const later = ahead.data && tomorrow ? rainClashes(ahead.data, tomorrow) : [];
  const hours = Array.from({ length: 6 }, (_, i) => hour + 1 + i).filter(
    (h) => h < 24 && !Number.isNaN(f.temps[h] ?? NaN),
  );
  return (
    <section
      aria-label="Weather"
      className={`card overflow-hidden bg-gradient-to-r p-0 ${TONE[sky]}`}
    >
      <div className="flex items-center gap-4 p-4">
        <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-cream/70 shadow-sm">
          <Icon
            size={30}
            className={sky === "clear" || sky === "partly" ? "text-amber" : "text-sky"}
            aria-hidden
          />
        </span>
        <div className="shrink-0">
          <p className="font-display text-display font-extrabold leading-none tnum">
            {Number.isNaN(f.now) ? f.high : f.now}°
          </p>
          <p className="mt-1 text-meta font-semibold">{skyWord(f.code)}</p>
          <p className="text-meta text-inksoft tnum">
            High {f.high}° · Low {f.low}°
          </p>
        </div>
        {hours.length > 0 && (
          <ol
            className="ml-auto flex min-w-0 gap-1 overflow-x-auto [scrollbar-width:none]"
            aria-label="The next few hours"
          >
            {hours.map((h) => {
              const HourIcon = ICON[skyKind(f.codes[h] ?? 0)];
              return (
                <li
                  key={h}
                  className="flex w-12 shrink-0 flex-col items-center gap-0.5 rounded-xl bg-cream/60 py-1.5 text-label"
                >
                  <span className="text-inksoft tnum">{String(h).padStart(2, "0")}</span>
                  <HourIcon size={16} aria-hidden />
                  <span className="font-bold tnum">{f.temps[h]}°</span>
                  {(f.rain[h] ?? 0) >= 30 && <span className="text-sky tnum">{f.rain[h]}%</span>}
                </li>
              );
            })}
          </ol>
        )}
      </div>
      {clashes.slice(0, 2).map(({ task, chance }) => (
        <p
          key={task.id}
          className="flex items-center gap-1.5 border-t border-ink/10 bg-cream/60 px-4 py-2 text-body-sm font-semibold"
        >
          <CloudRain size={15} className="shrink-0 text-sky" aria-hidden />
          {chance}% chance of rain around {task.title}. Maybe move it or take it indoors.
        </p>
      ))}
      {later.slice(0, 2).map(({ task, chance }) => (
        <p
          key={`tomorrow-${task.id}`}
          className="flex items-center gap-1.5 border-t border-ink/10 bg-cream/60 px-4 py-2 text-body-sm font-semibold"
        >
          <CloudRain size={15} className="shrink-0 text-sky" aria-hidden />
          Tomorrow: {chance}% chance of rain around {task.title}. Worth a backup plan.
        </p>
      ))}
    </section>
  );
}
