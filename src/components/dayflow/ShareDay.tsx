import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Share2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { DFButton } from "./Button";
import { Sheet } from "./Sheet";
import { supabase } from "@/integrations/supabase/client";
import { currentUserId } from "@/lib/api";
import { longDate } from "@/lib/time";
import { dbError } from "@/lib/errors";

/**
 * Shares one day as a read-only link: the times of fixed things and tasks, their titles
 * unless times only is chosen, and your first name. Never notes, places or anything else.
 * The link can be switched off.
 */
export function ShareDay({ date }: { date?: string }) {
  // with no date it shares the whole fixed week instead, for classmates to copy
  const week = date === undefined;
  const [open, setOpen] = useState(false);
  const qc = useQueryClient();
  const key = week ? ["shared-timetable"] : ["shared-day", date];
  // a day can be shared as times only; null where the database can't do that yet
  const [titles, setTitles] = useState(true);
  const [canHide, setCanHide] = useState(false);
  const link = useQuery({
    queryKey: key,
    enabled: open,
    queryFn: async () => {
      if (week) {
        const { data, error } = await supabase
          .from("shared_timetables")
          .select("token")
          .maybeSingle();
        if (error) throw dbError(error);
        return data?.token ?? null;
      }
      const day = await supabase
        .from("shared_days")
        .select("token,show_titles")
        .eq("date", date!)
        .maybeSingle();
      if (!day.error) {
        setCanHide(true);
        setTitles(day.data?.show_titles ?? true);
        return day.data?.token ?? null;
      }
      // an older database without the times-only choice
      if (day.error.code !== "42703" && day.error.code !== "PGRST204") throw dbError(day.error);
      const { data, error } = await supabase
        .from("shared_days")
        .select("token")
        .eq("date", date!)
        .maybeSingle();
      if (error) throw dbError(error);
      return data?.token ?? null;
    },
  });
  const make = useMutation({
    mutationFn: async () => {
      const user_id = await currentUserId();
      const { data, error } = week
        ? await supabase.from("shared_timetables").insert({ user_id }).select("token").single()
        : await supabase
            .from("shared_days")
            .insert({ user_id, date: date!, ...(titles ? {} : { show_titles: false }) })
            .select("token")
            .single();
      if (error) throw dbError(error);
      return data.token;
    },
    onSuccess: (token) => qc.setQueryData(key, token),
    onError: (e) => toast.error(e.message),
  });
  const showTitles = async (on: boolean) => {
    setTitles(on);
    if (!link.data) return;
    const { error } = await supabase
      .from("shared_days")
      .update({ show_titles: on })
      .eq("date", date!);
    if (error) {
      setTitles(!on);
      toast.error(dbError(error).message);
    } else toast.success(on ? "The link shows what each thing is." : "The link shows times only.");
  };
  const stop = useMutation({
    mutationFn: async () => {
      const { error } = week
        ? await supabase.from("shared_timetables").delete().not("token", "is", null)
        : await supabase.from("shared_days").delete().eq("date", date);
      if (error) throw dbError(error);
    },
    onSuccess: () => {
      qc.setQueryData(key, null);
      toast.success("That link no longer works.");
    },
    onError: (e) => toast.error(e.message),
  });
  const url = link.data
    ? `${window.location.origin}/${week ? "timetable" : "share"}/${link.data}`
    : null;

  return (
    <>
      {week ? (
        <DFButton variant="outline" size="sm" onClick={() => setOpen(true)}>
          <Share2 size={15} aria-hidden />
          Share with classmates
        </DFButton>
      ) : (
        <DFButton
          variant="quiet"
          size="icon"
          aria-label="Share this day"
          title="Share this day"
          onClick={() => setOpen(true)}
        >
          <Share2 size={16} aria-hidden />
        </DFButton>
      )}
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        size="sm"
        title={week ? "Share your fixed week" : `Share ${longDate(date!)}`}
        description={
          week
            ? "Anyone with the link sees your fixed week: each class's title, day, times and room, and your first name. Signed in, they can add it to their own week in one tap. No tasks or anything else. Switch it off whenever you like."
            : "Anyone with the link sees this day's times, and your first name. Titles too, unless you choose times only. Not notes, places or anything else. Switch it off whenever you like."
        }
      >
        {!week && canHide && !link.isLoading && (
          <label className="mb-3 flex items-center gap-2 text-body-sm font-semibold">
            <input
              type="checkbox"
              checked={!titles}
              onChange={(e) => void showTitles(!e.target.checked)}
              className="size-4 accent-[var(--olive)]"
            />
            Times only: each thing shows as “Busy”
          </label>
        )}
        {link.isLoading ? (
          <p className="text-body-sm text-inksoft">One moment…</p>
        ) : url ? (
          <div className="space-y-3">
            <input
              readOnly
              value={url}
              aria-label={week ? "Link to your fixed week" : "Link to this day"}
              onFocus={(e) => e.currentTarget.select()}
              className="field w-full text-body-sm"
            />
            <div className="flex flex-wrap gap-2">
              <DFButton
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(url);
                    toast.success("Link copied.");
                  } catch {
                    toast.error("Copy it from the box above.");
                  }
                }}
              >
                Copy link
              </DFButton>
              {"share" in navigator && (
                <DFButton
                  variant="outline"
                  onClick={() =>
                    navigator
                      .share({ title: week ? "My timetable" : `My day, ${longDate(date!)}`, url })
                      .catch(() => {})
                  }
                >
                  Send…
                </DFButton>
              )}
              <DFButton variant="danger" disabled={stop.isPending} onClick={() => stop.mutate()}>
                Stop sharing
              </DFButton>
            </div>
            <p className="text-meta text-inksoft">
              {week
                ? "It shows your week as it is when someone opens it, so later changes show too."
                : "It shows the day as it is when someone opens it, so later changes show too. Events from Google or Outlook calendars aren't included."}
            </p>
          </div>
        ) : (
          <DFButton block disabled={make.isPending} onClick={() => make.mutate()}>
            {make.isPending ? "Making a link…" : "Make a link"}
          </DFButton>
        )}
      </Sheet>
    </>
  );
}
