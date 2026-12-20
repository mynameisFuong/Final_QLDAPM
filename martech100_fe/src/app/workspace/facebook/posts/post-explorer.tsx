"use client";

import { useEffect, useMemo, useState } from "react";
import { useUrlFilterState, choiceFilterCodec, jsonFilterCodec, textFilterCodec } from "@/lib/use-url-filter-state";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import { apiFetch, ApiError } from "@/lib/api-client";
import {
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  CommentIcon,
  DocumentIcon,
  ExternalLinkIcon,
  FilterIcon,
  ImageIcon,
  LightbulbIcon,
  LikeIcon,
  LinkIcon,
  MoreIcon,
  PlayIcon,
  ReportIcon,
  ResetIcon,
  SearchIcon,
  ShareIcon,
  SortIcon,
  SparklesIcon,
  VideoIcon,
} from "@/app/workspace/components/icons";
import {
  FacebookPageAvatar,
  getFacebookPostMediaUrl,
} from "../facebook-page-avatar";
import type { AggregatedPost, PostContentType } from "../types";

type TabValue = "all" | PostContentType;
type SortValue = "newest" | "oldest";
const POST_TYPE_CODEC = choiceFilterCodec<TabValue>(["all", "image", "video", "link", "text"]);
const POST_SORT_CODEC = choiceFilterCodec<SortValue>(["newest", "oldest"]);
const POST_INTERACTION_CODEC = jsonFilterCodec<InteractionFilter>();
type InteractionMetric = "reactions" | "comments" | "shares" | "total" | "reach" | "views";
type InteractionOrder = "highest" | "lowest";
type InteractionStatus = "all" | "has" | "none";

type InteractionFilter = {
  metric: InteractionMetric | null;
  status: InteractionStatus;
  order: InteractionOrder | null;
  min: string;
  max: string;
};

const PAGE_SIZE = 12;
const EMPTY_INTERACTION_FILTER: InteractionFilter = {
  metric: null,
  status: "all",
  order: null,
  min: "",
  max: "",
};

function getInteractionMetrics(
  t: (key: string) => string,
): { value: InteractionMetric; label: string }[] {
  return [
    { value: "reach", label: t("metricReach") },
    { value: "views", label: t("metricViews") },
    { value: "reactions", label: t("metricReactions") },
    { value: "comments", label: t("metricComments") },
    { value: "shares", label: t("metricShares") },
    { value: "total", label: t("metricTotal") },
  ];
}

function getTypeLabels(t: (key: string) => string): Record<PostContentType, string> {
  return {
    image: t("typeImage"),
    video: t("typeVideo"),
    link: t("typeLink"),
    text: t("typeText"),
  };
}

const typeStyles: Record<PostContentType, string> = {
  image: "bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-300",
  video: "bg-violet-50 text-violet-600 dark:bg-violet-500/15 dark:text-violet-300",
  link: "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300",
  text: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300",
};

function formatDate(value: string | undefined, includeTime: boolean, t: (key: string) => string) {
  if (!value) return t("unknownTime");
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return t("unknownTime");
  return new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    ...(includeTime ? { hour: "2-digit", minute: "2-digit", hour12: false } : {}),
  })
    .format(date)
    .replace(",", "");
}

