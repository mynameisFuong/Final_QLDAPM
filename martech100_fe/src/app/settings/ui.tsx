"use client";

import type { ReactNode } from "react";
import { AlertCircle, CheckCircle2 } from "lucide-react";
import { buttonClass } from "@/app/components/ui-primitives";

/** Shared presentational pieces for the Settings tabs. */

export function Card({ children }: { children: ReactNode }) {
  return (
    <section className="min-w-0 rounded-2xl border border-app-border bg-app-surface p-4 shadow-[0_2px_12px_rgba(15,23,42,0.04)] sm:p-6 dark:shadow-[0_10px_28px_rgba(0,0,0,0.2)]">
      {children}
    </section>
  );
}

export function ErrorNote({ children }: { children: ReactNode }) {
  return (
    <div
      role="alert"
      className="flex items-start gap-2.5 rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-3 text-[13px] text-rose-700 dark:border-rose-500/35 dark:bg-rose-500/12 dark:text-rose-200"
    >
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <span>{children}</span>
    </div>
  );
}

export function SuccessNote({ children }: { children: ReactNode }) {
  return (
    <div
      role="status"
      className="flex items-start gap-2.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-3 text-[13px] text-emerald-700 dark:border-emerald-500/35 dark:bg-emerald-500/12 dark:text-emerald-200"
    >
      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <span>{children}</span>
    </div>
  );
}

type ButtonProps = {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  type?: "button" | "submit";
  "aria-label"?: string;
  title?: string;
};

export function PrimaryButton({
  children,
  onClick,
  disabled,
  type = "button",
  "aria-label": ariaLabel,
  title,
}: ButtonProps) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      aria-label={ariaLabel}
      title={title}
      className={buttonClass("primary", "md")}
    >
      {children}
    </button>
  );
}

export function SecondaryButton({
  children,
  onClick,
  disabled,
  destructive = false,
  type = "button",
  "aria-label": ariaLabel,
  title,
}: ButtonProps & { destructive?: boolean }) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      aria-label={ariaLabel}
      title={title}
      className={buttonClass(destructive ? "danger" : "secondary", "md")}
    >
      {children}
    </button>
  );
}

/** Label + description + control row used by the preference tabs. */
export function SettingRow({
  label,
  description,
  control,
}: {
  label: string;
  description?: string;
  control: ReactNode;
}) {
  return (
    <div className="flex flex-col items-stretch justify-between gap-3 py-4 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        <p className="text-[13.5px] font-semibold text-app-ink">{label}</p>
        {description && (
          <p className="mt-0.5 text-[13px] text-app-ink-muted">{description}</p>
        )}
      </div>
      <div className="min-w-0 max-w-full sm:shrink-0">{control}</div>
    </div>
  );
}
