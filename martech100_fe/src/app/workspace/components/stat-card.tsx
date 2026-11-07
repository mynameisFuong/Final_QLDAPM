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
    <article className="dashboard-hover-lift rounded-2xl border border-[#E5EBF5] bg-white p-4 shadow-[0_2px_10px_rgba(28,56,104,0.04)] dark:border-slate-800 dark:bg-[#111827]">
      <div className="flex items-start justify-between gap-3">
        <p className="text-[12px] font-medium text-[#71819A] dark:text-slate-400">{label}</p>
        <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#EDF4FF] text-[#1877F2] dark:bg-blue-500/10 dark:text-blue-300">
          <Icon className="h-4 w-4" aria-hidden={true} />
        </span>
      </div>
      {loading ? (
        <div className="mt-3 h-8 w-24 animate-pulse rounded-md bg-slate-200 dark:bg-slate-700" />
      ) : (
        <p className="mt-2 text-[26px] font-bold leading-9 tracking-[-0.03em] text-[#13213A] dark:text-slate-50">
          {value}
        </p>
      )}
      {hint && <p className="mt-1 text-[12px] text-[#8290A8] dark:text-slate-500">{hint}</p>}
    </article>
  );
}

