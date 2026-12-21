import type { ComponentType, ReactNode } from "react";

export function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  loading = false,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  icon: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  loading?: boolean;
}) {
  return (
    <article className="dashboard-hover-lift rounded-2xl border border-app-border bg-app-surface p-4 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
      <div className="flex items-start justify-between gap-3">
        <p className="text-[12.5px] font-medium text-app-ink-muted">{label}</p>
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-app-primary-soft text-app-primary-ink">
          <Icon className="h-4 w-4" aria-hidden={true} />
        </span>
      </div>
      {loading ? (
        <div className="mt-3 h-8 w-24 animate-pulse rounded-lg bg-app-muted" />
      ) : (
        <p className="mt-2 text-[26px] font-bold leading-9 tracking-[-0.03em] text-app-ink tabular-nums">
          {value}
        </p>
      )}
      {hint && <p className="mt-1 text-[12px] text-app-ink-muted">{hint}</p>}
    </article>
  );
}
