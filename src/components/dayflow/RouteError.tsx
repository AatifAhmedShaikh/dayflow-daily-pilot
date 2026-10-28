import { useRouter } from "@tanstack/react-router";
import { useEffect } from "react";
import { reportLovableError } from "@/lib/lovable-error-reporting";

export default function RouteError({ error, reset }: { error: unknown; reset: () => void }) {
  const err = error instanceof Error ? error : new Error(String(error));
  console.error(err);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(err, { boundary: "tanstack_root_error_component" });
  }, [err]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-paper px-6">
      <div className="max-w-sm">
        <h1 className="text-[26px] font-extrabold leading-tight">This screen didn't load</h1>
        <p className="mt-2 text-[15px] text-inksoft">
          Something went wrong on our side. Try again, or go back to today.
        </p>
        <div className="mt-6 flex gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex h-11 items-center rounded-full bg-ink px-5 text-[14px] font-bold text-cream"
          >
            Try again
          </button>
          <button
            onClick={() => {
              router.navigate({ to: "/today" });
            }}
            className="inline-flex h-11 items-center rounded-full border-2 border-ink px-5 text-[14px] font-bold text-ink"
          >
            Back to today
          </button>
        </div>
      </div>
    </div>
  );
}
