import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Share2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { DFButton } from "./Button";
import { Sheet } from "./Sheet";
import { supabase } from "@/integrations/supabase/client";
import { currentUserId } from "@/lib/api";
import { longDate } from "@/lib/time";

/**
 * Shares one day as a read-only link: the times and titles of fixed things and tasks,
 * and your first name. Never notes, places or anything else. The link can be switched off.
 */
export function ShareDay({ date }: { date: string }) {
  const [open, setOpen] = useState(false);
  const qc = useQueryClient();
  const key = ["shared-day", date];
  const link = useQuery({
    queryKey: key,
    enabled: open,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("shared_days")
        .select("token")
        .eq("date", date)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return data?.token ?? null;
    },
  });
  const make = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase
        .from("shared_days")
        .insert({ user_id: await currentUserId(), date })
        .select("token")
        .single();
      if (error) throw new Error(error.message);
      return data.token;
    },
    onSuccess: (token) => qc.setQueryData(key, token),
    onError: (e) => toast.error(e.message),
  });
  const stop = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from("shared_days").delete().eq("date", date);
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      qc.setQueryData(key, null);
      toast.success("That link no longer works.");
    },
    onError: (e) => toast.error(e.message),
  });
  const url = link.data ? `${window.location.origin}/share/${link.data}` : null;

  return (
    <>
      <DFButton
        variant="quiet"
        size="icon"
        aria-label="Share this day"
        title="Share this day"
        onClick={() => setOpen(true)}
      >
        <Share2 size={16} aria-hidden />
      </DFButton>
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        size="sm"
        title={`Share ${longDate(date)}`}
        description="Anyone with the link sees this day's times and titles, and your first name. Not notes, places or anything else. Switch it off whenever you like."
      >
        {link.isLoading ? (
          <p className="text-body-sm text-inksoft">One moment…</p>
        ) : url ? (
          <div className="space-y-3">
            <input
              readOnly
              value={url}
              aria-label="Link to this day"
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
                    navigator.share({ title: `My day, ${longDate(date)}`, url }).catch(() => {})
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
              It shows the day as it is when someone opens it, so later changes show too. Events
              from Google or Outlook calendars aren't included.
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
