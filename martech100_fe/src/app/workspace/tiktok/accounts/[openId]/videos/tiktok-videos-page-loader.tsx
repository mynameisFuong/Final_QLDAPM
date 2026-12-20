"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { apiFetch, ApiError } from "@/lib/api-client";
import type { TikTokAccount } from "@/lib/tiktok-account-store";
import { TikTokVideosDashboard } from "./tiktok-videos-dashboard";

type VideoResult = Parameters<typeof TikTokVideosDashboard>[0]["initialVideos"];

function Content({ openId }: { openId: string }) {
  const searchParams = useSearchParams();
  const [account, setAccount] = useState<TikTokAccount | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [initialVideos, setInitialVideos] = useState<VideoResult>({
    videos: [],
    cursor: undefined,
    hasMore: false,
  });
  const [initialError, setInitialError] = useState<string | undefined>(undefined);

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
    apiFetch<VideoResult>(`tiktok/accounts/${encodeURIComponent(openId)}/videos`)
      .then((result) => {
        if (!cancelled) setInitialVideos(result);
      })
      .catch((error) => {
        if (!cancelled) {
          setInitialError(
            error instanceof ApiError || error instanceof Error ? error.message : "Không thể đọc video đã lưu.",
          );
        }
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

  const businessConnected = searchParams.get("business_connected");
  const businessOauthError = searchParams.get("business_oauth_error");

  return (
    <TikTokVideosDashboard
      account={account}
      initialVideos={initialVideos}
      initialError={initialError}
      initialReconnectRequired={false}
      businessNotice={
        businessConnected === "1"
          ? "Đã cấp quyền đọc bình luận TikTok. Mở một video để xem dữ liệu đã đồng bộ."
          : businessOauthError
            ? "Không thể bắt đầu cấp quyền TikTok Business. Kiểm tra cấu hình backend rồi thử lại."
            : undefined
      }
    />
  );
}

export function TikTokVideosPageLoader({ openId }: { openId: string }) {
  return (
    <Suspense fallback={null}>
      <Content openId={openId} />
    </Suspense>
  );
}
