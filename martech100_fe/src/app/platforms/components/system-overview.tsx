import { useTranslations } from "next-intl";
import { LuFileText, LuLayers, LuMessageCircle, LuMessageSquareText } from "react-icons/lu";
import type { SystemOverviewItem } from "../platforms.config";

const toneStyles = {
  blue: "bg-blue-50 text-blue-600 border-blue-200 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-400/25 dark:shadow-[0_0_14px_rgba(59,130,246,.25)]",
  purple: "bg-violet-50 text-violet-600 border-violet-200 dark:bg-violet-500/15 dark:text-violet-300 dark:border-violet-400/25 dark:shadow-[0_0_14px_rgba(139,92,246,.25)]",
  cyan: "bg-cyan-50 text-cyan-700 border-cyan-200 dark:bg-cyan-500/15 dark:text-cyan-300 dark:border-cyan-400/25 dark:shadow-[0_0_14px_rgba(34,211,238,.25)]",
  amber: "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-400/25 dark:shadow-[0_0_14px_rgba(245,158,11,.25)]",
};

const toneIcons = {
  blue: LuLayers,
  purple: LuFileText,
  cyan: LuMessageCircle,
  amber: LuMessageSquareText,
};

const toneSurfaces = {
  blue: "bg-gradient-to-br from-[#FAFAF8] to-[#E9EFF6]",
  purple: "bg-gradient-to-br from-[#FAF9F8] to-[#EEEAF4]",
  cyan: "bg-gradient-to-br from-[#FAFAF8] to-[#EAF1F1]",
  amber: "bg-gradient-to-br from-[#FBFAF7] to-[#F2EDE3]",
};

export function SystemOverview({ items }: { items: SystemOverviewItem[] }) {
  const t = useTranslations("platforms.systemOverview");
  return (
    <section className="hub-panel rounded-2xl border border-[#CFD9E4] bg-[#FAF9F6]/80 p-3 shadow-[0_10px_26px_rgba(32,58,91,.10),inset_0_2px_1px_rgba(255,255,255,.9)] backdrop-blur-xl dark:border-sky-400/15 dark:bg-[#0A1426]/85 dark:shadow-[inset_0_1px_0_rgba(255,255,255,.05),0_18px_50px_rgba(0,0,0,.22)]" aria-labelledby="system-overview-title">
      <div className="mb-3.5 flex items-center justify-between gap-3">
        <h2 id="system-overview-title" className="whitespace-nowrap text-[14px] font-bold text-[#14284C] dark:text-slate-100">{t("title")}</h2>
        <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-blue-100 bg-blue-50 px-2 py-1.5 text-[10px] text-[#486386] dark:border-sky-400/20 dark:bg-slate-950/30 dark:text-slate-300">
          {t("currentData")}
        </span>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {items.map((item) => {
          const Icon = toneIcons[item.tone];
          return (
            <article key={item.label} data-tone={item.tone} className={`hub-metric flex min-h-[112px] flex-col rounded-xl border border-[#DADDE2] p-2.5 shadow-[0_5px_12px_rgba(32,58,91,.09),inset_0_1px_0_rgba(255,255,255,.65)] dark:border-sky-400/12 dark:bg-[#0D1A2F]/90 dark:bg-none dark:shadow-[inset_0_1px_0_rgba(255,255,255,.03)] ${toneSurfaces[item.tone]}`}>
              <div className="flex items-start gap-2">
                <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${toneStyles[item.tone]}`}>
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </span>
                <p className="pt-0.5 text-[10px] font-medium leading-[1.35] text-[#425972] dark:text-slate-400">{item.label}</p>
              </div>
              <p className="hub-metric-value mt-auto pt-2 text-center text-[22px] font-bold tracking-[-0.03em] text-[#14284C] dark:text-white">{item.value}</p>
              {"change" in item && (
                <span className="mx-auto mt-1 inline-flex rounded-full bg-emerald-50 px-2 py-0.5 text-[9.5px] font-semibold text-emerald-700 dark:bg-emerald-400/12 dark:text-emerald-300">
                  ↑ {item.change}
                </span>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