function formatCompactMetric(value?: number) {
  if (value === undefined) return "—";
  return new Intl.NumberFormat("vi-VN", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(value);
}

function interactionTotal(post: AggregatedPost) {
  const values = [post.metrics.reactions, post.metrics.comments, post.metrics.shares].filter(
    (value): value is number => typeof value === "number",
  );
  return values.length ? values.reduce((sum, value) => sum + value, 0) : undefined;
}

function interactionMetricValue(post: AggregatedPost, metric: InteractionMetric) {
  if (metric === "total") return interactionTotal(post);
  return post.metrics[metric];
}

function parseOptionalCount(value: string) {
  if (!value.trim()) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.max(0, parsed) : undefined;
}

function PostAvatar({ post, large = false }: { post: AggregatedPost; large?: boolean }) {
  const t = useTranslations("posts.postExplorer");
  const size = large ? "h-12 w-12 text-base" : "h-9 w-9 text-[12px]";

  return (
    <FacebookPageAvatar
      pageId={post.pageId}
      name={post.pageName}
      pictureUrl={post.pagePictureUrl}
      alt={t("avatarAlt", { name: post.pageName })}
      className={size}
    />
  );
}

function PostMedia({ post, detail = false }: { post: AggregatedPost; detail?: boolean }) {
  const t = useTranslations("posts.postExplorer");
  const mediaSrc =
    post.thumbnailUrl || post.contentType === "image"
      ? getFacebookPostMediaUrl(post.id, post.thumbnailUrl)
      : null;
  const [failed, setFailed] = useState(false);
  const [prevSrc, setPrevSrc] = useState(mediaSrc);
  if (prevSrc !== mediaSrc) {
    setPrevSrc(mediaSrc);
    setFailed(false);
  }

  if (detail && post.contentType === "video" && post.videoUrl) {
    return (
      <video
        controls
        preload="metadata"
        poster={mediaSrc ?? post.thumbnailUrl}
        className="max-h-[440px] w-full rounded-2xl bg-slate-950 object-contain"
      >
        <source src={post.videoUrl} />
      </video>
    );
  }

  if (mediaSrc && !failed) {
    return (
      <div className={`group/media relative overflow-hidden bg-slate-100 dark:bg-slate-800 ${detail ? "rounded-2xl" : "aspect-[1.82/1]"}`}>
        {/* eslint-disable-next-line @next/next/no-img-element -- served by our cached Graph API post media proxy */}
        <img
          src={mediaSrc}
          alt={post.message ? t("postImageAltWithText", { text: post.message.slice(0, 80) }) : t("postImageAlt")}
          referrerPolicy="no-referrer"
          loading="lazy"
          onError={() => setFailed(true)}
          className={`${detail ? "max-h-[440px]" : "h-full"} w-full object-cover transition-transform duration-300 group-hover/media:scale-[1.025]`}
        />
        {post.contentType === "video" && (
          <span className="absolute inset-0 flex items-center justify-center bg-slate-950/15">
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-slate-950/70 text-white shadow-lg backdrop-blur-sm">
              <PlayIcon className="h-7 w-7" />
            </span>
          </span>
        )}
      </div>
    );
  }

  if (detail) return null;

  const Icon =
    post.contentType === "image"
      ? ImageIcon
      : post.contentType === "video"
        ? VideoIcon
        : post.contentType === "link"
          ? LinkIcon
          : DocumentIcon;
  const fallbackLabel =
    post.contentType === "image"
      ? t("typeImage")
      : post.contentType === "video"
        ? t("typeVideo")
        : post.contentType === "link"
          ? t("linkPost")
          : t("textPost");

  return (
    <div className="flex aspect-[1.82/1] items-center justify-center bg-gradient-to-br from-[#F4F7FC] via-white to-[#EDF3FC] px-5 text-center dark:from-slate-900 dark:via-slate-900 dark:to-slate-800">
      <div>
        <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-white text-[#7190BC] shadow-sm ring-1 ring-[#E5EBF5] dark:bg-slate-800 dark:ring-slate-700">
          <Icon className="h-5.5 w-5.5" />
        </span>
        <p className="mt-2 text-[11px] font-semibold text-[#64748B] dark:text-slate-300">
          {fallbackLabel}
        </p>
      </div>
    </div>
  );
}

function TopPostThumb({ post }: { post: AggregatedPost }) {
  const mediaSrc =
    post.thumbnailUrl || post.contentType === "image"
      ? getFacebookPostMediaUrl(post.id, post.thumbnailUrl)
      : null;
  const [failed, setFailed] = useState(false);
  const [prevSrc, setPrevSrc] = useState(mediaSrc);
  if (prevSrc !== mediaSrc) {
    setPrevSrc(mediaSrc);
    setFailed(false);
  }

  if (mediaSrc && !failed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- served by our cached Graph API post media proxy
      <img
        src={mediaSrc}
        alt=""
        referrerPolicy="no-referrer"
        loading="lazy"
        onError={() => setFailed(true)}
        className="h-10 w-16 shrink-0 rounded-lg bg-slate-100 object-cover dark:bg-slate-800"
      />
    );
  }

  const Icon = post.contentType === "image" ? ImageIcon : post.contentType === "video" ? VideoIcon : DocumentIcon;
  return (
    <span className="flex h-10 w-16 shrink-0 items-center justify-center rounded-lg bg-[#F3F6FB] text-[#8AA0BE] dark:bg-slate-800">
      <Icon className="h-4 w-4" />
    </span>
  );
}

function MetricRow({ post, compact = false }: { post: AggregatedPost; compact?: boolean }) {
  const t = useTranslations("posts.postExplorer");
  const itemClass = compact
    ? "inline-flex items-center gap-1 text-[10px] font-medium text-[#64748B] dark:text-slate-400"
    : "inline-flex items-center gap-1.5 text-xs font-medium text-[#52627A] dark:text-slate-300";
  const iconClass = compact ? "h-3.5 w-3.5" : "h-4 w-4";

  return (
    <div className={`flex flex-wrap items-center ${compact ? "gap-3" : "gap-5"}`}>
      {post.metrics.reach !== undefined && (
        <span className={itemClass} title={t("metricReachTitle")}>R {formatCompactMetric(post.metrics.reach)}</span>
      )}
      {post.metrics.views !== undefined && (
        <span className={itemClass} title={t("metricViewsTitle")}>V {formatCompactMetric(post.metrics.views)}</span>
      )}
      <span className={itemClass} title={t("metricEngagementTitle")}><LikeIcon className={`${iconClass} text-[#2563EB]`} />{formatCompactMetric(post.metrics.reactions)}</span>
      <span className={itemClass} title={t("metricCommentsTitle")}><CommentIcon className={`${iconClass} text-[#5377A9]`} />{formatCompactMetric(post.metrics.comments)}</span>
      <span className={itemClass} title={t("metricSharesTitle")}><ShareIcon className={`${iconClass} text-[#5377A9]`} />{formatCompactMetric(post.metrics.shares)}</span>
    </div>
  );
}

function PostCard({
  post,
  selected,
  menuOpen,
  onSelect,
  onToggleMenu,
}: {
  post: AggregatedPost;
  selected: boolean;
  menuOpen: boolean;
  onSelect: () => void;
  onToggleMenu: () => void;
}) {
  const t = useTranslations("posts.postExplorer");
  const typeLabels = getTypeLabels(t);
  return (
    <article
      tabIndex={0}
      role="button"
      aria-label={t("postDetailAriaLabel", { name: post.pageName })}
      onClick={onSelect}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") onSelect();
      }}
      className={`dashboard-reveal dashboard-hover-lift group relative cursor-pointer overflow-visible rounded-2xl border bg-white outline-none transition focus-visible:ring-2 focus-visible:ring-[#2563EB] dark:bg-[#111827] ${selected ? "border-[#8BB5FF] shadow-[0_10px_28px_rgba(37,99,235,0.13)]" : "border-[#E2E8F0] shadow-[0_4px_16px_rgba(31,64,115,0.045)] dark:border-slate-800"}`}
    >
      <div className="flex min-w-0 items-center gap-2.5 px-3.5 py-3">
        <PostAvatar post={post} />
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-[12px] font-bold text-[#17243D] dark:text-slate-100">{post.pageName}</h3>
          <p className="mt-0.5 text-[10px] text-[#8290A8] dark:text-slate-400">{formatDate(post.createdTime, true, t)}</p>
        </div>
        <div className="relative">
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onToggleMenu();
            }}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[#64748B] transition hover:bg-[#F1F5FB] hover:text-[#2563EB] dark:hover:bg-slate-800"
            aria-label={t("postOptionsAriaLabel")}
            aria-expanded={menuOpen}
          >
            <MoreIcon className="h-5 w-5" />
          </button>
          {menuOpen && (
            <div className="absolute right-0 top-9 z-20 w-44 rounded-xl border border-[#E2E8F0] bg-white p-1.5 shadow-xl dark:border-slate-700 dark:bg-slate-900">
              {post.permalinkUrl ? (
                <a
                  href={post.permalinkUrl}
                  target="_blank"
                  rel="noreferrer"
                  onClick={(event) => event.stopPropagation()}
                  className="flex items-center gap-2 rounded-lg px-3 py-2 text-[12px] font-semibold text-[#354B6B] hover:bg-[#F5F7FB] dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <ExternalLinkIcon className="h-4 w-4" />
                  {t("viewOnFacebook")}
                </a>
              ) : (
                <span className="block px-3 py-2 text-[12px] text-[#94A3B8]">{t("noOriginalLink")}</span>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="mx-2.5 overflow-hidden rounded-xl">
        <PostMedia post={post} />
      </div>

      <div className="px-3.5 pb-3.5 pt-3">
        <p className="line-clamp-3 min-h-12 whitespace-pre-line text-[11px] leading-4 text-[#263956] dark:text-slate-300">
          {post.message || t("noTextContent")}
        </p>
        <div className="mt-2.5 flex items-center justify-between gap-2">
          <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-[10px] font-semibold ${typeStyles[post.contentType]}`}>
            {typeLabels[post.contentType]}
          </span>
          <MetricRow post={post} compact />
        </div>
      </div>
    </article>
  );
}

function SelectField({
  value,
  onChange,
  label,
  children,
  icon,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  children: React.ReactNode;
  icon?: React.ReactNode;
}) {
  return (
    <label className="relative block min-w-0">
      <span className="sr-only">{label}</span>
      {icon && <span className="pointer-events-none absolute left-3 top-1/2 z-10 -translate-y-1/2 text-[#6E819C]">{icon}</span>}
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={`h-10 w-full appearance-none rounded-xl border border-[#DCE4F0] bg-white pr-9 text-[11px] font-semibold text-[#354B6B] outline-none transition hover:border-[#B9C8DC] focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 ${icon ? "pl-9" : "pl-3"}`}
      >
        {children}
      </select>
      <ChevronDownIcon className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6E819C]" />
    </label>
  );
}

function FilterCheckbox({
  checked,
  label,
  onChange,
}: {
  checked: boolean;
  label: string;
  onChange: () => void;
}) {
  return (
    <label className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-2 text-[12px] font-medium text-[#354B6B] transition hover:bg-[#F5F7FB] dark:text-slate-200 dark:hover:bg-slate-800">
      <input
        type="checkbox"
        checked={checked}
        onChange={onChange}
        className="h-4 w-4 cursor-pointer rounded border-[#C7D2E2] accent-[#2563EB]"
      />
      {label}
    </label>
  );
}

function InteractionFilterPanel({
  value,
  onChange,
  onApply,
  onReset,
  onClose,
}: {
  value: InteractionFilter;
  onChange: (value: InteractionFilter) => void;
  onApply: () => void;
  onReset: () => void;
  onClose: () => void;
}) {
  const t = useTranslations("posts.postExplorer");
  const interactionMetrics = getInteractionMetrics(t);
  const min = parseOptionalCount(value.min);
  const max = parseOptionalCount(value.max);
  const invalidRange = min !== undefined && max !== undefined && min > max;
  const canApply = Boolean((value.metric || value.status !== "all") && !invalidRange);
  const quantityDisabled = value.status === "none"
    || (!value.metric && value.status === "all");

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/35 p-4 backdrop-blur-[1px]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="interaction-filter-title"
        className="flex w-[360px] max-w-full flex-col overflow-hidden rounded-2xl border border-[#DCE4F0] bg-white text-left shadow-[0_24px_70px_rgba(15,23,42,0.32)] dark:border-slate-700 dark:bg-[#111827]"
        style={{ height: "min(680px, calc(100dvh - 2rem))" }}
      >
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[#E8EDF5] px-4 py-3.5 dark:border-slate-800">
        <div className="flex items-center gap-2">
          <FilterIcon className="h-4 w-4 text-[#2563EB]" />
          <h3 id="interaction-filter-title" className="text-[13px] font-bold text-[#17243D] dark:text-slate-100">{t("filterPanelTitle")}</h3>
        </div>
        <button type="button" onClick={onClose} className="flex h-7 w-7 items-center justify-center rounded-lg text-[#64748B] transition hover:bg-[#F1F5FB] dark:hover:bg-slate-800" aria-label={t("closeFilter")}>
          <CloseIcon className="h-4 w-4" />
        </button>
      </div>

      <div className="min-h-0 flex-1 touch-pan-y overflow-y-auto overscroll-contain px-4 pb-4" onWheel={(event) => event.stopPropagation()}>
        <fieldset className="mt-4">
          <legend className="mb-1 px-2 text-[11px] font-bold uppercase tracking-[0.08em] text-[#64748B] dark:text-slate-400">{t("filterByLegend")}</legend>
          {interactionMetrics.map((item) => (
            <FilterCheckbox
              key={item.value}
              checked={value.metric === item.value}
              label={item.label}
              onChange={() => onChange({ ...value, metric: value.metric === item.value ? null : item.value })}
            />
          ))}
        </fieldset>

        <fieldset className="mt-3 border-t border-[#E8EDF5] pt-3 dark:border-slate-800">
          <legend className="mb-1 px-2 text-[11px] font-bold uppercase tracking-[0.08em] text-[#64748B] dark:text-slate-400">{t("statusLegend")}</legend>
          <FilterCheckbox checked={value.status === "all"} label={t("statusAll")} onChange={() => onChange({ ...value, status: "all" })} />
          <FilterCheckbox checked={value.status === "has"} label={t("statusHas")} onChange={() => onChange({ ...value, status: "has" })} />
          <FilterCheckbox checked={value.status === "none"} label={t("statusNone")} onChange={() => onChange({ ...value, status: "none", min: "", max: "" })} />
        </fieldset>

        <fieldset className="mt-3 border-t border-[#E8EDF5] pt-3 dark:border-slate-800">
          <legend className="mb-1 px-2 text-[11px] font-bold uppercase tracking-[0.08em] text-[#64748B] dark:text-slate-400">{t("sortResultsLegend")}</legend>
          <FilterCheckbox checked={value.order === "highest"} label={t("orderHighest")} onChange={() => onChange({ ...value, order: value.order === "highest" ? null : "highest" })} />
          <FilterCheckbox checked={value.order === "lowest"} label={t("orderLowest")} onChange={() => onChange({ ...value, order: value.order === "lowest" ? null : "lowest" })} />
        </fieldset>

        <fieldset className="mt-3 border-t border-[#E8EDF5] pt-3 dark:border-slate-800">
          <legend className="mb-2 px-2 text-[11px] font-bold uppercase tracking-[0.08em] text-[#64748B] dark:text-slate-400">{t("quantityLegend")}</legend>
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="mb-1 block text-[10px] font-semibold text-[#64748B] dark:text-slate-400">{t("from")}</span>
              <input type="number" min="0" inputMode="numeric" value={value.min} onChange={(event) => onChange({ ...value, min: event.target.value })} placeholder="0" disabled={quantityDisabled} className="h-9 w-full rounded-lg border border-[#DCE4F0] bg-white px-3 text-[11px] text-[#263956] outline-none transition focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-[#94A3B8] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:disabled:bg-slate-800" />
            </label>
            <label className="block">
              <span className="mb-1 block text-[10px] font-semibold text-[#64748B] dark:text-slate-400">{t("to")}</span>
              <input type="number" min="0" inputMode="numeric" value={value.max} onChange={(event) => onChange({ ...value, max: event.target.value })} placeholder={t("maxPlaceholder")} disabled={quantityDisabled} className="h-9 w-full rounded-lg border border-[#DCE4F0] bg-white px-3 text-[11px] text-[#263956] outline-none transition focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-[#94A3B8] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:disabled:bg-slate-800" />
            </label>
          </div>
          {invalidRange && <p className="mt-2 text-[10px] font-medium text-red-600 dark:text-red-400">{t("invalidRange")}</p>}
        </fieldset>
      </div>

      <div className="flex shrink-0 items-center justify-between gap-3 border-t border-[#E8EDF5] px-4 py-3.5 dark:border-slate-800">
        <button type="button" onClick={onReset} className="h-9 rounded-lg px-3 text-[11px] font-semibold text-[#64748B] transition hover:bg-[#F1F5FB] dark:hover:bg-slate-800">{t("reset")}</button>
        <button type="button" onClick={onApply} disabled={!canApply} className="h-9 rounded-lg bg-[#2563EB] px-4 text-[11px] font-semibold text-white shadow-sm transition hover:bg-[#1D4ED8] disabled:cursor-not-allowed disabled:opacity-40">{t("apply")}</button>
      </div>
      </div>
    </div>
    , document.body,
  );
}

function ExplorerSkeleton() {
  return (
    <div className="grid animate-pulse gap-3 sm:grid-cols-2 2xl:grid-cols-3">
      {Array.from({ length: 6 }).map((_, index) => (
        <div key={index} className="overflow-hidden rounded-2xl border border-[#E5EBF5] p-3 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-full bg-slate-200 dark:bg-slate-700" />
            <div className="flex-1 space-y-2"><div className="h-3 w-28 rounded bg-slate-200 dark:bg-slate-700" /><div className="h-2.5 w-20 rounded bg-slate-100 dark:bg-slate-800" /></div>
          </div>
          <div className="mt-3 aspect-[1.82/1] rounded-xl bg-slate-100 dark:bg-slate-800" />
          <div className="mt-3 h-3 w-full rounded bg-slate-100 dark:bg-slate-800" />
          <div className="mt-2 h-3 w-3/4 rounded bg-slate-100 dark:bg-slate-800" />
        </div>
      ))}
    </div>
  );
}

function EmptyState({
  error,
  onRetry,
}: {
  error: string | null;
  onRetry: () => void;
}) {
  const t = useTranslations("posts.postExplorer");
  return (
    <div className={`flex min-h-[360px] flex-col items-center justify-center rounded-2xl border border-dashed px-5 text-center ${error ? "border-rose-200 bg-rose-50/50 dark:border-rose-900/70 dark:bg-rose-950/10" : "border-[#DCE4F0] bg-[#FAFCFF] dark:border-slate-700 dark:bg-slate-900/30"}`}>
      <span className={`flex h-12 w-12 items-center justify-center rounded-2xl ${error ? "bg-rose-100 text-rose-600 dark:bg-rose-900/40 dark:text-rose-300" : "bg-white text-[#8290A8] shadow-sm dark:bg-slate-800"}`}>
        {error ? <span className="text-lg font-bold">!</span> : <SearchIcon className="h-6 w-6" />}
      </span>
      <h3 className="mt-3 text-sm font-bold text-[#17243D] dark:text-slate-100">{error ? t("loadErrorTitle") : t("emptyTitle")}</h3>
      <p className="mt-1 max-w-md text-xs leading-5 text-[#71819A] dark:text-slate-400">{error || t("emptyDescription")}</p>
      {error && <button type="button" onClick={onRetry} className="mt-4 rounded-xl bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8]">{t("retry")}</button>}
    </div>
  );
}

function PerformanceChart({ posts, periodLabel }: { posts: AggregatedPost[]; periodLabel: string }) {
  const t = useTranslations("posts.postExplorer");
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const data = useMemo(() => {
    const grouped = new Map<string, number>();
    let hasMetrics = false;

    for (const post of posts) {
      if (!post.createdTime) continue;
      const total = interactionTotal(post);
      if (total === undefined) continue;
      hasMetrics = true;
      const date = new Date(post.createdTime);
      const key = `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
      grouped.set(key, (grouped.get(key) ?? 0) + total);
    }

    const points = Array.from(grouped, ([key, value]) => ({
      key,
      value,
      date: new Date(key.replaceAll("-", "/")),
    }))
      .sort((a, b) => a.date.getTime() - b.date.getTime())
      .slice(-7);
    return { hasMetrics, points };
  }, [posts]);

  const width = 310;
  const height = 135;
  const plotTop = 12;
  const plotBottom = 104;
  const max = Math.max(1, ...data.points.map((point) => point.value));
  const plotted = data.points.map((point, index) => ({
    ...point,
    x: data.points.length === 1 ? width / 2 : 8 + (index * (width - 16)) / (data.points.length - 1),
    y: plotBottom - (point.value / max) * (plotBottom - plotTop),
  }));
  const line = plotted.map((point, index) => `${index === 0 ? "M" : "L"}${point.x},${point.y}`).join(" ");
  const area = plotted.length ? `${line} L${plotted.at(-1)?.x},${plotBottom} L${plotted[0].x},${plotBottom} Z` : "";

  return (
    <section className="rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-[0_5px_20px_rgba(31,64,115,0.045)] dark:border-slate-800 dark:bg-[#111827]">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-[14px] font-bold text-[#17243D] dark:text-slate-100">{t("performanceTitle")}</h2>
        <span className="rounded-lg border border-[#DCE4F0] px-2.5 py-1.5 text-[10px] font-semibold text-[#52627A] dark:border-slate-700 dark:text-slate-300">{periodLabel}</span>
      </div>

      {!data.hasMetrics || data.points.length === 0 ? (
        <div className="flex h-[176px] flex-col items-center justify-center text-center">
          <ReportIcon className="h-7 w-7 text-[#94A3B8]" />
          <p className="mt-2 text-xs font-semibold text-[#52627A] dark:text-slate-300">{t("noEngagementData")}</p>
          <p className="mt-1 text-[10px] text-[#94A3B8]">{t("noChartData")}</p>
        </div>
      ) : (
        <div className="relative mt-3 h-[176px]">
          <svg viewBox={`0 0 ${width} ${height}`} className="h-[145px] w-full overflow-visible" role="img" aria-label={t("chartAriaLabel")}>
            <defs>
              <linearGradient id="post-performance-fill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#60A5FA" stopOpacity="0.35" />
                <stop offset="1" stopColor="#60A5FA" stopOpacity="0.02" />
              </linearGradient>
            </defs>
            {[plotTop, 42, 72, plotBottom].map((y) => <line key={y} x1="0" x2={width} y1={y} y2={y} stroke="currentColor" className="text-slate-100 dark:text-slate-800" strokeDasharray="3 4" />)}
            <path d={area} fill="url(#post-performance-fill)" />
            <path d={line} fill="none" stroke="#2563EB" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="post-chart-line" />
            {plotted.map((point, index) => (
              <g key={point.key} onMouseEnter={() => setHoveredIndex(index)} onMouseLeave={() => setHoveredIndex(null)} className="cursor-default">
                <circle cx={point.x} cy={point.y} r="10" fill="transparent" />
                <circle cx={point.x} cy={point.y} r={hoveredIndex === index ? 4.5 : 3} fill="#2563EB" stroke="white" strokeWidth="2" />
                <text x={point.x} y="126" textAnchor="middle" className="fill-[#8290A8] text-[8px]">{new Intl.DateTimeFormat("vi-VN", { day: "2-digit", month: "2-digit" }).format(point.date)}</text>
              </g>
            ))}
          </svg>
          {hoveredIndex !== null && plotted[hoveredIndex] && (
            <div
              className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 rounded-xl border border-[#DCE4F0] bg-white px-3 py-2 text-[10px] shadow-xl dark:border-slate-700 dark:bg-slate-900"
              style={{ left: `${(plotted[hoveredIndex].x / width) * 100}%` }}
            >
              <p className="text-[#8290A8]">{formatDate(plotted[hoveredIndex].date.toISOString(), false, t)}</p>
              <p className="mt-0.5 font-bold text-[#17243D] dark:text-slate-100">{t("engagementTooltip", { value: formatCompactMetric(plotted[hoveredIndex].value) })}</p>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function TopPosts({ posts, onSelect }: { posts: AggregatedPost[]; onSelect: (post: AggregatedPost) => void }) {
  const t = useTranslations("posts.postExplorer");
  const ranked = useMemo(
    () => posts
      .filter((post) => interactionTotal(post) !== undefined)
      .sort((a, b) => (interactionTotal(b) ?? 0) - (interactionTotal(a) ?? 0))
      .slice(0, 3),
    [posts],
  );

  return (
    <section className="rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-[0_5px_20px_rgba(31,64,115,0.045)] dark:border-slate-800 dark:bg-[#111827]">
      <h2 className="text-[14px] font-bold text-[#17243D] dark:text-slate-100">{t("topPostsTitle")}</h2>
      {ranked.length === 0 ? (
        <div className="flex min-h-32 flex-col items-center justify-center text-center">
          <LikeIcon className="h-6 w-6 text-[#94A3B8]" />
          <p className="mt-2 text-[11px] text-[#8290A8]">{t("noRankingData")}</p>
        </div>
      ) : (
        <ol className="mt-3 divide-y divide-[#EDF1F7] dark:divide-slate-800">
          {ranked.map((post, index) => (
            <li key={post.id}>
              <button type="button" onClick={() => onSelect(post)} className="flex w-full items-center gap-2.5 py-2.5 text-left hover:bg-[#FAFBFE] dark:hover:bg-white/[0.025]">
                <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${index === 0 ? "bg-amber-100 text-amber-700" : "bg-[#EEF3FA] text-[#52627A] dark:bg-slate-800 dark:text-slate-300"}`}>{index + 1}</span>
                <TopPostThumb post={post} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[11px] font-semibold text-[#263956] dark:text-slate-200">{post.message || post.pageName}</span>
                  <span className="mt-0.5 block text-[9px] text-[#8290A8]">{formatDate(post.createdTime, false, t)}</span>
                  <span className="mt-1 block text-[10px] font-semibold text-[#2563EB]">{formatCompactMetric(interactionTotal(post))} {t("engagementSuffix")}</span>
                </span>
              </button>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

type AiSuggestionsState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "done"; suggestions: string[] }
  | { status: "error"; message: string };

/** Posts fed to the AI, same ranking `TopPosts` uses but a wider slice. */
function topPostsForAi(posts: AggregatedPost[]) {
  return posts
    .filter((post) => interactionTotal(post) !== undefined)
    .sort((a, b) => (interactionTotal(b) ?? 0) - (interactionTotal(a) ?? 0))
    .slice(0, 10);
}

function AiContentSuggestions({ posts }: { posts: AggregatedPost[] }) {
  const t = useTranslations("posts.postExplorer");
  const [state, setState] = useState<AiSuggestionsState>({ status: "idle" });
  const candidates = useMemo(() => topPostsForAi(posts), [posts]);

  async function handleGenerate() {
    if (candidates.length === 0) return;
    setState({ status: "loading" });
    try {
      const json = await apiFetch<{ suggestions?: string[] }>("ai/post-suggestions", {
        method: "POST",
        body: JSON.stringify({
          posts: candidates.map((post) => ({
            message: post.message?.slice(0, 500),
            pageName: post.pageName,
            createdTime: post.createdTime,
            reactions: post.metrics.reactions,
            comments: post.metrics.comments,
            shares: post.metrics.shares,
            reach: post.metrics.reach,
          })),
        }),
      });
      setState({ status: "done", suggestions: json?.suggestions ?? [] });
    } catch (error) {
      setState({
        status: "error",
        message: error instanceof ApiError || error instanceof Error ? error.message : t("aiGenerateError"),
      });
    }
  }

  const loading = state.status === "loading";

  return (
    <section className="rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-[0_5px_20px_rgba(31,64,115,0.045)] dark:border-slate-800 dark:bg-[#111827]">
      <div className="flex items-center gap-2">
        <h2 className="text-[14px] font-bold text-[#17243D] dark:text-slate-100">{t("aiSuggestionsTitle")}</h2>
        <span className="inline-flex items-center gap-1 rounded-full bg-violet-100 px-2 py-0.5 text-[9px] font-bold text-violet-600 dark:bg-violet-500/15 dark:text-violet-300"><SparklesIcon className="h-3 w-3" /> AI</span>
      </div>

      {state.status === "done" && state.suggestions.length > 0 ? (
        <ul className="mt-3 space-y-2">
          {state.suggestions.map((suggestion, index) => (
            <li key={index} className="flex gap-2 rounded-xl border border-[#E5EBF5] bg-[#FAFCFF] p-2.5 text-[11px] leading-snug text-[#354B6B] dark:border-slate-700 dark:bg-slate-900/50 dark:text-slate-200">
              <LightbulbIcon className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
              <span>{suggestion}</span>
            </li>
          ))}
        </ul>
      ) : (
        <div className="mt-3 flex items-center gap-3 rounded-xl border border-[#E5EBF5] bg-[#FAFCFF] p-3 dark:border-slate-700 dark:bg-slate-900/50">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-500 dark:bg-amber-500/15"><LightbulbIcon className="h-5.5 w-5.5" /></span>
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold text-[#354B6B] dark:text-slate-200">{t("aiAnalyzeTitle")}</p>
            <p className="mt-1 text-[10px] text-[#8290A8]">
              {state.status === "error"
                ? state.message
                : candidates.length === 0
                  ? t("aiNotEnoughData")
                  : t("aiBasedOnRecent")}
            </p>
          </div>
        </div>
      )}

      <button
        type="button"
        onClick={handleGenerate}
        disabled={loading || candidates.length === 0}
        className="mt-3 inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-xl bg-violet-600 text-[11px] font-semibold text-white transition hover:bg-violet-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-600 disabled:cursor-not-allowed disabled:opacity-60"
      >
        <SparklesIcon className={`h-3.5 w-3.5 ${loading ? "animate-pulse" : ""}`} />
        {loading ? t("aiAnalyzing") : state.status === "done" ? t("aiRegenerate") : t("aiGenerate")}
      </button>
    </section>
  );
}

function PostDetailsPanel({ post, onClose }: { post: AggregatedPost; onClose: () => void }) {
  const t = useTranslations("posts.postExplorer");
  const typeLabels = getTypeLabels(t);
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[80]" role="presentation">
      <button type="button" aria-label={t("closePostDetailAriaLabel")} onClick={onClose} className="absolute inset-0 bg-slate-950/35 backdrop-blur-[2px]" />
      <aside role="dialog" aria-modal="true" aria-labelledby="post-detail-title" className="post-detail-panel absolute inset-y-0 right-0 flex w-full max-w-[480px] flex-col border-l border-[#E2E8F0] bg-white shadow-[-18px_0_55px_rgba(15,23,42,0.18)] dark:border-slate-700 dark:bg-[#111827]">
        <header className="flex h-[66px] shrink-0 items-center justify-between border-b border-[#E8EDF5] px-5 dark:border-slate-800">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#8290A8]">{t("detailLabel")}</p>
            <h2 id="post-detail-title" className="mt-0.5 text-base font-bold text-[#17243D] dark:text-slate-100">{t("detailTitle")}</h2>
          </div>
          <button type="button" onClick={onClose} autoFocus className="flex h-9 w-9 items-center justify-center rounded-xl text-[#64748B] transition hover:bg-[#F1F5FB] dark:hover:bg-slate-800" aria-label={t("close")}><CloseIcon className="h-5 w-5" /></button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">
          <div className="flex items-center gap-3">
            <PostAvatar post={post} large />
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-[#17243D] dark:text-slate-100">{post.pageName}</p>
              <p className="mt-1 text-[11px] text-[#8290A8]">{formatDate(post.createdTime, true, t)}</p>
            </div>
          </div>

          <div className="mt-5"><PostMedia post={post} detail /></div>

          <div className="mt-5">
            <span className={`inline-flex rounded-full px-2.5 py-1 text-[10px] font-semibold ${typeStyles[post.contentType]}`}>{typeLabels[post.contentType]}</span>
            <p className="mt-3 whitespace-pre-wrap text-[13px] leading-6 text-[#354B6B] dark:text-slate-300">{post.message || t("noTextContent")}</p>
          </div>

          <div className="mt-5 rounded-2xl border border-[#E5EBF5] bg-[#FAFCFF] p-4 dark:border-slate-700 dark:bg-slate-900/50">
            <p className="mb-3 text-[11px] font-semibold uppercase tracking-[0.1em] text-[#8290A8]">{t("engagementMetricsLabel")}</p>
            <MetricRow post={post} />
          </div>

          {post.permalinkUrl ? (
            <a href={post.permalinkUrl} target="_blank" rel="noreferrer" className="mt-5 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#2563EB] text-[12px] font-semibold text-white shadow-[0_8px_18px_rgba(37,99,235,0.2)] transition hover:bg-[#1D4ED8]">
              <ExternalLinkIcon className="h-4 w-4" />
              {t("openOriginalPost")}
            </a>
          ) : (
            <p className="mt-5 rounded-xl bg-slate-50 p-3 text-center text-xs text-[#8290A8] dark:bg-slate-900">{t("noOriginalLinkProvided")}</p>
          )}
        </div>
      </aside>
    </div>
  );
}

function pageNumbers(current: number, total: number) {
  if (total <= 6) return Array.from({ length: total }, (_, index) => index + 1);
  const candidates = new Set([1, total, current - 1, current, current + 1]);
  return Array.from(candidates).filter((value) => value >= 1 && value <= total).sort((a, b) => a - b);
}

export function PostExplorer({
  posts,
  loading,
  error,
  query,
  onQueryChange,
  onRetry,
  periodLabel,
  hasMore = false,
  loadingMore = false,
  onLoadMore,
}: {
  posts: AggregatedPost[];
  loading: boolean;
  error: string | null;
  query: string;
  onQueryChange: (value: string) => void;
  onRetry: () => void;
  periodLabel: string;
  /** More posts exist on the backend beyond what's currently loaded. */
  hasMore?: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => void;
}) {
  const t = useTranslations("posts.postExplorer");
  const [activeTab, setActiveTab] = useState<TabValue>("all");
  const [pageId, setPageId] = useUrlFilterState("page", "all", textFilterCodec);
  const [typeFilter, setTypeFilter] = useUrlFilterState<TabValue>("type", "all", POST_TYPE_CODEC);
  const [sort, setSort] = useUrlFilterState<SortValue>("sort", "newest", POST_SORT_CODEC);
  const [interactionFilter, setInteractionFilter] = useUrlFilterState("interaction", EMPTY_INTERACTION_FILTER, POST_INTERACTION_CODEC);
  const [draftInteractionFilter, setDraftInteractionFilter] = useState<InteractionFilter>(EMPTY_INTERACTION_FILTER);
  const [filterPanelOpen, setFilterPanelOpen] = useState(false);
  const [pageNumber, setPageNumber] = useState(1);
  const [selectedPost, setSelectedPost] = useState<AggregatedPost | null>(null);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  const pages = useMemo(() => Array.from(new Map(posts.map((post) => [post.pageId, post.pageName]))).sort((a, b) => a[1].localeCompare(b[1], "vi")), [posts]);
  const counts = useMemo(() => ({
    all: posts.length,
    image: posts.filter((post) => post.contentType === "image").length,
    video: posts.filter((post) => post.contentType === "video").length,
    link: posts.filter((post) => post.contentType === "link").length,
    text: posts.filter((post) => post.contentType === "text").length,
  }), [posts]);

  const filteredPosts = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase("vi");
    const minimum = parseOptionalCount(interactionFilter.min);
    const maximum = parseOptionalCount(interactionFilter.max);
    const effectiveMetric = interactionFilter.metric
      ?? (interactionFilter.status !== "all" ? "total" : null);
    return posts
      .filter((post) => {
        const matchesQuery = !normalizedQuery || post.message?.toLocaleLowerCase("vi").includes(normalizedQuery) || post.pageName.toLocaleLowerCase("vi").includes(normalizedQuery);
        const matchesPage = pageId === "all" || post.pageId === pageId;
        const matchesTab = activeTab === "all" || post.contentType === activeTab;
        const matchesType = typeFilter === "all" || post.contentType === typeFilter;
        const metricValue = effectiveMetric
          ? interactionMetricValue(post, effectiveMetric)
          : undefined;
        const matchesStatus = !effectiveMetric || (
          metricValue !== undefined
          && (interactionFilter.status === "all"
            || (interactionFilter.status === "has" && metricValue > 0)
            || (interactionFilter.status === "none" && metricValue === 0))
        );
        const matchesInteraction = !effectiveMetric || (
          metricValue !== undefined
          && (minimum === undefined || metricValue >= minimum)
          && (maximum === undefined || metricValue <= maximum)
        );
        return Boolean(matchesQuery && matchesPage && matchesTab && matchesType && matchesStatus && matchesInteraction);
      })
      .sort((a, b) => {
        const aTime = a.createdTime ? new Date(a.createdTime).getTime() : 0;
        const bTime = b.createdTime ? new Date(b.createdTime).getTime() : 0;
        if (effectiveMetric && interactionFilter.order) {
          const aMetric = interactionMetricValue(a, effectiveMetric);
          const bMetric = interactionMetricValue(b, effectiveMetric);
          if (aMetric === undefined) return 1;
          if (bMetric === undefined) return -1;
          const metricDifference = interactionFilter.order === "highest"
            ? bMetric - aMetric
            : aMetric - bMetric;
          return metricDifference || (sort === "newest" ? bTime - aTime : aTime - bTime);
        }
        return sort === "newest" ? bTime - aTime : aTime - bTime;
      });
  }, [activeTab, interactionFilter, pageId, posts, query, sort, typeFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredPosts.length / PAGE_SIZE));
  const safePage = Math.min(pageNumber, totalPages);
  const start = (safePage - 1) * PAGE_SIZE;
  const visiblePosts = filteredPosts.slice(start, start + PAGE_SIZE);
  const hasInteractionFilter = Boolean(interactionFilter.metric || interactionFilter.status !== "all");
  const hasFilters = Boolean(query || pageId !== "all" || typeFilter !== "all" || activeTab !== "all" || sort !== "newest" || hasInteractionFilter);

  const update = (callback: () => void) => {
    callback();
    setPageNumber(1);
    setOpenMenuId(null);
  };
  const resetFilters = () => update(() => {
    onQueryChange("");
    setPageId("all");
    setTypeFilter("all");
    setActiveTab("all");
    setSort("newest");
    setInteractionFilter(EMPTY_INTERACTION_FILTER);
    setDraftInteractionFilter(EMPTY_INTERACTION_FILTER);
    setFilterPanelOpen(false);
  });

  const applyInteractionFilter = () => update(() => {
    setInteractionFilter(draftInteractionFilter);
    setFilterPanelOpen(false);
  });

  const resetInteractionFilter = () => {
    setDraftInteractionFilter(EMPTY_INTERACTION_FILTER);
    setInteractionFilter(EMPTY_INTERACTION_FILTER);
    setPageNumber(1);
  };

  const tabs: { value: TabValue; label: string; icon?: React.ReactNode }[] = [
    { value: "all", label: t("tabAll") },
    { value: "image", label: t("typeImage"), icon: <ImageIcon className="h-3.5 w-3.5" /> },
    { value: "video", label: t("typeVideo"), icon: <VideoIcon className="h-3.5 w-3.5" /> },
    { value: "link", label: t("typeLink"), icon: <LinkIcon className="h-3.5 w-3.5" /> },
    { value: "text", label: t("typeText"), icon: <DocumentIcon className="h-3.5 w-3.5" /> },
  ];

  return (
    <>
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] items-start gap-4 xl:grid-cols-[minmax(0,1fr)_320px] 2xl:grid-cols-[minmax(0,1fr)_348px]">
        <section className="min-w-0 overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-[0_6px_24px_rgba(31,64,115,0.055)] dark:border-slate-800 dark:bg-[#111827]" aria-labelledby="post-explorer-title">
          <h2 id="post-explorer-title" className="sr-only">{t("listTitle")}</h2>
          <div className="border-b border-[#E8EDF5] px-3 pt-3 dark:border-slate-800 sm:px-4">
            <div className="flex gap-1 overflow-x-auto rounded-xl bg-[#F4F7FC] p-1 dark:bg-slate-900">
              {tabs.map((tab) => (
                <button
                  key={tab.value}
                  type="button"
                  onClick={() => update(() => setActiveTab(tab.value))}
                  className={`relative inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg px-3 text-[11px] font-semibold transition-all duration-200 ${activeTab === tab.value ? "bg-white text-[#2563EB] shadow-sm dark:bg-slate-800 dark:text-blue-300" : "text-[#64748B] hover:text-[#17243D] dark:text-slate-400 dark:hover:text-slate-200"}`}
                >
                  {tab.icon}{tab.label} <span className="text-[10px] opacity-70">({counts[tab.value]})</span>
                  {activeTab === tab.value && <span className="absolute inset-x-2 -bottom-1 h-0.5 rounded-full bg-[#2563EB]" />}
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-2.5 border-b border-[#EDF1F7] p-3 dark:border-slate-800 sm:grid-cols-2 sm:p-4 lg:grid-cols-3 xl:grid-cols-2 2xl:grid-cols-[minmax(170px,1fr)_170px_190px_125px_140px_auto]">
            <label className="relative block sm:col-span-2 lg:col-span-1 xl:col-span-2 2xl:col-span-1">
              <span className="sr-only">{t("searchContentAriaLabel")}</span>
              <SearchIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8190A8]" />
              <input type="search" value={query} onChange={(event) => update(() => onQueryChange(event.target.value))} placeholder={t("searchPlaceholder")} className="h-10 w-full rounded-xl border border-transparent bg-[#F5F7FB] pl-10 pr-3 text-[11px] text-[#263956] outline-none transition focus:border-[#B9D2FF] focus:bg-white focus:ring-4 focus:ring-blue-500/10 dark:bg-slate-900 dark:text-slate-100 dark:focus:border-blue-500" />
            </label>
            <SelectField value={pageId} onChange={(value) => update(() => setPageId(value))} label={t("filterByPageLabel")}>
              <option value="all">{t("allPages")}</option>
              {pages.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </SelectField>
            <SelectField value={typeFilter} onChange={(value) => update(() => setTypeFilter(value as TabValue))} label={t("filterByTypeLabel")}>
              <option value="all">{t("allTypes")}</option>
              <option value="image">{t("typeImage")}</option><option value="video">{t("typeVideo")}</option><option value="link">{t("typeLink")}</option><option value="text">{t("typeText")}</option>
            </SelectField>
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setDraftInteractionFilter(interactionFilter);
                  setFilterPanelOpen((open) => !open);
                }}
                aria-expanded={filterPanelOpen}
                className={`inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl border px-3 text-[11px] font-semibold transition ${hasInteractionFilter ? "border-blue-300 bg-blue-50 text-[#2563EB] dark:border-blue-500/50 dark:bg-blue-500/10 dark:text-blue-300" : "border-[#DCE4F0] bg-white text-[#354B6B] hover:border-[#B9C8DC] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"}`}
              >
                <FilterIcon className="h-4 w-4" />
                {t("filterButton")}
                {hasInteractionFilter && <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-[#2563EB] px-1 text-[9px] font-bold text-white">1</span>}
              </button>
              {filterPanelOpen && (
                <InteractionFilterPanel
                  value={draftInteractionFilter}
                  onChange={setDraftInteractionFilter}
                  onApply={applyInteractionFilter}
                  onReset={resetInteractionFilter}
                  onClose={() => setFilterPanelOpen(false)}
                />
              )}
            </div>
            <SelectField value={sort} onChange={(value) => update(() => setSort(value as SortValue))} label={t("sortLabel")} icon={<SortIcon className="h-4 w-4" />}>
              <option value="newest">{t("sortNewest")}</option><option value="oldest">{t("sortOldest")}</option>
            </SelectField>
            <button type="button" onClick={resetFilters} disabled={!hasFilters} className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-[#DCE4F0] px-3 text-[11px] font-semibold text-[#64748B] transition hover:border-[#B9C8DC] hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:hover:bg-slate-800" title={t("clearFiltersTitle")}><ResetIcon className="h-4 w-4" /><span className="lg:hidden 2xl:inline">{t("clearFiltersText")}</span></button>
          </div>

          <div className="p-3 sm:p-4">
            {loading ? <ExplorerSkeleton /> : error ? <EmptyState error={error} onRetry={onRetry} /> : filteredPosts.length === 0 ? <EmptyState error={null} onRetry={onRetry} /> : (
              <div key={`${safePage}-${activeTab}-${pageId}-${typeFilter}-${sort}-${interactionFilter.metric}-${interactionFilter.status}-${interactionFilter.order}-${interactionFilter.min}-${interactionFilter.max}`} className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
                {visiblePosts.map((post) => <PostCard key={post.id} post={post} selected={selectedPost?.id === post.id} menuOpen={openMenuId === post.id} onSelect={() => { setSelectedPost(post); setOpenMenuId(null); }} onToggleMenu={() => setOpenMenuId((value) => value === post.id ? null : post.id)} />)}
              </div>
            )}
          </div>

          {!loading && !error && filteredPosts.length > 0 && (
            <footer className="flex flex-col gap-3 border-t border-[#EDF1F7] px-4 py-3.5 text-[11px] text-[#64748B] dark:border-slate-800 dark:text-slate-400 sm:flex-row sm:items-center sm:justify-between">
              <p>
                {t("resultsSummary", {
                  start: start + 1,
                  end: Math.min(start + PAGE_SIZE, filteredPosts.length),
                  total: filteredPosts.length,
                })}
                {loadingMore && <span className="ml-2 text-[#2563EB]">{t("loadingMore")}</span>}
              </p>
              <div className="flex items-center gap-1.5">
                <button type="button" disabled={safePage <= 1} onClick={() => setPageNumber((value) => Math.max(1, value - 1))} className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#DCE4F0] disabled:opacity-35 dark:border-slate-700" aria-label={t("previousPage")}><ChevronLeftIcon className="h-4 w-4" /></button>
                {pageNumbers(safePage, totalPages).map((item, index, items) => (
                  <span key={item} className="contents">
                    {index > 0 && item - items[index - 1] > 1 && <span className="px-1 text-[#94A3B8]">…</span>}
                    <button type="button" onClick={() => setPageNumber(item)} aria-current={item === safePage ? "page" : undefined} className={`h-9 min-w-9 rounded-lg border px-2.5 font-semibold transition ${item === safePage ? "border-[#2563EB] bg-[#2563EB] text-white shadow-sm" : "border-[#DCE4F0] text-[#52627A] hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"}`}>{item}</button>
                  </span>
                ))}
                <button
                  type="button"
                  disabled={(safePage >= totalPages && !hasMore) || loadingMore}
                  onClick={() => {
                    // Reaching the last page of what's loaded doesn't mean
                    // there's nothing left — only that the next 500-post
                    // batch hasn't been fetched yet.
                    if (safePage >= totalPages && hasMore) onLoadMore?.();
                    setPageNumber((value) => value + 1);
                  }}
                  className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#DCE4F0] disabled:opacity-35 dark:border-slate-700"
                  aria-label={t("nextPage")}
                >
                  <ChevronRightIcon className="h-4 w-4" />
                </button>
              </div>
            </footer>
          )}
        </section>

        <aside className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-2 xl:sticky xl:top-[78px] xl:grid-cols-1">
          <PerformanceChart posts={posts} periodLabel={periodLabel} />
          <TopPosts posts={posts} onSelect={setSelectedPost} />
          <AiContentSuggestions posts={posts} />
        </aside>
      </div>

      {selectedPost && <PostDetailsPanel post={selectedPost} onClose={() => setSelectedPost(null)} />}
    </>
  );
}
