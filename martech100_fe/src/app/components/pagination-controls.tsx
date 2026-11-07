"use client";

import { useTranslations } from "next-intl";

type PaginationControlsProps = {
  hasPrevious: boolean;
  hasNext: boolean;
  onPrevious: () => void;
  onNext: () => void;
  disabled?: boolean;
  label?: string;
};

export function PaginationControls({
  hasPrevious,
  hasNext,
  onPrevious,
  onNext,
  disabled,
  label,
}: PaginationControlsProps) {
  const t = useTranslations("components.paginationControls");
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 sm:gap-4">
      <button
        type="button"
        onClick={onPrevious}
        disabled={disabled || !hasPrevious}
        className="flex h-9 items-center justify-center rounded-full border border-black/[.08] px-4 text-sm font-medium text-black transition-colors hover:bg-black/[.04] disabled:opacity-40 dark:border-white/[.145] dark:text-zinc-50 dark:hover:bg-white/[.08]"
      >
        {t("previousPage")}
      </button>
      {label && (
        <span className="text-sm text-zinc-600 dark:text-zinc-400">
          {label}
        </span>
      )}
      <button
        type="button"
        onClick={onNext}
        disabled={disabled || !hasNext}
        className="flex h-9 items-center justify-center rounded-full border border-black/[.08] px-4 text-sm font-medium text-black transition-colors hover:bg-black/[.04] disabled:opacity-40 dark:border-white/[.145] dark:text-zinc-50 dark:hover:bg-white/[.08]"
      >
        {t("nextPage")}
      </button>
    </div>
  );
}
