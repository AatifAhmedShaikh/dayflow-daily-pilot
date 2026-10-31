import { Camera } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { readDocument } from "@/lib/file-reader";

/** Take or choose a photo, and hand its image to `onRead` for reading. */
export function PhotoButton({
  label,
  onRead,
}: {
  label: string;
  onRead: (images: string[]) => Promise<unknown>;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <label
      className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border border-line px-3.5 text-body-sm font-semibold hover:bg-ink/5 ${busy ? "opacity-70" : ""}`}
    >
      <Camera size={15} aria-hidden />
      {busy ? "Reading the photo…" : label}
      <input
        type="file"
        accept="image/*"
        disabled={busy}
        aria-label={label}
        className="sr-only"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          setBusy(true);
          try {
            const doc = await readDocument([file], "syllabus");
            if (!doc.images.length) throw new Error("That doesn't look like a photo.");
            await onRead(doc.images.slice(0, 2));
          } catch (err) {
            toast.error(err instanceof Error ? err.message : "That photo couldn't be read.");
          } finally {
            setBusy(false);
          }
        }}
      />
    </label>
  );
}
