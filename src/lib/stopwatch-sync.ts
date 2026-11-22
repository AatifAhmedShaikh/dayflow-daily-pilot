import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

import { useUi, useUpdateUi } from "@/lib/api";
import { keepStopwatch, useStopwatch } from "@/lib/stopwatch";

/**
 * Keeps the stopwatch the same on every device signed in to the account: a start, pause,
 * lap or reset here is saved to the settings, and a newer one made elsewhere is taken up.
 */
export function useStopwatchSync(onClockPage: boolean) {
  const { ui } = useUi();
  const updateUi = useUpdateUi();
  const qc = useQueryClient();
  const local = useStopwatch();
  const remote = ui.stopwatch;
  // coming back to the app on the clock page, or with a stopwatch going, reads the settings
  // again, so a change made on the other device a minute ago shows straight away
  const inUse = onClockPage || local.startedAt !== null || local.elapsed > 0;
  useEffect(() => {
    if (!inUse) return;
    const back = () => {
      if (document.visibilityState === "visible")
        void qc.invalidateQueries({ queryKey: ["prefs"] });
    };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [inUse, qc]);
  useEffect(() => {
    if (remote && (remote.at ?? 0) > (local.at ?? 0)) keepStopwatch(remote);
    else if ((local.at ?? 0) > (remote?.at ?? 0)) updateUi.save({ stopwatch: local });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when either side changes
  }, [remote?.at, local.at]);
}
