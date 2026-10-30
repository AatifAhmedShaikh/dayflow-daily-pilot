import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

/** What a list shows before it has anything in it: an icon, a line, and the next step. */
export function EmptyState({
  icon: Icon,
  title,
  children,
  action,
}: {
  icon: LucideIcon;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center rounded-2xl border border-dashed border-ink/20 px-6 py-10 text-center">
      <span className="grid size-12 place-items-center rounded-2xl bg-olive/12 text-olive">
        <Icon size={22} aria-hidden />
      </span>
      <p className="mt-4 text-[17px] font-extrabold">{title}</p>
      {children && <p className="mt-1 max-w-sm text-[14px] text-inksoft">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
