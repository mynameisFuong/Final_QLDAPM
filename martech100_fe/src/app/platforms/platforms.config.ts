export type PlatformId =
  | "facebook"
  | "zalo"
  | "tiktok"
  | "youtube"
  | "web";

export type PlatformIconName = PlatformId | "channels";

export type PlatformStat = {
  label: string;
  value: string;
};

export type PlatformConfig = {
  id: PlatformId;
  name: string;
  shortName: string;
  color: string;
  glow: string;
  icon: PlatformIconName;
  enabled: boolean;
  route: `/workspace/${PlatformId}`;
  status: "connected" | "disconnected" | "unavailable";
  stats: PlatformStat[];
  initialOffset: number;
};

/**
 * Static per-platform metadata only (branding, routing, 3D orbit layout).
 * `status` and `stats` here are placeholders used before real data loads —
 * the Platform Hub page overrides them with live backend data via
 * `mergePlatformOverview` (see src/lib/platforms-overview.ts).
 */
export const platforms: PlatformConfig[] = [
  {
    id: "facebook",
    name: "Facebook",
    shortName: "Facebook",
    color: "#1877F2",
    glow: "#23A7FF",
    icon: "facebook",
    enabled: true,
    route: "/workspace/facebook",
    status: "disconnected",
    stats: [
      { label: "fanpage", value: "0" },
      { label: "tin nhắn", value: "0" },
      { label: "bình luận", value: "0" },
    ],
    initialOffset: 0,
  },
  {
    id: "zalo",
    name: "Zalo",
    shortName: "Zalo",
    color: "#0068FF",
    glow: "#38BDF8",
    icon: "zalo",
    enabled: true,
    route: "/workspace/zalo",
    status: "disconnected",
    stats: [
      { label: "tin nhắn", value: "0" },
      { label: "khách hàng", value: "0" },
    ],
    initialOffset: (Math.PI * 2) / 5,
  },
  {
    id: "tiktok",
    name: "TikTok",
    shortName: "TikTok",
    color: "#F42A78",
    glow: "#22D3EE",
    icon: "tiktok",
    enabled: true,
    route: "/workspace/tiktok",
    status: "disconnected",
    stats: [
      { label: "video", value: "0" },
      { label: "bình luận", value: "0" },
    ],
    initialOffset: (Math.PI * 4) / 5,
  },
  {
    id: "youtube",
    name: "YouTube",
    shortName: "YouTube",
    color: "#FF2442",
    glow: "#FB7185",
    icon: "youtube",
    enabled: true,
    route: "/workspace/youtube",
    status: "disconnected",
    stats: [
      { label: "video", value: "0" },
      { label: "bình luận", value: "0" },
    ],
    initialOffset: (Math.PI * 6) / 5,
  },
  {
    id: "web",
    name: "Website",
    shortName: "Website",
    color: "#8B5CF6",
    glow: "#C084FC",
    icon: "web",
    enabled: false,
    route: "/workspace/web",
    status: "disconnected",
    stats: [
      { label: "form", value: "0" },
      { label: "khách hàng", value: "0" },
    ],
    initialOffset: (Math.PI * 8) / 5,
  },
];

/**
 * `description`/`detail` are rendered via the "platforms.allChannels" message
 * namespace in platform-hub.tsx (not stored here) so they can be localized.
 */
export const allChannels = {
  id: "all-channels",
  name: "All Channels",
  color: "#2CA5FF",
  route: "/omnichannel" as const,
};

export type SystemOverviewTone = "blue" | "purple" | "cyan" | "amber";

export type SystemOverviewItem = {
  label: string;
  value: string;
  tone: SystemOverviewTone;
  change?: string;
};

export type RecentActivityItem = {
  platform: string;
  detail: string;
  time: string;
  icon: PlatformIconName;
};

/** Live data fetched from the backend to replace the placeholders above. */
export type PlatformOverviewData = {
  platforms: Partial<Record<PlatformId, { status: "connected" | "disconnected" | "unavailable"; stats: PlatformStat[] }>>;
  systemOverview: SystemOverviewItem[];
  recentActivity: RecentActivityItem[];
};

export function mergePlatformOverview(
  overview: PlatformOverviewData["platforms"] | undefined | null,
): PlatformConfig[] {
  return platforms.map((platform) => {
    const live = overview?.[platform.id];
    return live ? { ...platform, status: live.status, stats: live.stats } : platform;
  });
}

export function getPlatform(id: string) {
  return platforms.find((platform) => platform.id === id);
}
