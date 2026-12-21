"use client";

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { motion, useReducedMotion } from "framer-motion";
import {
  LuArrowRight,
  LuChevronRight,
  LuLink2,
  LuSearch,
} from "react-icons/lu";
import { LogoMark } from "@/app/workspace/components/icons";
import { NotificationBell } from "@/app/workspace/components/notification-bell";
import { workspaceNav, type WorkspacePlatform } from "@/app/workspace/workspace-nav";
import { buttonClass } from "@/app/components/ui-primitives";
import { useTheme } from "@/app/theme";
import "./aurora-light.css";
import { PlatformCard } from "./platform-card";
import { PlatformHubSidebar } from "./platform-hub-sidebar";
import { PlatformIcon } from "./platform-icon";
import { PlatformTransition, type HubDestination } from "./platform-transition";
import type { OrbitDomState } from "./platform-orbit";
import { RecentActivity } from "./recent-activity";
import { SceneErrorBoundary } from "./scene-error-boundary";
import { SystemOverview } from "./system-overview";
import { useMediaQuery } from "../hooks/use-media-query";
import { useWebglSupport } from "../hooks/use-webgl-support";
import {
  allChannels,
  type PlatformConfig,
  type RecentActivityItem,
  type SystemOverviewItem,
} from "../platforms.config";

const LazyPlatformScene = dynamic(
  () => import("./platform-scene").then((module) => module.PlatformScene),
  {
    ssr: false,
    loading: () => <SceneLoading />,
  },
);

function SceneLoading() {
  const t = useTranslations("platforms.hub");
  return (
    <div className="flex h-full items-center justify-center text-xs text-app-ink-muted">
      <span className="mr-2 h-4 w-4 animate-spin rounded-full border-2 border-app-primary border-r-transparent" />
      {t("sceneLoading")}
    </div>
  );
}

function AllChannelsCard({ onActivate, light }: { onActivate: () => void; light: boolean }) {
  const t = useTranslations("platforms.allChannels");
  return (
    <button
      type="button"
      onClick={onActivate}
      className={`hub-all-channels group relative block cursor-pointer w-[min(394px,calc(100vw-2rem))] rounded-[24px] border p-[7px] text-left text-white transition duration-300 hover:-translate-y-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-300 ${light ? "border-[#AEC5DF] bg-gradient-to-br from-white/95 via-[#CBDCEF]/75 to-white/90 backdrop-blur-lg shadow-[0_14px_28px_rgba(29,58,91,.18),inset_0_2px_1px_rgba(255,255,255,.95)] hover:shadow-[0_20px_34px_rgba(29,58,91,.25)]" : "border-cyan-300/30 bg-gradient-to-r from-blue-500/20 via-sky-400/10 to-blue-500/20 backdrop-blur-md shadow-[0_0_44px_rgba(34,154,255,.28)] hover:shadow-[0_0_60px_rgba(34,174,255,.45)]"}`}
    >
      <span className={`hub-all-inner relative flex items-center gap-4 overflow-hidden rounded-[18px] border px-4 py-[14px] ${light ? "border-[#668DBB] bg-gradient-to-br from-[#3E79B8] via-[#2E66A8] to-[#234978] shadow-[inset_0_2px_1px_rgba(255,255,255,.45),inset_0_-2px_4px_rgba(15,42,80,.24)]" : "border-cyan-300/60 bg-gradient-to-r from-[#1D4ED8]/70 via-[#0E6FD8]/55 to-[#1E40AF]/70 shadow-[inset_0_1px_0_rgba(255,255,255,.22),inset_0_0_28px_rgba(56,189,248,.25)]"}`}>
        <span aria-hidden="true" className={`hub-all-sheen pointer-events-none absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b to-transparent ${light ? "from-white/20" : "from-white/[0.1]"}`} />
        <span aria-hidden="true" className="pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-cyan-200/90 to-transparent" />
        <span className={`hub-all-icon relative flex h-[58px] w-[58px] shrink-0 items-center justify-center rounded-[15px] border text-cyan-50 ${light ? "border-[#84A2C7] bg-[#497BAD] shadow-[inset_0_1px_0_rgba(255,255,255,.2)]" : "border-cyan-200/50 bg-gradient-to-br from-sky-400/35 to-blue-700/40 shadow-[0_0_22px_rgba(56,189,248,.45),inset_0_1px_0_rgba(255,255,255,.25)]"}`}>
          <PlatformIcon icon="channels" className="h-8 w-8" />
        </span>
        <span className="relative min-w-0 flex-1">
          <strong className="block text-[18px] font-bold leading-6 tracking-[-0.02em]">{allChannels.name}</strong>
          <span className="mt-0.5 block text-[13px] text-cyan-50/90">{t("description")}</span>
          <span className="hub-all-detail mt-0.5 block truncate text-[12.5px] text-slate-200/85">{t("detail")}</span>
        </span>
        <span className={`hub-all-arrow relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white transition group-hover:translate-x-0.5 ${light ? "bg-[#5085C2] shadow-[0_4px_10px_rgba(15,40,80,.22),inset_0_1px_0_rgba(255,255,255,.2)]" : "bg-gradient-to-br from-blue-500 to-blue-700 shadow-[0_0_20px_rgba(59,130,246,.65),inset_0_1px_0_rgba(255,255,255,.3)]"}`}>
          <LuChevronRight className="h-5 w-5" strokeWidth={2.6} aria-hidden="true" />
        </span>
      </span>
    </button>
  );
}

