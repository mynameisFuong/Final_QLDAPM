export type YouTubeChannel = {
  id: string;
  title: string;
  description: string;
  thumbnail: string | null;
  customUrl: string | null;
  subscribers: string | null;
  views: string | null;
  videoCount: string | null;
  storedVideoCount: number | null;
  managementStatus: "PUBLIC_ONLY" | "CONNECTED";
  backfillComplete: boolean;
  lastSyncedAt: string | null;
};

export type YouTubeVideo = {
  id: string;
  title: string;
  thumbnail: string | null;
  publishedAt: string | null;
  duration: string | null;
  views: string | null;
  likes: string | null;
  dislikes: string | null;
  comments: string | null;
};
