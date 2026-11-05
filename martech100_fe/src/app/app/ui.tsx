"use client";

import type { ReactNode } from "react";

/** Shared presentational pieces for the App (webhook apps) pages — mirrors @/app/settings/ui. */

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

/**
 * Which events an app receives: its owner's only, or every member's once it is
 * shared with an organization. Worth showing wherever an app is listed, because
 * the two look identical otherwise and the difference is what arrives.
 */
export function ScopeBadge({ organization }: { organization: { name: string } | null }) {
  return organization ? (
    <span className="inline-flex shrink-0 items-center rounded-full bg-blue-50 px-2.5 py-0.5 text-[11.5px] font-semibold text-blue-700 dark:bg-blue-500/10 dark:text-blue-300">
      Tổ chức · {organization.name}
    </span>
  ) : (
    <span className="inline-flex shrink-0 items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-[11.5px] font-semibold text-slate-600 dark:bg-white/5 dark:text-slate-400">
      Cá nhân
    </span>
  );
}

type ButtonProps = {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  type?: "button" | "submit";
};

export function PrimaryButton({ children, onClick, disabled, type = "button" }: ButtonProps) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-[#2563EB] px-4 text-[13px] font-semibold text-white shadow-[0_8px_18px_rgba(37,99,235,0.24)] transition hover:bg-[#1D4ED8] disabled:cursor-wait disabled:opacity-70"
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
      className={`inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border px-4 text-[13px] font-semibold transition disabled:opacity-60 ${
        destructive
          ? "border-rose-300 text-rose-700 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-300 dark:hover:bg-rose-950/50"
          : "border-[#E5EBF5] text-[#354B6B] hover:bg-[#F1F5FB] dark:border-slate-700 dark:text-slate-300 dark:hover:bg-white/5"
      }`}
    >
      {children}
    </button>
  );
}