const workspacePlatformNames: Record<WorkspacePlatform, string> = {
  omnichannel: "All Channels",
  facebook: "Facebook",
  tiktok: "TikTok",
  youtube: "YouTube",
  zalo: "Zalo",
};

const hubSearchItems = (() => {
  const seen = new Set<string>();
  const items: Array<{ href: string; title: string; keywords: string }> = [];
  const push = (entry: { href: string; title: string; keywords: string }) => {
    if (seen.has(entry.href)) return;
    seen.add(entry.href);
    items.push(entry);
  };
  for (const [platform, navItems] of Object.entries(workspaceNav)) {
    const platformName = workspacePlatformNames[platform as WorkspacePlatform];
    for (const item of navItems) {
      if (item.href) {
        push({
          href: item.href,
          title: `${item.label} · ${platformName}`,
          keywords: `${item.label} ${platformName} ${item.id} ${item.href} workspace ${item.id.includes("inbox") ? "inbox tin nhắn" : ""}`.toLocaleLowerCase("vi"),
        });
      }
      if ("children" in item && item.children) {
        for (const child of item.children) {
          push({
            href: child.href,
            title: `${child.label} · ${platformName}`,
            keywords: `${child.label} ${item.label} ${platformName} ${child.id} ${child.href} workspace`.toLocaleLowerCase("vi"),
          });
        }
      }
    }
  }
  const extra = [
    { href: "/platforms/connections?platform=all", title: "Kết nối nền tảng", keywords: "kết nối tài khoản oauth token facebook zalo tiktok youtube connections" },
    { href: "/notifications", title: "Thông báo", keywords: "thông báo notifications" },
    { href: "/settings", title: "Cài đặt hệ thống", keywords: "cài đặt settings tổ chức giao diện ngôn ngữ" },
    { href: "/account", title: "Tài khoản cá nhân", keywords: "tài khoản account hồ sơ" },
    { href: "/app", title: "Ứng dụng & Webhook", keywords: "app webhook api" },
    { href: "/admin/users", title: "Quản lý người dùng (Admin)", keywords: "admin người dùng users" },
  ];
  for (const entry of extra) push(entry);
  return items;
})();

