"use client";

import type { ReactNode } from "react";

/** Shared presentational pieces for the Settings tabs. */

export function Card({ children }: { children: ReactNode }) {
  return (
    <section className="min-w-0 rounded-2xl border border-[#E5EBF5] bg-white p-4 shadow-[0_4px_18px_rgba(28,56,104,0.06)] sm:p-6 dark:border-sky-300/10 dark:bg-[#0B1628]/80 dark:shadow-[0_18px_50px_rgba(0,0,0,.16)]">
      {children}
    </section>
  );
}

export function ErrorNote({ children }: { children: ReactNode }) {
  return (
    <div
      role="alert"
      className="flex items-start gap-2 rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-3 text-[13px] text-rose-700 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300"
    >
      <span aria-hidden="true">⚠</span>
      <span>{children}</span>
    </div>
  );
}

export function SuccessNote({ children }: { children: ReactNode }) {
  return (
    <div
      role="status"
      className="flex items-start gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-3 text-[13px] text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300"
    >
      <span aria-hidden="true">✓</span>
      <span>{children}</span>
    </div>
  );
}

type ButtonProps = {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  type?: "button" | "submit";
};

export function PrimaryButton({
  children,
  onClick,
  disabled,
  type = "button",
}: ButtonProps) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className="inline-flex h-10 items-center justify-center rounded-xl bg-[#2563EB] px-4 text-[13px] font-semibold text-white shadow-[0_8px_18px_rgba(37,99,235,0.24)] transition hover:bg-[#1D4ED8] disabled:cursor-wait disabled:opacity-70"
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
}: ButtonProps & { destructive?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex h-10 items-center justify-center rounded-xl border px-4 text-[13px] font-semibold transition disabled:opacity-60 ${
        destructive
          ? "border-rose-300 text-rose-700 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-300 dark:hover:bg-rose-950/50"
          : "border-[#E5EBF5] text-[#354B6B] hover:bg-[#F1F5FB] dark:border-slate-700 dark:text-slate-300 dark:hover:bg-white/5"
      }`}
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
        <p className="text-[13px] font-semibold text-[#354B6B] dark:text-slate-300">
          {label}
        </p>
        {description && (
          <p className="mt-0.5 text-[13px] text-[#71819A] dark:text-slate-400">
            {description}
          </p>
        )}
      </div>
      <div className="min-w-0 max-w-full sm:shrink-0">{control}</div>
    </div>
  );
}
