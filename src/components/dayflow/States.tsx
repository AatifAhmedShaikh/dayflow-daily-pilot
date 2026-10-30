import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

/** Placeholder rows while something loads, so the page doesn't jump when it arrives. */
export function LoadingRows({ label, rows = 3 }: { label: string; rows?: number }) {
  return (
    <div role="status" aria-label={label} className="space-y-2">
      {Array.from({ length: rows }, (_, i) => (
        <div
          key={i}
          className="h-14 animate-pulse rounded-xl bg-ink/6"
          style={{ opacity: 1 - i * 0.2 }}
        />
      ))}
      <span className="sr-only">{label}</span>
    </div>
  );
}

/** What a list says when it's empty: what goes here, and how to add the first one. */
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
    <div className="flex flex-col items-center rounded-2xl border border-dashed border-ink/20 px-6 py-9 text-center">
      <span className="grid size-11 place-items-center rounded-2xl bg-olive/12 text-olive">
        <Icon size={20} aria-hidden />
      </span>
      <p className="mt-3 text-lead font-bold">{title}</p>
      {children && <p className="mt-1 max-w-sm text-body-sm text-inksoft">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
