import * as Dialog from "@radix-ui/react-dialog";
import { useNavigate } from "@tanstack/react-router";
import { Command } from "cmdk";
import { Search as SearchIcon, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";

import { openAsk } from "./Ask";
import { typeLabel, useAllDeadlines, useTasks, useUi } from "@/lib/api";
import { addDays, fmtTime, isoDate, shortDate } from "@/lib/time";

const PAGES = [
  ["/today", "Today"],
  ["/week", "Week"],
  ["/month", "Month"],
  ["/year", "Year calendar"],
  ["/dates", "Birthdays and special dates"],
  ["/deadlines", "Deadlines"],
  ["/focus", "Clock: focus timer, stopwatch and alarms"],
  ["/insights", "Insights"],
  ["/balance", "Weekly goals"],
  ["/reflection", "Reflection"],
  ["/achievements", "Achievements and XP"],
  ["/timeline", "Timeline of everything you've done"],
  ["/balance#big-goals", "Big goals and milestones"],
  ["/checklists", "Routines and checklists"],
  ["/money", "Money: spending, bills and savings"],
  ["/meals", "Meals, calories and protein"],
  ["/fitness", "Fitness and workouts"],
  ["/journal", "Journal"],
  ["/academics", "Academics"],
  ["/settings", "Settings"],
  ["/trash", "Recently deleted"],
  ["/connect", "How to connect a calendar"],
] as const;

/** Find any task, deadline or page. Ctrl+K or / opens it from anywhere. */
export function SearchButton() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement | null)?.closest(
        "input, textarea, select, [contenteditable]",
      );
      if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !typing)) {
        e.preventDefault();
        setOpen(true);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger
        aria-label="Search"
        title="Search (Ctrl+K)"
        className="grid size-9 shrink-0 place-items-center rounded-full border border-line text-inksoft hover:bg-ink/5 min-[900px]:order-last min-[900px]:col-span-2 min-[900px]:flex min-[900px]:h-10 min-[900px]:w-full min-[900px]:items-center min-[900px]:justify-start min-[900px]:gap-2 min-[900px]:rounded-xl min-[900px]:px-3"
      >
        <SearchIcon size={17} aria-hidden />
        <span className="hidden flex-1 text-left text-body-sm min-[900px]:inline">Search</span>
        <kbd className="hidden rounded border border-line px-1.5 text-label min-[900px]:inline">
          Ctrl K
        </kbd>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40" />
        <Dialog.Content className="fixed inset-x-3 top-[10vh] z-50 mx-auto max-w-lg overflow-hidden rounded-2xl bg-cream shadow-2xl outline-none">
          <Dialog.Title className="sr-only">Search</Dialog.Title>
          <Dialog.Description className="sr-only">
            Find a task, a deadline or a page
          </Dialog.Description>
          {open && <Results onPick={() => setOpen(false)} />}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

const item =
  "flex cursor-pointer items-baseline gap-2 rounded-lg px-3 py-2.5 text-body-sm aria-selected:bg-ink/8";
const group =
  "px-1 pb-1 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-3 [&_[cmdk-group-heading]]:text-label [&_[cmdk-group-heading]]:font-bold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-caps [&_[cmdk-group-heading]]:text-inksoft";

function Results({ onPick }: { onPick: () => void }) {
  const navigate = useNavigate();
  const today = isoDate();
  // two months back and four ahead covers what people look for
  const tasks = useTasks(addDays(today, -60), addDays(today, 120));
  const deadlines = useAllDeadlines();
  const { ui } = useUi();
  const [text, setText] = useState("");
  const go = (to: string, search?: Record<string, string>) => {
    onPick();
    // a page can name a part of itself after "#", such as the Goals page's big goals
    const [path, hash] = to.split("#");
    void navigate({ to: path, ...(hash ? { hash } : {}), ...(search ? { search } : {}) } as never);
  };

  return (
    <Command loop label="Search">
      <div className="flex items-center gap-2 border-b border-line px-4">
        <SearchIcon size={17} className="shrink-0 text-inksoft" aria-hidden />
        <Command.Input
          autoFocus
          value={text}
          onValueChange={setText}
          placeholder="Search tasks, deadlines and pages"
          className="h-14 w-full bg-transparent text-lead outline-none placeholder:text-inksoft"
        />
      </div>
      <Command.List className="max-h-[60vh] overflow-y-auto">
        <Command.Empty className="px-4 py-6 text-center text-body-sm text-inksoft">
          Nothing matches that.
        </Command.Empty>
        {text.trim().length > 2 && (
          <Command.Group heading="Ask" className={group}>
            <Command.Item
              value={`ask dayflow ${text}`}
              onSelect={() => {
                onPick();
                openAsk(text);
              }}
              className={item}
            >
              <Sparkles size={15} className="shrink-0 self-center text-olive" aria-hidden />
              <span className="min-w-0 flex-1 truncate">Ask DayFlow: “{text.trim()}”</span>
            </Command.Item>
          </Command.Group>
        )}
        {(tasks.data?.length ?? 0) > 0 && (
          <Command.Group heading="Tasks" className={group}>
            {[...(tasks.data ?? [])]
              .sort(
                (a, b) =>
                  Math.abs(+new Date(a.date) - +new Date(today)) -
                  Math.abs(+new Date(b.date) - +new Date(today)),
              )
              .map((t) => (
                <Command.Item
                  key={t.id}
                  value={`${t.title} ${t.id}`}
                  onSelect={() => go("/today", { date: t.date })}
                  className={item}
                >
                  <span
                    className={`min-w-0 flex-1 truncate ${t.status === "done" ? "text-inksoft line-through" : ""}`}
                  >
                    {t.title}
                  </span>
                  <span className="shrink-0 text-caption text-inksoft tnum">
                    {t.date === today ? "Today" : shortDate(t.date)}
                    {t.start_time ? ` ${fmtTime(t.start_time)}` : ""}
                  </span>
                </Command.Item>
              ))}
          </Command.Group>
        )}
        {(deadlines.data?.length ?? 0) > 0 && (
          <Command.Group heading="Deadlines" className={group}>
            {(deadlines.data ?? []).map((d) => (
              <Command.Item
                key={d.id}
                value={`${d.title} ${typeLabel(d.type)} ${d.id}`}
                onSelect={() => go("/deadlines")}
                className={item}
              >
                <span className="min-w-0 flex-1 truncate">{d.title}</span>
                <span className="shrink-0 text-caption text-inksoft">
                  {typeLabel(d.type)}, {shortDate(d.date)}
                </span>
              </Command.Item>
            ))}
          </Command.Group>
        )}
        {ui.someday.length > 0 && (
          <Command.Group heading="Someday" className={group}>
            {ui.someday.map((x) => (
              <Command.Item
                key={x.id}
                value={`${x.title} someday ${x.id}`}
                onSelect={() => go("/today")}
                className={item}
              >
                {x.title}
              </Command.Item>
            ))}
          </Command.Group>
        )}
        <Command.Group heading="Pages" className={group}>
          {PAGES.map(([to, label]) => (
            <Command.Item key={to} value={label} onSelect={() => go(to)} className={item}>
              {label}
            </Command.Item>
          ))}
        </Command.Group>
      </Command.List>
    </Command>
  );
}
