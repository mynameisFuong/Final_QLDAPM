import { useTranslations } from "next-intl";
import { LuFileText, LuLayers, LuMessageCircle, LuMessageSquareText } from "react-icons/lu";
import type { SystemOverviewItem } from "../platforms.config";

const toneStyles = {
  blue: "bg-blue-50 text-blue-600 border-blue-200 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-400/25",
  purple: "bg-violet-50 text-violet-600 border-violet-200 dark:bg-violet-500/15 dark:text-violet-300 dark:border-violet-400/25",
  cyan: "bg-cyan-50 text-cyan-700 border-cyan-200 dark:bg-cyan-500/15 dark:text-cyan-300 dark:border-cyan-400/25",
  amber: "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-400/25",
};

const toneIcons = {
  blue: LuLayers,
  purple: LuFileText,
  cyan: LuMessageCircle,
  amber: LuMessageSquareText,
};

export function SystemOverview({ items }: { items: SystemOverviewItem[] }) {
  const t = useTranslations("platforms.systemOverview");
  return (
    <section
      className="rounded-2xl border border-[#CFD9E4] bg-[#FAF9F6]/85 p-3 shadow-[0_10px_26px_rgba(32,58,91,.08)] backdrop-blur-xl dark:border-sky-400/15 dark:bg-[#0A1426]/85 dark:shadow-[inset_0_1px_0_rgba(255,255,255,.04),0_16px_40px_rgba(0,0,0,.22)]"
      aria-labelledby="system-overview-title"
    >
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <h2 id="system-overview-title" className="whitespace-nowrap text-[13.5px] font-bold text-app-ink">
          {t("title")}
        </h2>
        <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full border border-app-border bg-app-muted px-2.5 py-0.5 text-[11.5px] font-medium text-app-ink-muted">
          {t("currentData")}
        </span>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {items.map((item) => {
          const Icon = toneIcons[item.tone];
          return (
            <article
              key={item.label}
              data-tone={item.tone}
              className="flex min-h-[96px] flex-col justify-between rounded-xl border border-app-border bg-app-canvas/70 p-2.5 dark:border-sky-400/12 dark:bg-[#0D1A2F]/90"
            >
              <div className="flex items-center justify-between gap-1.5">
                <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border ${toneStyles[item.tone]}`}>
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
                <p className="text-[20px] font-bold leading-none tracking-[-0.03em] text-app-ink tabular-nums">
                  {item.value}
                </p>
              </div>
              <div className="mt-2">
                <p className="text-[12px] font-medium leading-[1.35] text-app-ink-muted">{item.label}</p>
                {"change" in item && (
                  <span className="mt-1 inline-flex w-fit rounded-full bg-app-success-soft px-2 py-0.5 text-[10px] font-semibold text-app-success">
                    ↑ {item.change}
                  </span>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
