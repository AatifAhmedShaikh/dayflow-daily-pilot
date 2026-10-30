import { Link, useLocation } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { secondsLeft, useFocusState } from "@/lib/focus-timer";

const mmss = (s: number) =>
  `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;

/** A running focus countdown, visible from every page so you never wonder if it's still going. */
export function FocusBar() {
  const focus = useFocusState();
  const { pathname } = useLocation();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!focus) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [focus]);
  if (!focus || pathname.startsWith("/focus")) return null;
  const left = secondsLeft(focus, now);
  return (
    <Link
      to="/focus"
      aria-label="Focus timer"
      className="mb-5 flex items-center gap-2.5 rounded-2xl border border-sky/30 bg-sky/10 py-2.5 pl-3.5 pr-4"
    >
      <span
        className={`size-2.5 shrink-0 rounded-full ${focus.endsAt === null ? "bg-inksoft" : "animate-pulse bg-sky"}`}
        aria-hidden
      />
      <span className="min-w-0 flex-1 truncate text-body-sm font-bold">
        Focus{focus.label ? `: ${focus.label}` : ""}
      </span>
      <span className="text-body-sm font-semibold tnum">
        {left === 0
          ? "Time's up"
          : focus.endsAt === null
            ? `${mmss(left)} paused`
            : `${mmss(left)} left`}
      </span>
    </Link>
  );
}
