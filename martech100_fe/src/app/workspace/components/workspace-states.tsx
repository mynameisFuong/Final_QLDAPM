"use client";

import type { ComponentType, ReactNode } from "react";
import { AlertCircle, Inbox, LoaderCircle } from "lucide-react";
import { useTranslations } from "next-intl";

type StateProps = {
  title: string;
  description?: string;
  icon?: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  compact?: boolean;
  action?: ReactNode;
};

function StateFrame({
  title,
  description,
  icon: Icon,
  compact = false,
  action,
}: StateProps & { icon: NonNullable<StateProps["icon"]> }) {
  return (
    <div
      className={`flex flex-col items-center justify-center rounded-2xl border border-dashed border-app-border bg-app-surface text-center ${
        compact ? "min-h-40 p-5" : "min-h-60 p-8"
      }`}
    >
      <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-app-muted text-app-ink-muted">
        <Icon className="h-5 w-5" aria-hidden={true} />
      </span>
      <p className="mt-3 text-[14px] font-semibold text-app-ink">{title}</p>
      {description && (
        <p className="mt-1 max-w-lg text-[13px] leading-5 text-app-ink-muted">
          {description}
        </p>
      )}
      {action && <div className="mt-4 flex flex-wrap items-center justify-center gap-2">{action}</div>}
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
      className={`flex flex-col items-center justify-center rounded-2xl border border-app-border bg-app-surface text-center ${
        compact ? "min-h-40 p-5" : "min-h-60 p-8"
      }`}
    >
      <LoaderCircle className="h-6 w-6 animate-spin text-app-primary" aria-hidden="true" />
      <p className="mt-3 text-[13px] font-medium text-app-ink-muted">{resolvedTitle}</p>
    </div>
  );
}

export function ErrorState({
  title,
  description,
  compact,
  action,
}: Partial<StateProps>) {
  const t = useTranslations("workspaceShared.states");
  const resolvedTitle = title ?? t("errorTitle");
  return (
    <div role="alert">
      <StateFrame title={resolvedTitle} description={description} compact={compact} action={action} icon={AlertCircle} />
    </div>
  );
}
