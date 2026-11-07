"use client";

import type { ComponentType } from "react";
import { AlertCircle, Inbox, LoaderCircle } from "lucide-react";
import { useTranslations } from "next-intl";

type StateProps = {
  title: string;
  description?: string;
  icon?: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  compact?: boolean;
};

function StateFrame({
  title,
  description,
  icon: Icon,
  compact = false,
}: StateProps & { icon: NonNullable<StateProps["icon"]> }) {
  return (
    <div
      className={`flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#DCE4F0] bg-white text-center dark:border-slate-700 dark:bg-[#111827] ${
        compact ? "min-h-40 p-5" : "min-h-64 p-8"
      }`}
    >
      <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#F1F5FB] text-[#71819A] dark:bg-slate-800 dark:text-slate-400">
        <Icon className="h-5 w-5" aria-hidden={true} />
      </span>
      <p className="mt-3 text-[14px] font-semibold text-[#17243D] dark:text-slate-100">{title}</p>
      {description && (
        <p className="mt-1 max-w-lg text-[12px] leading-5 text-[#71819A] dark:text-slate-400">
          {description}
        </p>
      )}
    </div>
  );
}

export function EmptyState(props: StateProps) {
  return <StateFrame {...props} icon={props.icon ?? Inbox} />;
}

export function LoadingState({ title, compact }: Partial<StateProps>) {
  const t = useTranslations("workspaceShared.states");
  const resolvedTitle = title ?? t("loadingTitle");
  return (
    <div
      role="status"
      className={`flex flex-col items-center justify-center rounded-2xl border border-[#E5EBF5] bg-white text-center dark:border-slate-800 dark:bg-[#111827] ${
        compact ? "min-h-40 p-5" : "min-h-64 p-8"
      }`}
    >
      <LoaderCircle className="h-6 w-6 animate-spin text-[#1877F2]" aria-hidden="true" />
      <p className="mt-3 text-[13px] font-medium text-[#52627A] dark:text-slate-300">{resolvedTitle}</p>
    </div>
  );
}

export function ErrorState({
  title,
  description,
  compact,
}: Partial<StateProps>) {
  const t = useTranslations("workspaceShared.states");
  const resolvedTitle = title ?? t("errorTitle");
  return (
    <div role="alert">
      <StateFrame title={resolvedTitle} description={description} compact={compact} icon={AlertCircle} />
    </div>
  );
}

