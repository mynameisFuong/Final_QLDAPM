import Link from "next/link";
import { useTranslations } from "next-intl";
import { LuArrowRight } from "react-icons/lu";
import { PlatformIcon } from "./platform-icon";
import type { RecentActivityItem } from "../platforms.config";

export function RecentActivity({ items, light = false }: { items: RecentActivityItem[]; light?: boolean }) {
  const t = useTranslations("platforms.recentActivity");
  return (
    <section
      className="rounded-2xl border border-[#CFD9E4] bg-[#FAF9F6]/85 p-3 shadow-[0_10px_26px_rgba(32,58,91,.08)] backdrop-blur-xl dark:border-sky-400/15 dark:bg-[#0A1426]/85 dark:shadow-[inset_0_1px_0_rgba(255,255,255,.04),0_16px_40px_rgba(0,0,0,.22)]"
      aria-labelledby="recent-activity-title"
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 id="recent-activity-title" className="whitespace-nowrap text-[13.5px] font-bold text-app-ink">
          {t("title")}
        </h2>
        <Link
          href="/notifications"
          className="inline-flex min-h-[28px] shrink-0 items-center gap-1 whitespace-nowrap px-1 py-1 text-[12px] font-semibold text-app-primary-ink transition hover:underline"
        >
          {t("viewAll")}
          <LuArrowRight className="h-3 w-3" aria-hidden="true" />
        </Link>
      </div>
      {items.length === 0 ? (
        <p className="py-6 text-center text-xs text-app-ink-muted">{t("empty")}</p>
      ) : (
        <ul className="divide-y divide-app-border">
          {items.map((activity, index) => (
            <li key={`${activity.platform}-${activity.time}-${index}`} className="flex items-start gap-3 py-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-app-border bg-app-primary-soft text-app-primary-ink">
                <PlatformIcon daylight={light} icon={activity.icon} className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1 pt-0.5">
                <span className="block truncate text-[13px] font-semibold text-app-ink">
                  {activity.platform}
                </span>
                <span className="mt-0.5 block truncate text-[12px] text-app-ink-muted">
                  {activity.detail}
                </span>
              </span>
              <time className="shrink-0 pt-0.5 text-[11.5px] text-app-ink-muted tabular-nums">
                {activity.time}
              </time>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
