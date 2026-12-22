"use client";

import type { PointerEventHandler } from "react";
import { useTranslations } from "next-intl";
import { useTheme } from "@/app/theme";
import { PlatformIcon } from "./platform-icon";
import { DAYLIGHT_PLATFORM_COLORS } from "./daylight-palette";
import type { PlatformConfig } from "../platforms.config";

type PlatformCardProps = {
  platform: PlatformConfig;
  compact?: boolean;
  loading?: boolean;
  hovered?: boolean;
  onHoverChange?: (hovered: boolean) => void;
  onActivate: (platform: PlatformConfig) => void;
  onRetry?: () => void;
  onPointerDown?: PointerEventHandler<HTMLButtonElement>;
  onPointerMove?: PointerEventHandler<HTMLButtonElement>;
  onPointerUp?: PointerEventHandler<HTMLButtonElement>;
  onPointerCancel?: PointerEventHandler<HTMLButtonElement>;
};

export function PlatformCard({
  platform,
  compact = false,
  loading = false,
  hovered = false,
  onHoverChange,
  onActivate,
  onRetry,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
}: PlatformCardProps) {
  const t = useTranslations("platforms.platformCard");
  const tStats = useTranslations("platforms.stats");
  const { theme } = useTheme();
  const light = theme === "light";
  const day = DAYLIGHT_PLATFORM_COLORS[platform.id];
  const startHover = () => onHoverChange?.(true);
  const stopHover = () => onHoverChange?.(false);
  const connected = platform.status === "connected";
  const unavailable = platform.status === "unavailable";
  const comingSoon = !platform.enabled;

  return (
    <div className="relative">
    <button
      type="button"
      onClick={() => onActivate(platform)}
      onPointerEnter={startHover}
      onPointerLeave={stopHover}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onFocus={startHover}
      onBlur={stopHover}
      data-platform={platform.id}
      data-emphasized={hovered}
      aria-label={t("openWorkspace", { name: platform.name })}
      className={`hub-platform-card group relative block border text-left outline-none [transform-style:preserve-3d] transition-[transform,border-color,box-shadow] duration-300 focus-visible:ring-2 focus-visible:ring-cyan-300 ${comingSoon ? "cursor-default opacity-80" : "cursor-grab active:cursor-grabbing"} ${light ? "text-[#15284A] backdrop-blur-lg" : "text-white backdrop-blur-md"} ${
        compact ? "w-full rounded-[24px] p-2" : "w-[354px] rounded-[28px] p-[13px]"
      }`}
      style={{
        borderColor: light ? day.border : `${platform.glow}${hovered ? "80" : "3A"}`,
        background: light
          ? "linear-gradient(145deg, rgba(255,255,255,.95) 0%, rgba(232,240,247,.7) 26%, rgba(174,194,215,.55) 54%, rgba(253,251,247,.92) 100%)"
          : `linear-gradient(150deg, ${platform.color}30 0%, rgba(16,26,56,.34) 46%, ${platform.glow}16 100%)`,
        boxShadow: light
          ? hovered
            ? `0 22px 40px rgba(27,54,94,.24), 0 5px 10px rgba(27,54,94,.15), 0 0 0 2px ${day.accent}30, 0 0 26px ${day.accent}20, inset 0 2px 1px rgba(255,255,255,.95), inset 0 -2px 2px rgba(56,85,129,.22)`
            : `0 14px 26px rgba(27,54,94,.18), 0 3px 7px rgba(27,54,94,.13), 0 0 18px ${day.accent}16, inset 0 2px 1px rgba(255,255,255,.95), inset 0 -2px 2px rgba(56,85,129,.2)`
          : hovered
            ? `0 0 48px ${platform.glow}5C, 0 22px 50px rgba(0,0,0,.4), inset 0 0 30px ${platform.color}26`
            : `0 0 30px ${platform.glow}24, 0 18px 42px rgba(0,0,0,.36), inset 0 0 24px ${platform.color}16`,
        transform: hovered ? (light ? "translateY(-6px) translateZ(18px)" : "translateZ(18px)") : "translateZ(0)",
        touchAction: "none",
      }}
    >
      <span
        className={`hub-platform-surface relative block overflow-hidden border transition-[border-color,box-shadow] duration-300 ${
          compact ? "min-h-[168px] rounded-[18px] p-5" : "rounded-[20px] px-[18px] pb-[15px] pt-[17px]"
        }`}
        style={{
          borderColor: light ? day.border : `${platform.glow}${hovered ? "B8" : "6E"}`,
          background: light
            ? day.surface
            : `linear-gradient(150deg, ${platform.color}5C 0%, ${platform.color}24 32%, rgba(10,18,40,.84) 66%, rgba(6,12,30,.92) 100%)`,
          boxShadow: light
            ? `inset 0 2px 1px rgba(255,255,255,.95), inset 0 -2px 6px ${day.accent}28, inset 1px 0 0 rgba(255,255,255,.75)`
            : hovered
              ? `inset 0 1px 0 rgba(255,255,255,.22), inset 0 0 34px ${platform.glow}38`
              : `inset 0 1px 0 rgba(255,255,255,.16), inset 0 0 26px ${platform.glow}1E`,
        }}
      >
        {/* Glass sheen and corner glow */}
        {light && <span aria-hidden="true" className="hub-brand-bar absolute inset-x-5 top-0 h-[3px] rounded-b-full" style={{ background: day.accent }} />}
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b to-transparent ${light ? "from-white/60" : "from-white/[0.09]"}`}
        />
        {light && <span aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[linear-gradient(120deg,transparent_20%,rgba(255,255,255,.08)_31%,rgba(255,255,255,.58)_34%,rgba(255,255,255,.06)_38%,transparent_58%)]" />}
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute -left-10 -top-12 h-32 w-32 rounded-full blur-2xl transition-opacity duration-300 ${light ? "hidden" : "opacity-40 group-hover:opacity-70"}`}
          style={{ backgroundColor: platform.glow }}
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-6 top-0 h-px"
          style={{ background: `linear-gradient(90deg, transparent, ${light ? day.accent : `${platform.glow}CC`}, transparent)` }}
        />

        <span className={`relative flex items-start ${compact ? "gap-4" : "gap-[18px]"}`}>
          <span
            className={`${compact ? "h-[58px] w-[58px] rounded-[15px]" : "h-16 w-16 rounded-[17px]"} flex shrink-0 items-center justify-center border`}
            style={{
              borderColor: light ? day.border : `${platform.glow}66`,
              background: light
                ? day.iconSurface
                : `linear-gradient(150deg, rgba(255,255,255,.14), ${platform.color}2A 45%, rgba(6,12,30,.88))`,
              boxShadow: light
                ? "0 6px 12px rgba(36,59,94,.15), inset 0 2px 1px rgba(255,255,255,1), inset 0 -2px 3px rgba(36,59,94,.14)"
                : `0 0 26px ${platform.glow}50, inset 0 1px 0 rgba(255,255,255,.2), inset 0 0 14px ${platform.glow}22`,
            }}
          >
            <PlatformIcon daylight={light} icon={platform.icon} className={compact ? "h-8 w-8" : "h-9 w-9"} />
          </span>
          <span className="min-w-0 flex-1 pt-0.5">
            <span className={`block truncate font-bold tracking-[-0.02em] ${light ? "text-[#0D2340] [text-shadow:0_1px_0_rgba(255,255,255,.35)]" : "text-white drop-shadow-[0_0_10px_rgba(255,255,255,.18)]"} ${compact ? "text-lg" : "text-[21px] leading-6"}`}>
              {platform.name}
            </span>
            <span className={`block ${compact ? "mt-2.5 space-y-2" : "mt-2.5 space-y-[7px]"}`}>
              {platform.stats.map((stat) => (
                <span
                  key={stat.label}
                  className={`flex items-center gap-2.5 ${light ? "text-[#284565]" : "text-slate-200"} ${compact ? "text-xs" : "text-[14.5px] leading-5"}`}
                >
                  <span
                    className="h-[7px] w-[7px] shrink-0 rounded-full"
                    style={{ backgroundColor: light ? day.accent : platform.glow, boxShadow: light ? "none" : `0 0 8px ${platform.glow}` }}
                  />
                  <span>
                    <strong className={`font-semibold ${light ? "text-[#13264B]" : "text-white"}`}>{loading ? "—" : stat.value}</strong>{" "}
                    {tStats(stat.label)}
                  </span>
                </span>
              ))}
            </span>
          </span>
        </span>

        <span className={`relative flex items-center font-semibold ${compact ? "mt-4 gap-2 text-xs" : "mt-3.5 gap-2.5 text-[14px]"}`}>
          {loading ? (
            <>
              <span className="hub-status-dot h-2.5 w-2.5 shrink-0 animate-pulse rounded-full bg-slate-400 dark:bg-slate-500" />
              <span className={light ? "text-[#536A85]" : "text-slate-400"}>{t("loading")}</span>
            </>
          ) : comingSoon ? (
            <span className={`rounded-full border font-medium ${light ? "border-slate-200 bg-app-surface/80 text-slate-600" : "border-white/15 bg-white/[0.06] text-slate-200 shadow-[inset_0_1px_0_rgba(255,255,255,.08)]"} ${compact ? "px-2.5 py-0.5 text-[10px]" : "px-3.5 py-1 text-[12px]"}`}>
              {t("comingSoon")}
            </span>
          ) : unavailable ? (
            <span
              className="inline-flex items-center gap-2"
              title={t("unavailableHint")}
            >
              <span className="hub-status-dot h-2.5 w-2.5 shrink-0 rounded-full bg-amber-500/80 dark:bg-amber-400/80" />
              <span className={light ? "text-[#475569]" : "text-slate-300"}>
                {t("unavailable")}
              </span>
            </span>
          ) : (
            <>
              <span
                data-connected={connected}
                className={`hub-status-dot h-2.5 w-2.5 shrink-0 rounded-full ${connected ? "bg-emerald-600 dark:bg-emerald-400" : "bg-rose-600 dark:bg-rose-500"}`}
                style={{ boxShadow: light ? "none" : connected ? "0 0 12px #34D399" : "0 0 10px rgba(244,63,94,.65)" }}
              />
              <span className={connected ? (light ? "text-[#10543A]" : "text-emerald-300") : (light ? "text-[#8D1637]" : "text-rose-400")}>
                {connected ? t("connected") : t("disconnected")}
              </span>
            </>
          )}
        </span>
      </span>
    </button>
    {!loading && unavailable && onRetry && (
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          onRetry();
        }}
        title={t("unavailableHint")}
        className={`absolute z-10 inline-flex min-h-[28px] items-center rounded-full border font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
          compact ? "bottom-5 right-5 px-3 py-1 text-[11.5px]" : "bottom-[26px] right-[28px] px-3 py-1 text-[12px]"
        } ${
          light
            ? "border-slate-300 bg-white/95 text-slate-700 shadow-sm hover:border-blue-400 hover:text-blue-700"
            : "border-white/20 bg-slate-900/80 text-slate-100 hover:border-sky-300/60 hover:text-white"
        }`}
      >
        {t("retry")}
      </button>
    )}
    </div>
  );
}
