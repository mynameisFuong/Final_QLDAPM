"use client";

import type { ComponentType, ReactNode } from "react";
import {
  VIDEO_STAT_TONES,
  formatVideoCompact,
  videoUi,
  type VideoStatTone,
} from "./video-tokens";

export type VideoStatItem = {
  label: string;
  value: number | string | null | undefined;
  displayValue?: string;
  note?: string;
  icon: ComponentType<{ className?: string }>;
  tone?: VideoStatTone;
};

export function VideoStatCard({
  label,
  value,
  displayValue,
  note,
  icon: Icon,
  tone = "blue",
  loading = false,
}: VideoStatItem & { loading?: boolean }) {
  const styles = VIDEO_STAT_TONES[tone];
  const rendered = displayValue ?? formatVideoCompact(value);

  return (
    <div
      className={`flex min-w-0 items-start gap-3.5 rounded-2xl border px-4 py-4 shadow-[0_8px_22px_rgba(15,35,70,0.04)] sm:px-5 dark:shadow-[0_14px_30px_rgba(0,0,0,0.26)] ${styles.card}`}
    >
      <span
        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${styles.icon}`}
        aria-hidden="true"
      >
        <Icon className="h-5 w-5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className={`text-xs font-medium leading-4 ${videoUi.textSecondary}`}>
          {label}
        </p>
        {loading ? (
          <span className="mt-1.5 block h-7 w-24 animate-pulse rounded-md bg-[#E3E9F3] dark:bg-white/10" />
        ) : (
          <>
            <p
              className={`mt-1 text-2xl font-bold leading-7 tracking-tight tabular-nums ${videoUi.textPrimary}`}
            >
              {rendered}
            </p>
            {note && (
              <p className={`mt-1 text-xs font-semibold leading-4 ${styles.note}`}>
                {note}
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}

export function VideoStatGrid({
  items,
  loading = false,
  columnsClassName,
  children,
}: {
  items?: VideoStatItem[];
  loading?: boolean;
  columnsClassName?: string;
  children?: ReactNode;
}) {
  const cols =
    columnsClassName ??
    (items && items.length >= 6
      ? "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6"
      : items && items.length >= 5
        ? "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5"
        : "grid-cols-1 sm:grid-cols-2 lg:grid-cols-4");

  return (
    <section className={`grid gap-4 ${cols}`}>
      {items
        ? items.map((item) => (
            <VideoStatCard key={item.label} {...item} loading={loading} />
          ))
        : children}
    </section>
  );
}
