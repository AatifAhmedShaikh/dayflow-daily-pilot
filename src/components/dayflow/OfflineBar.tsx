import { useIsMutating } from "@tanstack/react-query";
import { CloudOff } from "lucide-react";
import { useSyncExternalStore } from "react";

const subscribe = (cb: () => void) => {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
};

/** Says when there's no signal, and that changes made now are kept and sent once it's back. */
export function OfflineBar() {
  const online = useSyncExternalStore(
    subscribe,
    () => navigator.onLine,
    () => true,
  );
  const waiting = useIsMutating();
  if (online) return null;
  return (
    <div
      role="status"
      className="mb-5 flex items-start gap-3 rounded-2xl border border-line bg-sand px-4 py-3 text-body-sm"
    >
      <CloudOff size={18} className="mt-0.5 shrink-0 text-inksoft" aria-hidden />
      <p className="min-w-0 flex-1 leading-snug">
        <span className="font-semibold">You're offline.</span> You're seeing what was last loaded on
        this device.{" "}
        {waiting > 0
          ? `${waiting} ${waiting === 1 ? "change is" : "changes are"} saved on this device and will be sent when you're back online, even if you close DayFlow.`
          : "Changes you make now are saved on this device and sent when you're back online."}
      </p>
    </div>
  );
}
