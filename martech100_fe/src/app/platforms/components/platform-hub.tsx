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
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { motion, useReducedMotion } from "framer-motion";
import { LuArrowRight, LuChevronRight, LuSearch } from "react-icons/lu";
import { LogoMark } from "@/app/workspace/components/icons";
import { NotificationBell } from "@/app/workspace/components/notification-bell";
import { workspaceNav, type WorkspacePlatform } from "@/app/workspace/workspace-nav";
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
    <div className="flex h-full items-center justify-center text-xs text-cyan-200/70">
      <span className="mr-2 h-4 w-4 animate-spin rounded-full border-2 border-cyan-300 border-r-transparent" />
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

const hubSearchItems = Object.entries(workspaceNav).flatMap(([platform, items]) =>
  items.flatMap((item) => {
    if (!item.href) return [];
    const platformName = workspacePlatformNames[platform as WorkspacePlatform];
    return [{
      href: item.href,
      title: `${item.label} ${platformName}`,
      keywords: `${item.label} ${platformName} ${item.id} ${item.href} workspace ${item.id.includes("inbox") ? "inbox tin nhắn" : ""}`.toLocaleLowerCase("vi"),
    }];
  }),
);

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
    if (!normalizedQuery) return [];
    const terms = normalizedQuery.split(/\s+/).filter(Boolean);
    return hubSearchItems.filter((item) => terms.every((term) => item.keywords.includes(term))).slice(0, 6);
  }, [normalizedQuery]);
  const open = focused && normalizedQuery.length > 0;
  const navigate = (href: string) => {
    setFocused(false);
    router.push(href);
  };

  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 z-50 flex items-center justify-end gap-2.5 px-4 py-4 sm:px-6">
      <div ref={containerRef} className="pointer-events-auto relative hidden sm:block">
        <label className="relative block">
          <span className="sr-only">{t("searchAriaLabel")}</span>
          <LuSearch className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
          <input type="search" value={query} onFocus={() => setFocused(true)}
            onBlur={(event) => { if (!containerRef.current?.contains(event.relatedTarget as Node)) setFocused(false); }}
            onChange={(event) => { setQuery(event.target.value); setActiveIndex(0); }}
            onKeyDown={(event) => {
              if (!open) return;
              if (event.key === "ArrowDown" && results.length) { event.preventDefault(); setActiveIndex((index) => (index + 1) % results.length); }
              else if (event.key === "ArrowUp" && results.length) { event.preventDefault(); setActiveIndex((index) => (index - 1 + results.length) % results.length); }
              else if (event.key === "Enter" && results[activeIndex]) { event.preventDefault(); navigate(results[activeIndex].href); }
              else if (event.key === "Escape") { setFocused(false); event.currentTarget.blur(); }
            }}
            role="combobox" aria-expanded={open} aria-autocomplete="list" aria-controls={resultsId}
            placeholder={t("searchPlaceholder")}
            className="hub-field h-10 w-[220px] rounded-xl border border-[#D9DCE1] bg-[#FAF9F6] pl-10 pr-3 text-[13px] text-[#14284C] shadow-[0_5px_16px_rgba(42,72,108,.08)] outline-none transition placeholder:text-[#536A85] focus:border-blue-500/60 focus:ring-2 focus:ring-blue-500/10 dark:border-sky-300/15 dark:bg-[#0A1528]/75 dark:text-slate-200 dark:shadow-none dark:placeholder:text-slate-500" />
        </label>
        {open && <div id={resultsId} role="listbox" className="absolute right-0 top-[calc(100%+8px)] z-50 w-[340px] overflow-hidden rounded-xl border border-[#D9DCE1] bg-[#FAF9F6] p-1.5 shadow-[0_18px_40px_rgba(15,23,42,.22)] dark:border-sky-300/15 dark:bg-[#0A1528]">
          {results.length ? results.map((result, index) => (
            <button key={result.href} type="button" role="option" aria-selected={index === activeIndex}
              onMouseDown={(event) => event.preventDefault()} onMouseEnter={() => setActiveIndex(index)} onClick={() => navigate(result.href)}
              className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left transition ${index === activeIndex ? "bg-blue-50 dark:bg-sky-400/10" : "hover:bg-slate-100 dark:hover:bg-white/5"}`}>
              <LuSearch className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
              <span className="min-w-0 flex-1"><strong className="block truncate text-sm text-[#14284C] dark:text-slate-100">{result.title}</strong><span className="mt-0.5 block truncate text-xs text-[#536A85] dark:text-slate-400">{result.href}</span></span>
              <LuArrowRight className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
            </button>
          )) : <p className="px-3 py-3 text-sm text-[#536A85] dark:text-slate-400">Không tìm thấy trang phù hợp.</p>}
        </div>}
      </div>
      <div className="pointer-events-auto hidden sm:block">
        <NotificationBell buttonClassName="hub-field relative flex h-10 w-10 items-center justify-center rounded-xl border border-[#D9DCE1] bg-[#FAF9F6] text-[#405973] shadow-[0_5px_16px_rgba(42,72,108,.08)] transition hover:border-blue-300 hover:text-blue-600 dark:border-sky-300/15 dark:bg-[#0A1528]/75 dark:text-slate-300 dark:shadow-none dark:hover:border-sky-300/30 dark:hover:text-sky-200" />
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
    const delay = prefersReducedMotion ? 180 : 740;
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
    if (
      !gesture ||
      gesture.platformId !== platformId ||
      gesture.pointerId !== event.pointerId
    ) {
      return;
    }

    if (
      Math.hypot(
        event.clientX - gesture.startX,
        event.clientY - gesture.startY,
      ) > 5
    ) {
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
    if (
      !gesture ||
      gesture.platformId !== platformId ||
      gesture.pointerId !== event.pointerId
    ) {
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
      <div className="relative grid min-h-screen lg:grid-cols-[230px_minmax(0,1fr)_268px]">
        <PlatformHubSidebar />

        <main className="relative min-w-0 overflow-hidden border-[#D9DCE1] dark:border-sky-300/10 lg:border-r">
          <HubTopBar />
          <header className="relative z-10 px-4 pb-1 pt-7 text-center sm:pt-12 lg:pt-10">
            <motion.h1
              initial={prefersReducedMotion ? false : { opacity: 0, y: -12 }}
              animate={{ opacity: 1, y: 0 }}
              className="hub-title text-2xl font-extrabold tracking-[-0.035em] text-[#10233F] [text-shadow:0_1px_0_rgba(255,255,255,.35)] dark:text-white dark:drop-shadow-[0_0_24px_rgba(78,152,255,.32)] sm:text-[34px] sm:leading-tight"
            >
              {t("title")}
            </motion.h1>
            <p className="hub-subtitle mt-1 text-xs text-slate-600 dark:text-slate-300/80 sm:text-[16px]">
              {t("subtitle")}
            </p>
          </header>

          {useThreeDimensionalHub ? (
            <section className="relative mx-auto h-[min(820px,calc(100vh-105px))] min-h-[650px] w-full max-w-[1280px]" aria-label={t("sceneAriaLabel")}>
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
                      hovered={
                        hoveredPlatformId === platform.id ||
                        destination?.id === platform.id
                      }
                      onHoverChange={(hovered) =>
                        updateHoveredPlatform(platform.id, hovered)
                      }
                      onPointerDown={(event) =>
                        beginPlatformDrag(platform.id, event)
                      }
                      onPointerMove={(event) =>
                        movePlatformDrag(platform.id, event)
                      }
                      onPointerUp={(event) =>
                        endPlatformDrag(platform.id, event)
                      }
                      onPointerCancel={(event) =>
                        endPlatformDrag(platform.id, event, true)
                      }
                      onActivate={selectPlatform}
                    />
                  </div>
                ))}
              </div>
              <div
                className={`pointer-events-none absolute left-1/2 top-1/2 z-20 -translate-x-1/2 -translate-y-1/2 text-center transition duration-300 ${destination ? "scale-90 opacity-0" : "opacity-100"}`}
                style={{ top: "calc(50% - 54px)" }}
                aria-hidden="true"
              >
                <LogoMark className={`mx-auto h-[62px] w-[86px] ${light ? "[filter:drop-shadow(0_1px_1px_rgba(236,246,255,.55))]" : "[filter:drop-shadow(0_0_16px_rgba(56,189,248,.85))_drop-shadow(0_2px_0_rgba(8,22,60,.55))]"}`} />
                <span className={`hub-core-wordmark mt-1 block text-[23px] font-extrabold leading-[1.02] tracking-[-0.03em] ${light ? "text-[#173858] [text-shadow:0_1px_0_rgba(218,235,250,.65)]" : "text-white [text-shadow:0_0_16px_rgba(56,189,248,.88),0_2px_4px_rgba(3,12,35,.9)]"}`}>
                  Martech<br />100
                </span>
              </div>
              <div className="absolute inset-x-0 bottom-5 z-30 flex justify-center">
                <AllChannelsCard light={light} onActivate={selectAllChannels} />
              </div>
            </section>
          ) : (
            <section className="px-4 pb-7 pt-7 sm:px-6" aria-label={t("listAriaLabel")}>
              <div className="grid grid-cols-1 gap-3 min-[460px]:grid-cols-2">
                {platforms.map((platform, index) => (
                  <motion.div
                    key={platform.id}
                    initial={prefersReducedMotion ? false : { opacity: 0, y: 14 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: index * 0.045 }}
                  >
                    <PlatformCard compact platform={platform} loading={loadingPlatforms[platform.id]} onActivate={selectPlatform} />
                  </motion.div>
                ))}
              </div>
              <div className="mt-4 flex justify-center">
                <AllChannelsCard light={light} onActivate={selectAllChannels} />
              </div>
            </section>
          )}
        </main>

        <aside className="hub-right-rail relative z-10 grid content-start gap-3 border-t border-[#D9DCE1] bg-gradient-to-b from-[#FAF9F6]/94 to-[#EEF2F6]/90 p-2.5 dark:border-sky-300/10 dark:bg-[#07101E]/55 dark:bg-none sm:grid-cols-2 lg:min-h-screen lg:grid-cols-1 lg:border-t-0">
          <SystemOverview items={systemOverview} />
          <RecentActivity light={light} items={recentActivity} />
        </aside>
      </div>

      <PlatformTransition destination={destination} />
    </div>
  );
}
