import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { AppShell, PageHeader } from "@/components/dayflow/AppShell";
import { DFButton } from "@/components/dayflow/Button";
import {
  useAllDeadlines,
  useBlocks,
  useDeadlineMutations,
  useProfile,
  useTaskMutations,
  useTasks,
  type Deadline,
} from "@/lib/api";
import { TaskDialog, emptyDraft, draftFromTask, type TaskDraft } from "@/components/dayflow/TaskDialog";
import { CategoryLabel } from "@/components/dayflow/Categories";
import { useCategories } from "@/lib/categories";
import { blocksForDate, buildRevisionPlan } from "@/lib/scheduler";
import { addDays, daysUntil, fmtTime, isoDate, longDate, parseISODate } from "@/lib/time";

export const Route = createFileRoute("/_authenticated/month")({
  head: () => ({
    meta: [
      { title: "Month & exams — DayFlow" },
      { name: "description", content: "Exams, deadlines and the revision they need." },
      { property: "og:title", content: "Month & exams — DayFlow" },
      { property: "og:description", content: "Exams, deadlines and the revision they need." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: MonthPage,
});

function monthGrid(anchor: string) {
  const d = parseISODate(anchor);
  const first = new Date(d.getFullYear(), d.getMonth(), 1);
  const startPad = first.getDay();
  const days: (string | null)[] = Array.from({ length: startPad }, () => null);
  const daysInMonth = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  for (let i = 1; i <= daysInMonth; i++) {
    days.push(isoDate(new Date(d.getFullYear(), d.getMonth(), i)));
  }
  return days;
}

function MonthPage() {
  const [anchor, setAnchor] = useState(isoDate());
  const [selected,setSelected]=useState<string|null>(null);
  const [draft,setDraft]=useState<TaskDraft|null>(null);
  const categories=useCategories();
  const monthDate=parseISODate(anchor);
  const monthFirst=isoDate(new Date(monthDate.getFullYear(),monthDate.getMonth(),1));
  const monthLast=isoDate(new Date(monthDate.getFullYear(),monthDate.getMonth()+1,0));
  const monthTasks=useTasks(monthFirst,monthLast);
  const profile = useProfile();
  const blocks = useBlocks();
  const deadlines = useAllDeadlines();
  const deadlineM = useDeadlineMutations();
  const taskM = useTaskMutations();
  const horizonTasks = useTasks(isoDate(), addDays(isoDate(), 60));

  const grid = useMemo(() => monthGrid(anchor), [anchor]);
  const monthLabel = parseISODate(anchor).toLocaleDateString("en-GB", {
    month: "long",
    year: "numeric",
  });

  const wake = fmtTime(profile.data?.wake_time) || "07:00";
  const sleep = fmtTime(profile.data?.sleep_time) || "23:00";

  const byDate = useMemo(() => {
    const map: Record<string, Deadline[]> = {};
    for (const d of deadlines.data ?? []) (map[d.date] ??= []).push(d);
    return map;
  }, [deadlines.data]);

  const upcoming = (deadlines.data ?? []).filter((d) => daysUntil(d.date) >= 0);

  function plan(d: Deadline) {
    const grouped: Record<string, NonNullable<typeof horizonTasks.data>> = {};
    for (const t of horizonTasks.data ?? []) (grouped[t.date] ??= []).push(t);

    const plan = buildRevisionPlan(d, blocks.data ?? [], grouped, wake, sleep);
    if (!plan.length) {
      toast.error("There isn't enough free time before that date to plan revision.");
      return;
    }
    taskM.createMany.mutate(
      plan.map((p) => ({
        title: p.title,
        date: p.date,
        start_time: p.start_time,
        end_time: p.end_time,
        category: "study" as const,
        source: "exam_plan" as const,
        status: "planned" as const,
        priority: 1,
      })),
      {
        onSuccess: () =>
          toast.success(`${plan.length} revision blocks added around your fixed commitments.`),
      },
    );
  }

  function saveDraft(d:TaskDraft) {
    if(d.start_time>=d.end_time){toast.error("The end time needs to be after the start time.");return;}
    const {id,...payload}=d;
    if(id)taskM.update.mutate({id,...payload},{onSuccess:()=>setDraft(null),onError:e=>toast.error(e.message)});
    else taskM.create.mutate({...payload,status:"planned",source:"manual"},{onSuccess:()=>setDraft(null),onError:e=>toast.error(e.message)});
  }
  return (
    <AppShell>
      <div className="space-y-7">
        <PageHeader eyebrow="The bigger picture" title={monthLabel} />

        <div className="flex flex-wrap items-center gap-2">
          <DFButton
            variant="quiet"
            size="sm"
            onClick={() => {
              const d = parseISODate(anchor);
              setAnchor(isoDate(new Date(d.getFullYear(), d.getMonth() - 1, 1)));
            }}
          >
            ← Previous
          </DFButton>
          <DFButton variant="quiet" size="sm" onClick={() => setAnchor(isoDate())}>
            This month
          </DFButton>
          <DFButton
            variant="quiet"
            size="sm"
            onClick={() => {
              const d = parseISODate(anchor);
              setAnchor(isoDate(new Date(d.getFullYear(), d.getMonth() + 1, 1)));
            }}
          >
            Next →
          </DFButton>
        </div>

        <section>
          <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-bold uppercase tracking-wider text-inksoft">
            {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => (
              <span key={i}>{d}</span>
            ))}
          </div>
          <div className="mt-1 grid grid-cols-7 gap-1">
            {grid.map((date, i) =>
              date === null ? (
                <span key={`pad-${i}`} />
              ) : (
                <DFButton
                  key={date} variant="ghost" aria-label={`Open ${date}`} onClick={()=>setSelected(date)}
                  className={`h-[118px] w-full min-w-0 flex-col items-stretch justify-start gap-0 overflow-hidden rounded-lg border p-1.5 text-left ${date===isoDate()?"border-2 border-ink bg-olive/8":"border-line bg-cream"}`}
                >
                  <span className="text-[12px] font-semibold tnum">{parseISODate(date).getDate()}</span>
                  {[...(byDate[date]??[]).map(d=>({id:d.id,title:d.title,colour:"rose",done:false})),...(monthTasks.data??[]).filter(t=>t.date===date).map(t=>({id:t.id,title:t.title,colour:categories.find(t.category_key??t.category)?.colour,done:t.status==="done"}))].slice(0,3).map(item=><span key={item.id} data-colour={item.colour} title={item.title} className={`category-chip mt-1 block w-full truncate rounded px-1 text-[10px] ${item.done?"opacity-50":""}`}>{item.title}</span>)}
                  {(byDate[date]?.length??0)+(monthTasks.data??[]).filter(t=>t.date===date).length>3&&<span className="mt-1 text-[10px] text-inksoft">+{(byDate[date]?.length??0)+(monthTasks.data??[]).filter(t=>t.date===date).length-3} more</span>}
                </DFButton>
              ),
            )}
          </div>
        </section>

        <section className="rounded-2xl border border-line bg-cream p-5">
          <h2 className="text-[16px] font-extrabold">Add an exam or deadline</h2>
          <form
            className="mt-3 flex flex-wrap items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const form = e.currentTarget;
              const data = new FormData(form);
              const title = String(data.get("title") ?? "").trim();
              const date = String(data.get("date") ?? "");
              if (!title || !date) {
                toast.error("It needs a name and a date.");
                return;
              }
              deadlineM.create.mutate(
                {
                  title,
                  date,
                  type: String(data.get("type")) as Deadline["type"],
                  priority: 1,
                },
                {
                  onSuccess: () => {
                    toast.success("Added. DayFlow will start suggesting revision.");
                    form.reset();
                  },
                },
              );
            }}
          >
            <input name="title" placeholder="Databases final" aria-label="Name" className={`${input} min-w-[180px] flex-1`} />
            <input name="date" type="date" aria-label="Date" className={input} />
            <select name="type" aria-label="Type" className={input}>
              <option value="exam">exam</option>
              <option value="assignment">assignment</option>
              <option value="deadline">deadline</option>
              <option value="event">event</option>
            </select>
            <DFButton type="submit" size="sm">
              Add
            </DFButton>
          </form>
        </section>

        <section>
          <h2 className="mb-2 text-[13px] font-bold uppercase tracking-[0.16em] text-inksoft">
            Coming up
          </h2>
          {!upcoming.length && <p className="text-[15px] text-inksoft">Nothing on the horizon.</p>}
          <ul className="divide-y divide-line">
            {upcoming.map((d) => {
              const away = daysUntil(d.date);
              return (
                <li key={d.id} className="flex flex-wrap items-center gap-3 py-3.5">
                  <div className="min-w-0 flex-1">
                    <p className="text-[16px] font-semibold">{d.title}</p>
                    <p className="text-[13px] text-inksoft">
                      {longDate(d.date)} · {away === 0 ? "today" : `in ${away} days`} · {d.type}
                    </p>
                  </div>
                  <DFButton variant="outline" size="sm" onClick={() => plan(d)}>
                    Build a revision plan
                  </DFButton>
                  <button
                    onClick={() => deadlineM.remove.mutate(d.id)}
                    className="text-[13px] text-rose underline"
                  >
                    Remove
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      </div>
      {selected&&<div className="fixed inset-0 z-30 flex items-end justify-center bg-ink/30 p-3 sm:items-center" role="dialog" aria-modal="true" aria-label="Day details"><section className="max-h-[85vh] w-full max-w-xl overflow-auto rounded-2xl border-2 border-ink bg-cream p-5"><div className="flex flex-wrap items-center gap-2"><h2 className="mr-auto text-[22px] font-extrabold">{longDate(selected)}</h2><DFButton size="sm" onClick={()=>setDraft(emptyDraft(selected))}>Add task</DFButton><DFButton size="sm" variant="quiet" onClick={()=>setSelected(null)}>Close</DFButton></div><ul className="mt-4 divide-y divide-line">
      {blocksForDate(blocks.data??[],selected).map(b=><li key={b.id} className="py-3"><p className="font-semibold">{b.title} · Fixed</p><p className="text-[13px] text-inksoft">{fmtTime(b.start_time)} – {fmtTime(b.end_time)}</p></li>)}
      {(monthTasks.data??[]).filter(t=>t.date===selected).map(t=><li key={t.id} className={`py-3 ${t.status==="done"?"opacity-60":""}`}><div className="flex items-center gap-2"><input type="checkbox" aria-label={`Complete ${t.title}`} checked={t.status==="done"} disabled={!!t.started_at&&!t.completed_at} onChange={e=>taskM.update.mutate({id:t.id,status:e.target.checked?"done":"planned"})}/><DFButton variant="ghost" className="h-auto min-w-0 whitespace-normal px-0 text-left" onClick={()=>setDraft(draftFromTask(t))}>{t.title}</DFButton><DFButton className="ml-auto" size="sm" variant="danger" onClick={()=>taskM.remove.mutate(t.id)}>Delete</DFButton></div><p className="mt-1 text-[13px] text-inksoft">{fmtTime(t.start_time)}{t.end_time?` – ${fmtTime(t.end_time)}`:" · Open-ended"}</p><CategoryLabel categoryKey={t.category_key??t.category}/></li>)}
      {(byDate[selected]??[]).map(d=><li key={d.id} className="py-3 font-semibold text-rose">{d.title} · {d.type}</li>)}
      </ul></section></div>}
      <TaskDialog draft={draft} onClose={()=>setDraft(null)} onSave={saveDraft} onDelete={id=>{taskM.remove.mutate(id);setDraft(null);}}/>
    </AppShell>
  );
}

const input =
  "h-10 rounded-lg border border-line bg-paper px-2.5 text-[14px] outline-none focus:border-ink";
