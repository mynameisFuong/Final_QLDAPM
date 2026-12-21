"use client";

import { useTranslations } from "next-intl";
import { LayoutGrid, List } from "lucide-react";
import { videoUi } from "./video-tokens";

export function VideoViewToggle({
  value,
  onChange,
  gridLabel,
  listLabel,
}: {
  value: "grid" | "list";
  onChange: (next: "grid" | "list") => void;
  gridLabel?: string;
  listLabel?: string;
}) {
  const t = useTranslations("workspaceShared.video.view");
  return (
    <div
      role="group"
      aria-label={t("label")}
      className={`inline-flex h-9 shrink-0 items-center rounded-xl p-0.5 ${videoUi.inset}`}
    >
      <button
        type="button"
        aria-pressed={value === "grid"}
        onClick={() => onChange("grid")}
        className={`inline-flex h-full items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-xs font-semibold transition ${videoUi.focusRing} ${
          value === "grid"
            ? "bg-white text-[#13213A] shadow-sm dark:bg-[#2563EB]/25 dark:text-white"
            : `${videoUi.textSecondary} hover:text-[#13213A] dark:hover:text-white`
        }`}
      >
        <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
        <span>{gridLabel ?? t("grid")}</span>
      </button>
      <button
        type="button"
        aria-pressed={value === "list"}
        onClick={() => onChange("list")}
        className={`inline-flex h-full items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-xs font-semibold transition ${videoUi.focusRing} ${
          value === "list"
            ? "bg-white text-[#13213A] shadow-sm dark:bg-[#2563EB]/25 dark:text-white"
            : `${videoUi.textSecondary} hover:text-[#13213A] dark:hover:text-white`
        }`}
      >
        <List className="h-3.5 w-3.5" aria-hidden="true" />
        <span>{listLabel ?? t("list")}</span>
      </button>
    </div>
  );
}
