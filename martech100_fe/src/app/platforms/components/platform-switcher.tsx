"use client";

import { AnchoredPopover } from "@/app/components/anchored-popover";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { LuArrowRight, LuChevronDown } from "react-icons/lu";
import { PlatformIcon } from "./platform-icon";
import { allChannels, platforms, type PlatformIconName, type PlatformId } from "../platforms.config";

type SwitcherEntry = {
  id: PlatformId | "omnichannel";
  name: string;
  color: string;
  icon: PlatformIconName;
  enabled: boolean;
  route: string;
};

const omnichannelEntry: SwitcherEntry = {
  id: "omnichannel",
  name: allChannels.name,
  color: allChannels.color,
  icon: "channels",
  enabled: true,
  route: allChannels.route,
};

const switcherPlatforms: SwitcherEntry[] = [omnichannelEntry, ...platforms];

export function PlatformSwitcher({
  collapsed,
  current,
}: {
  collapsed: boolean;
  current?: PlatformId | "omnichannel";
}) {
  const t = useTranslations("platforms.switcher");
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const active = switcherPlatforms.find((platform) => platform.id === current);

  useEffect(() => {
    if (!open) return;
    const handlePointer = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handlePointer);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handlePointer);
      document.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  if (!active) return null;
  // The TikTok mark is white, so it needs a dark backdrop on the light tiles.
  const iconBackdrop = active.icon === "tiktok" ? { backgroundColor: "#111827" } : undefined;

  if (collapsed) {
    return (
      <div className="mx-4 mb-4">
        <Link
          href="/platforms"
          className="flex h-[68px] items-center justify-center rounded-2xl border border-app-border bg-app-surface transition hover:border-[#B9D2FF] dark:border-[rgba(120,160,220,0.14)] dark:bg-[#0B1628] dark:hover:border-[rgba(120,160,220,0.3)]"
          title={t("switchPlatform")}
          aria-label={t("switchPlatform")}
        >
          <span className="flex items-center justify-center rounded-lg" style={iconBackdrop}>
            <PlatformIcon icon={active.icon} className="h-7 w-7" />
          </span>
        </Link>
      </div>
    );
  }

  return (
    <div ref={containerRef} className="relative mx-5 mb-4">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-haspopup="menu"
        className="flex h-[68px] w-full items-center gap-3 rounded-2xl border border-app-border bg-app-surface px-3.5 text-left shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition hover:border-[#B9D2FF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1877F2] dark:border-[rgba(120,160,220,0.14)] dark:bg-[#0B1628]/80 dark:shadow-none dark:hover:border-[rgba(120,160,220,0.28)]"
      >
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-app-border bg-app-muted dark:border-[rgba(120,160,220,0.12)] dark:bg-[#0F1F3A]" style={iconBackdrop}>
          <PlatformIcon icon={active.icon} className="h-8 w-8" />
        </span>
        <span className="min-w-0 flex-1 leading-tight">
          <span className="block truncate text-[15px] font-semibold text-[#17243D] dark:text-slate-100">
            {active.name}
          </span>
          <span className="mt-1 block text-[12px] text-app-ink-muted dark:text-[#8C9AB3]">Workspace</span>
        </span>
        <LuChevronDown
          aria-hidden="true"
          className={`h-[18px] w-[18px] shrink-0 text-app-ink-muted transition-transform dark:text-[#AEB9CC] ${open ? "rotate-180" : ""}`}
        />
      </button>

      {open && (
        <AnchoredPopover anchorRef={containerRef} width={240} placement="bottom" align="start"
          role="menu"
          className="overflow-hidden rounded-2xl border border-app-border bg-app-surface p-1.5 shadow-[0_18px_40px_rgba(15,23,42,0.14)] dark:border-[rgba(120,160,220,0.16)] dark:bg-[#0D1A2E] dark:shadow-[0_18px_40px_rgba(0,0,0,0.45)]"
        >
          {switcherPlatforms.map((platform) => {
            const isCurrent = platform.id === active.id;
            return (
              <Link
                key={platform.id}
                href={platform.route}
                role="menuitem"
                onClick={() => setOpen(false)}
                className={`flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-[13px] transition ${
                  isCurrent
                    ? "bg-app-muted font-semibold text-[#1565D8] dark:bg-[#1877F2]/15 dark:text-[#CFE0FF]"
                    : "text-[#354B6B] hover:bg-app-muted dark:text-slate-300 dark:hover:bg-white/5"
                }`}
              >
                <span
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-white"
                  style={{ backgroundColor: platform.color }}
                >
                  <PlatformIcon icon={platform.icon} className="h-4 w-4" />
                </span>
                <span className="flex-1">{platform.name}</span>
                {!platform.enabled && (
                  <span className="rounded-full bg-app-muted px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-app-ink-muted dark:bg-white/5 dark:text-slate-400">
                    {t("comingSoon")}
                  </span>
                )}
              </Link>
            );
          })}
          <div className="my-1 h-px bg-app-muted dark:bg-[rgba(120,160,220,0.12)]" />
          <Link
            href="/platforms"
            role="menuitem"
            onClick={() => setOpen(false)}
            className="flex items-center justify-center gap-1.5 rounded-xl px-2.5 py-2 text-[13px] font-semibold text-[#1877F2] transition hover:bg-blue-50 dark:text-[#6EA8FF] dark:hover:bg-[#1877F2]/10"
          >
            {t("switchPlatform")}
            <LuArrowRight aria-hidden="true" className="h-4 w-4" />
          </Link>
        </AnchoredPopover>
      )}
    </div>
  );
}
