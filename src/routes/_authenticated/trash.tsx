import { createFileRoute } from "@tanstack/react-router";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";

import { AppShell, PageHeader } from "@/components/dayflow/AppShell";
import { DFButton } from "@/components/dayflow/Button";
import { EmptyState, LoadingRows } from "@/components/dayflow/States";
import { useTrash, useTrashMutations, type Task } from "@/lib/api";
import { fmtTime, isoDate, longDate } from "@/lib/time";

export const Route = createFileRoute("/_authenticated/trash")({
  head: () => ({
    meta: [
      { title: "Recently deleted | DayFlow" },
      {
        name: "description",
        content: "Tasks you deleted in the last 30 days, ready to bring back.",
      },
    ],
  }),
  component: TrashPage,
});

function TrashPage() {
  const trash = useTrash();
  const m = useTrashMutations();
  const items = trash.data ?? [];
  return (
    <AppShell>
      <div className="space-y-6 sm:space-y-8">
        <PageHeader
          eyebrow="Settings"
          title="Recently deleted"
          subtitle="Deleted tasks stay here for 30 days, so nothing is gone by mistake."
          action={
            items.length > 0 && (
              <DFButton
                size="sm"
                variant="quiet"
                onClick={() => m.forget.mutate("all", { onSuccess: () => toast("Emptied.") })}
              >
                Empty
              </DFButton>
            )
          }
        />
        {trash.isLoading ? (
          <LoadingRows label="Loading what you deleted" rows={3} />
        ) : !items.length ? (
          <EmptyState icon={Trash2} title="Nothing deleted lately">
            When you delete a task it waits here for 30 days in case you want it back.
          </EmptyState>
        ) : (
          <ul className="card divide-y divide-line">
            {items.map((item) => {
              const t = item.data as unknown as Task;
              const left = 30 - Math.floor((Date.now() - Date.parse(item.deleted_at)) / 86_400_000);
              return (
                <li key={item.id} className="flex flex-wrap items-center gap-3 px-5 py-3.5">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{t.title}</span>
                    <span className="block text-meta text-inksoft">
                      {longDate(t.date)}
                      {t.start_time ? `, ${fmtTime(t.start_time)}` : ""} · deleted{" "}
                      {isoDate(new Date(item.deleted_at)) === isoDate()
                        ? "today"
                        : longDate(isoDate(new Date(item.deleted_at)))}
                      {` · ${Math.max(1, left)} ${left === 1 ? "day" : "days"} left`}
                    </span>
                  </span>
                  <DFButton
                    size="sm"
                    onClick={() =>
                      m.restore.mutate(item, {
                        onSuccess: () => toast.success(`${t.title} is back.`),
                      })
                    }
                  >
                    Restore
                  </DFButton>
                  <DFButton size="sm" variant="quiet" onClick={() => m.forget.mutate(item.id)}>
                    Delete for good
                  </DFButton>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </AppShell>
  );
}