function HubTopBar() {
  const t = useTranslations("platforms.hub");
  const router = useRouter();
  const resultsId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const [focused, setFocused] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const normalizedQuery = query.trim().toLocaleLowerCase("vi");
  const results = useMemo(() => {
    if (!normalizedQuery) return hubSearchItems.slice(0, 6);
    const terms = normalizedQuery.split(/\s+/).filter(Boolean);
    return hubSearchItems.filter((item) => terms.every((term) => item.keywords.includes(term))).slice(0, 6);
  }, [normalizedQuery]);
  const open = focused;
  const navigate = (href: string) => {
    setFocused(false);
    router.push(href);
  };

  return (
    <div className="relative z-30 flex flex-wrap items-center justify-between gap-2.5 border-b border-[#D9DCE1]/80 bg-white/75 px-4 py-2.5 backdrop-blur-xl dark:border-sky-300/10 dark:bg-[#07101E]/60 sm:px-6">
      <div ref={containerRef} className="relative min-w-0 flex-1 max-w-[440px]">
        <label className="relative block">
          <span className="sr-only">{t("searchAriaLabel")}</span>
          <LuSearch className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-app-ink-muted" aria-hidden="true" />
          <input
            type="search"
            value={query}
            onFocus={() => setFocused(true)}
            onBlur={(event) => {
              if (!containerRef.current?.contains(event.relatedTarget as Node)) setFocused(false);
            }}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={(event) => {
              if (!open) return;
              if (event.key === "ArrowDown" && results.length) {
                event.preventDefault();
                setActiveIndex((index) => (index + 1) % results.length);
              } else if (event.key === "ArrowUp" && results.length) {
                event.preventDefault();
                setActiveIndex((index) => (index - 1 + results.length) % results.length);
              } else if (event.key === "Enter" && results[activeIndex]) {
                event.preventDefault();
                navigate(results[activeIndex].href);
              } else if (event.key === "Escape") {
                setFocused(false);
                event.currentTarget.blur();
              }
            }}
            role="combobox"
            aria-label={t("searchAriaLabel")}
            aria-expanded={open}
            aria-autocomplete="list"
            aria-controls={resultsId}
            placeholder={t("searchPlaceholder")}
            className="h-9 w-full rounded-xl border border-app-border bg-app-canvas/80 pl-10 pr-3 text-[13.5px] text-app-ink outline-none transition placeholder:text-app-ink-muted/75 focus:border-app-primary focus:bg-app-surface focus:ring-2 focus:ring-app-primary/15 dark:bg-app-field"
          />
        </label>
        {open && (
          <div
            id={resultsId}
            role="listbox"
            className="absolute left-0 right-0 top-[calc(100%+8px)] z-50 overflow-hidden rounded-xl border border-app-border bg-app-surface p-1.5 shadow-[0_18px_40px_rgba(15,23,42,0.18)]"
          >
            <p className="px-3 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-app-ink-muted">
              {normalizedQuery ? "Kết quả" : "Đi nhanh tới"}
            </p>
            {results.length ? results.map((result, index) => (
              <button
                key={result.href}
                type="button"
                role="option"
                aria-selected={index === activeIndex}
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => navigate(result.href)}
                className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left transition ${
                  index === activeIndex ? "bg-app-primary-soft text-app-primary-ink" : "hover:bg-app-muted"
                }`}
              >
                <LuSearch className="h-4 w-4 shrink-0 text-app-ink-muted" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <strong className="block truncate text-[13.5px] text-app-ink">{result.title}</strong>
                  <span className="block truncate text-[11.5px] text-app-ink-muted">{result.href}</span>
                </span>
                <LuArrowRight className="h-4 w-4 shrink-0 text-app-ink-muted" aria-hidden="true" />
              </button>
            )) : <p className="px-3 py-3 text-sm text-app-ink-muted">Không tìm thấy trang phù hợp.</p>}
          </div>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <Link href="/platforms/connections?platform=all" className={buttonClass("primary", "sm")}>
          <LuLink2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">Kết nối kênh</span>
          <span className="sm:hidden">Kết nối</span>
        </Link>
        <NotificationBell buttonClassName="relative flex h-9 w-9 items-center justify-center rounded-xl border border-app-border bg-app-surface text-app-ink-muted transition hover:border-blue-300 hover:text-app-ink" />
      </div>
    </div>
  );
}

export function PlatformHub({
  platforms,
  systemOverview,
  recentActivity,
  loadingPlatforms = {},
}: {
  platforms: PlatformConfig[];
  systemOverview: SystemOverviewItem[];
  recentActivity: RecentActivityItem[];
  loadingPlatforms?: Partial<Record<PlatformConfig["id"], boolean>>;
}) {
  const t = useTranslations("platforms.hub");
  const { theme } = useTheme();
  const light = theme === "light";
  const router = useRouter();
  const prefersReducedMotion = Boolean(useReducedMotion());
  const wideEnoughForHub = useMediaQuery("(min-width: 768px)");
  const webglSupported = useWebglSupport();
  const [sceneCrashed, setSceneCrashed] = useState(false);
  const useThreeDimensionalHub = wideEnoughForHub && webglSupported && !sceneCrashed;

  const [destination, setDestination] = useState<HubDestination | null>(null);
  const [hoveredPlatformId, setHoveredPlatformId] = useState<string | null>(null);
  const orbitDomState = useRef<OrbitDomState>({
    cards: [],
    hoveredId: null,
    drag: null,
  });
  const dragGestureRef = useRef<{
    platformId: string;
    pointerId: number;
    startX: number;
    startY: number;
    moved: boolean;
  } | null>(null);
  const suppressNextActivationRef = useRef(false);

  useEffect(() => {
    if (!destination) return;
    const delay = prefersReducedMotion ? 160 : 520;
    const timeout = window.setTimeout(() => {
      router.push(destination.route);
    }, delay);
    return () => window.clearTimeout(timeout);
  }, [destination, prefersReducedMotion, router]);

  const selectPlatform = (platform: PlatformConfig) => {
    if (suppressNextActivationRef.current) {
      suppressNextActivationRef.current = false;
      return;
    }
    if (destination) return;
    setDestination({
      id: platform.id,
      name: platform.name,
      color: platform.color,
      icon: platform.icon,
      enabled: platform.enabled,
      route: platform.route,
    });
  };

  const updateHoveredPlatform = (id: string, hovered: boolean) => {
    const nextId = hovered
      ? id
      : orbitDomState.current.hoveredId === id
        ? null
        : orbitDomState.current.hoveredId;
    orbitDomState.current.hoveredId = nextId;
    setHoveredPlatformId(nextId);
  };

  const beginPlatformDrag = (
    platformId: string,
    event: ReactPointerEvent<HTMLButtonElement>,
  ) => {
    if (destination) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragGestureRef.current = {
      platformId,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      moved: false,
    };
    orbitDomState.current.drag = {
      platformId,
      pointerId: event.pointerId,
      clientX: event.clientX,
      clientY: event.clientY,
    };
  };

  const movePlatformDrag = (
    platformId: string,
    event: ReactPointerEvent<HTMLButtonElement>,
  ) => {
    const gesture = dragGestureRef.current;
    if (!gesture || gesture.platformId !== platformId || gesture.pointerId !== event.pointerId) {
      return;
    }
    if (Math.hypot(event.clientX - gesture.startX, event.clientY - gesture.startY) > 5) {
      gesture.moved = true;
    }
    orbitDomState.current.drag = {
      platformId,
      pointerId: event.pointerId,
      clientX: event.clientX,
      clientY: event.clientY,
    };
  };

  const endPlatformDrag = (
    platformId: string,
    event: ReactPointerEvent<HTMLButtonElement>,
    cancelled = false,
  ) => {
    const gesture = dragGestureRef.current;
    if (!gesture || gesture.platformId !== platformId || gesture.pointerId !== event.pointerId) {
      return;
    }
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    suppressNextActivationRef.current = !cancelled && gesture.moved;
    orbitDomState.current.drag = null;
    orbitDomState.current.hoveredId = null;
    dragGestureRef.current = null;
    setHoveredPlatformId(null);

    if (suppressNextActivationRef.current) {
      window.setTimeout(() => {
        suppressNextActivationRef.current = false;
      }, 0);
    }
  };

  const selectAllChannels = () => {
    if (destination) return;
    setDestination({
      id: allChannels.id,
      name: allChannels.name,
      color: allChannels.color,
      icon: "channels",
      enabled: true,
      route: allChannels.route,
    });
  };

  return (
    <div className="platform-hub relative min-h-screen overflow-hidden bg-[#F5F4F1] text-[#142641] transition-colors dark:bg-[#020714] dark:text-slate-100">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-cover bg-bottom bg-no-repeat opacity-0 dark:opacity-90"
        style={{ backgroundImage: "url('/platforms/space-horizon.png')" }}
      />
      <div className="hub-aurora pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_53%_48%,rgba(188,199,211,.27),transparent_39%),radial-gradient(ellipse_at_74%_78%,rgba(199,207,215,.15),transparent_38%),radial-gradient(ellipse_at_25%_15%,rgba(213,207,217,.16),transparent_34%),linear-gradient(155deg,#f8f6f2_0%,#f3f3f1_52%,#e9edf1_100%)] dark:bg-[radial-gradient(circle_at_52%_43%,rgba(25,108,255,.16),transparent_31%),linear-gradient(180deg,rgba(2,7,20,.04)_0%,rgba(2,7,20,.02)_52%,rgba(2,7,20,.38)_100%)]" />
      <div className="pointer-events-none absolute inset-y-0 left-0 w-[18%] bg-gradient-to-r from-[#F5F4F1]/35 to-transparent dark:from-[#020714]/65" />
      <div className="pointer-events-none absolute inset-y-0 right-0 w-[18%] bg-gradient-to-l from-[#ECEDEB]/35 to-transparent dark:from-[#020714]/65" />
      <div className="relative grid min-h-screen lg:grid-cols-[232px_minmax(0,1fr)_288px]">
        <PlatformHubSidebar activeItem="platforms" />

        <main className="relative flex min-w-0 flex-col overflow-hidden border-[#D9DCE1] dark:border-sky-300/10 lg:border-r">
          <HubTopBar />
          <header className="relative z-10 px-4 pb-0 pt-3.5 text-center sm:pt-4 lg:pt-4">
            <motion.h1
              initial={prefersReducedMotion ? false : { opacity: 0, y: -12 }}
              animate={{ opacity: 1, y: 0 }}
              className="hub-title text-2xl font-extrabold tracking-[-0.035em] text-[#10233F] [text-shadow:0_1px_0_rgba(255,255,255,.35)] dark:text-white dark:drop-shadow-[0_0_24px_rgba(78,152,255,.32)] sm:text-[30px] sm:leading-tight"
            >
              {t("title")}
            </motion.h1>
            <p className="hub-subtitle mt-1 text-xs text-slate-600 dark:text-slate-300/80 sm:text-[14px]">
              {t("subtitle")}
            </p>
          </header>

          {useThreeDimensionalHub ? (
            <section className="relative mx-auto h-[min(740px,calc(100vh-132px))] min-h-[560px] w-full max-w-[1280px]" aria-label={t("sceneAriaLabel")}>
              <div aria-hidden="true" className="hub-scene-shadow pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_75%,rgba(82,85,91,.15),transparent_30%)] dark:hidden" />
              <div className="absolute inset-0">
                <SceneErrorBoundary fallback={null} onError={() => setSceneCrashed(true)}>
                  <LazyPlatformScene
                    key={light ? "platform-scene-day" : "platform-scene-night"}
                    light={light}
                    reducedMotion={prefersReducedMotion}
                    selectedId={destination?.id ?? null}
                    hoveredId={hoveredPlatformId}
                    orbitDomState={orbitDomState}
                  />
                </SceneErrorBoundary>
              </div>
              <div className="pointer-events-none absolute inset-0 z-20 overflow-visible [perspective:1200px]">
                {platforms.map((platform, index) => (
                  <div
                    key={platform.id}
                    ref={(node) => {
                      orbitDomState.current.cards[index] = node;
                    }}
                    className="pointer-events-auto absolute left-0 top-0 origin-center will-change-transform transition-opacity duration-300"
                  >
                    <PlatformCard
                      platform={platform}
                      loading={loadingPlatforms[platform.id]}
                      hovered={hoveredPlatformId === platform.id || destination?.id === platform.id}
                      onHoverChange={(hovered) => updateHoveredPlatform(platform.id, hovered)}
                      onPointerDown={(event) => beginPlatformDrag(platform.id, event)}
                      onPointerMove={(event) => movePlatformDrag(platform.id, event)}
                      onPointerUp={(event) => endPlatformDrag(platform.id, event)}
                      onPointerCancel={(event) => endPlatformDrag(platform.id, event, true)}
                      onActivate={selectPlatform}
                    />
                  </div>
                ))}
              </div>
              <div
                className={`pointer-events-none absolute left-1/2 top-1/2 z-20 -translate-x-1/2 -translate-y-1/2 text-center transition duration-300 ${destination ? "scale-90 opacity-0" : "opacity-100"}`}
                style={{ top: "calc(50% - 46px)" }}
                aria-hidden="true"
              >
                <LogoMark className={`mx-auto h-[62px] w-[86px] ${light ? "[filter:drop-shadow(0_1px_1px_rgba(236,246,255,.55))]" : "[filter:drop-shadow(0_0_16px_rgba(56,189,248,.85))_drop-shadow(0_2px_0_rgba(8,22,60,.55))]"}`} />
                <span className={`hub-core-wordmark mt-1 block text-[23px] font-extrabold leading-[1.02] tracking-[-0.03em] ${light ? "text-[#173858] [text-shadow:0_1px_0_rgba(218,235,250,.65)]" : "text-white [text-shadow:0_0_16px_rgba(56,189,248,.88),0_2px_4px_rgba(3,12,35,.9)]"}`}>
                  Martech<br />100
                </span>
              </div>
              <div className="absolute inset-x-0 bottom-4 z-30 flex justify-center">
                <AllChannelsCard light={light} onActivate={selectAllChannels} />
              </div>
            </section>
          ) : (
            <section className="px-4 pb-7 pt-5 sm:px-6" aria-label={t("listAriaLabel")}>
              <div className="grid grid-cols-1 gap-3 min-[460px]:grid-cols-2">
                {platforms.map((platform) => (
                  <div key={platform.id}>
                    <PlatformCard compact platform={platform} loading={loadingPlatforms[platform.id]} onActivate={selectPlatform} />
                  </div>
                ))}
              </div>
              <div className="mt-4 flex justify-center">
                <AllChannelsCard light={light} onActivate={selectAllChannels} />
              </div>
            </section>
          )}
        </main>

        <aside className="hub-right-rail relative z-10 grid content-start gap-3 border-t border-[#D9DCE1] bg-gradient-to-b from-[#FAF9F6]/94 to-[#EEF2F6]/90 p-3 dark:border-sky-300/10 dark:bg-[#07101E]/55 dark:bg-none sm:grid-cols-2 lg:min-h-screen lg:grid-cols-1 lg:border-t-0">
          <SystemOverview items={systemOverview} />
          <RecentActivity light={light} items={recentActivity} />
        </aside>
      </div>

      <PlatformTransition destination={destination} />
    </div>
  );
}
