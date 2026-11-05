import { useTranslations } from "next-intl";
import { PlatformIcon } from "./platform-icon";
import type { RecentActivityItem } from "../platforms.config";

export function RecentActivity({ items, light = false }: { items: RecentActivityItem[]; light?: boolean }) {
  const t = useTranslations("platforms.recentActivity");
  return (
    <section className="hub-panel rounded-2xl border border-[#CFD9E4] bg-[#FAF9F6]/80 p-3.5 shadow-[0_10px_26px_rgba(32,58,91,.10),inset_0_2px_1px_rgba(255,255,255,.9)] backdrop-blur-xl dark:border-sky-400/15 dark:bg-[#0A1426]/85 dark:shadow-[inset_0_1px_0_rgba(255,255,255,.04),0_18px_50px_rgba(0,0,0,.22)]" aria-labelledby="recent-activity-title">
      <div className="mb-2 flex items-center justify-between gap-3">
        <h2 id="recent-activity-title" className="text-[15px] font-bold text-[#14284C] dark:text-slate-100">{t("title")}</h2>
        <span className="text-[11px] font-medium text-blue-600 dark:text-blue-400">{t("viewAll")}</span>
      </div>
      {items.length === 0 ? (
        <p className="py-6 text-center text-[12px] text-slate-500">{t("empty")}</p>
      ) : (
      <ul className="divide-y divide-blue-100 dark:divide-sky-400/10">
        {items.map((activity, index) => (
          <li key={`${activity.platform}-${activity.time}-${index}`} className="flex items-start gap-3 py-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-blue-200 bg-blue-50 text-blue-600 shadow-sm dark:border-sky-300/20 dark:bg-blue-500/15 dark:text-blue-200 dark:shadow-[0_0_12px_rgba(59,130,246,.18)]">
              <PlatformIcon daylight={light} icon={activity.icon} className="h-5 w-5" />
            </span>
            <span className="min-w-0 flex-1 pt-0.5">
              <span className="block truncate text-[13px] font-semibold text-[#14284C] dark:text-slate-100">{activity.platform}</span>
              <span className="mt-0.5 block truncate text-[10.5px] text-[#465E79] dark:text-slate-400">{activity.detail}</span>
            </span>
            <time className="shrink-0 pt-1 text-[9.5px] text-[#465E79] dark:text-slate-500">{activity.time}</time>
          </li>
        ))}
      </ul>
      )}
    </section>
  );
}
