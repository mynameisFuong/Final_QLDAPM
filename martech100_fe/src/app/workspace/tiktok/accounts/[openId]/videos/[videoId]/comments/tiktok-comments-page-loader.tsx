"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { apiFetch, ApiError } from "@/lib/api-client";
import type { TikTokAccount } from "@/lib/tiktok-account-store";
import { TikTokCommentsDashboard } from "./tiktok-comments-dashboard";

export function TikTokCommentsPageLoader({ openId, videoId }: { openId: string; videoId: string }) {
  const [account, setAccount] = useState<TikTokAccount | null>(null);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    let cancelled = false;
    apiFetch<TikTokAccount>(`tiktok/accounts/${encodeURIComponent(openId)}`)
      .then((result) => {
        if (!cancelled) setAccount(result);
      })
      .catch((error) => {
        if (cancelled) return;
        if (error instanceof ApiError && error.status === 404) setNotFound(true);
      });
    return () => {
      cancelled = true;
    };
  }, [openId]);

  if (notFound) {
    return (
      <div className="flex min-h-64 flex-col items-center justify-center gap-3 text-center text-sm text-slate-500">
        <p>Không tìm thấy kênh TikTok này.</p>
        <Link href="/platforms/connections?platform=tiktok&manage=tiktok" className="font-semibold text-blue-600 hover:underline">
          Quay lại danh sách kênh
        </Link>
      </div>
    );
  }

  if (!account) return null;

  return (
    <TikTokCommentsDashboard
      account={{ openId: account.openId, displayName: account.displayName }}
      videoId={videoId}
    />
  );
}
