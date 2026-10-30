import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import type { ReactNode } from "react";

/**
 * Every pop-up in DayFlow: a sheet from the bottom on phones, a centred panel on larger
 * screens. Focus stays inside while it's open, Escape and the X close it, and the page
 * behind can't scroll.
 */
export function Sheet({
  open,
  onClose,
  title,
  eyebrow,
  description,
  actions,
  size = "md",
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  /** a small caps line above the title */
  eyebrow?: ReactNode;
  description?: ReactNode;
  /** buttons beside the title, before the close X */
  actions?: ReactNode;
  size?: "sm" | "md" | "lg";
  children: ReactNode;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-ink/35 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <Dialog.Content
          {...(description ? {} : { "aria-describedby": undefined })}
          className={`fixed inset-x-0 bottom-0 z-50 flex max-h-[92dvh] flex-col rounded-t-3xl bg-cream text-ink shadow-raised outline-none duration-200 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:slide-out-to-bottom-8 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:slide-in-from-bottom-8 sm:inset-0 sm:m-auto sm:h-fit sm:max-h-[86dvh] sm:rounded-3xl sm:data-[state=closed]:zoom-out-95 sm:data-[state=open]:zoom-in-95 ${
            size === "sm"
              ? "sm:w-[min(28rem,calc(100%-2rem))]"
              : size === "lg"
                ? "sm:w-[min(42rem,calc(100%-2rem))]"
                : "sm:w-[min(32rem,calc(100%-2rem))]"
          }`}
        >
          <div className="px-5 pt-2.5 sm:px-6 sm:pt-5">
            <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-line sm:hidden" aria-hidden />
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1">
                {eyebrow && <p className="caps mb-1 text-olive">{eyebrow}</p>}
                <Dialog.Title className="text-heading font-bold">{title}</Dialog.Title>
                {description && (
                  <Dialog.Description className="mt-1 text-body-sm text-inksoft">
                    {description}
                  </Dialog.Description>
                )}
              </div>
              {actions}
              <Dialog.Close
                aria-label="Close"
                className="grid size-9 shrink-0 place-items-center rounded-full bg-ink/5 text-ink transition-colors hover:bg-ink/10"
              >
                <X size={18} aria-hidden />
              </Dialog.Close>
            </div>
          </div>
          <div className="min-h-0 overflow-y-auto overscroll-contain px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-4 sm:px-6 sm:pb-6">
            {children}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
