"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ChevronLeft, ChevronRight, ExternalLink, Link2, Trash2, Unplug } from "lucide-react";
import { DashboardShell } from "@/app/components/dashboard-shell";
import { ConfirmDialog } from "@/app/settings/confirm-dialog";
import { ChannelAvatar } from "../overview-components";
import { apiFetch, ApiError } from "@/lib/api-client";

type Connection = {
  channelId: string;
  title: string;
  handle: string | null;
  thumbnail: string | null;
  subscribers: string | null;
  connectedAt: string;
};
type ConnectionsResponse = {
  connections: Connection[];
  page: number;
  total: number;
  hasMore: boolean;
  message?: string;
};

export default function YouTubeConnectionsPage() {
  return <Suspense fallback={<p role="status" className="p-6 text-sm text-slate-400">Đang tải kết nối...</p>}><YouTubeConnectionsContent /></Suspense>;
}

function YouTubeConnectionsContent() {
  const searchParams = useSearchParams();
  const [page, setPage] = useState(1);
  const [data, setData] = useState<ConnectionsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [target, setTarget] = useState<Connection | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Connection | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(() => searchParams.get("youtube") === "error" ? "Kết nối YouTube chưa thành công. Hãy thử lại hoặc kiểm tra cấu hình OAuth." : null);
  const [notice, setNotice] = useState<string | null>(() => searchParams.get("youtube") === "connected" ? "Đã kết nối YouTube thành công." : null);
  const mockAuth = process.env.NEXT_PUBLIC_USE_MOCK_AUTH === "true";

  const load = useCallback(async (currentPage: number, signal?: AbortSignal) => {
    try {
      return await apiFetch<ConnectionsResponse>(`youtube/connections?page=${currentPage}`, { signal });
    } catch (error) {
      throw error instanceof ApiError ? new Error(error.message) : error;
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load(page, controller.signal)
      .then((result) => { if (!controller.signal.aborted) setData(result); })
      .catch((cause) => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Không tải được kết nối YouTube."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [load, page]);

  const changePage = (nextPage: number) => {
    setLoading(true);
    setError(null);
    setPage(nextPage);
  };

  const reload = async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await load(page));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Không tải được kết nối YouTube.");
    } finally {
      setLoading(false);
    }
  };

  const connect = async () => {
    setConnecting(true);
    setError(null);
    try {
      const result = await apiFetch<{ url?: string }>("youtube/oauth/authorize-url");
      if (!result.url) throw new Error("Không tạo được liên kết Google.");
      window.location.assign(result.url);
    } catch (cause) {
      setError(cause instanceof ApiError || cause instanceof Error ? cause.message : "Không kết nối được YouTube.");
      setConnecting(false);
    }
  };

  const disconnect = async () => {
    if (!target) return;
    setDisconnecting(true);
    setError(null);
    try {
      await apiFetch(`youtube/connections/${encodeURIComponent(target.channelId)}`, { method: "DELETE" });
      setNotice(`Đã ngắt kết nối kênh ${target.title}. Video và báo cáo đã lưu vẫn được giữ lại.`);
      setTarget(null);
      if (data?.connections.length === 1 && page > 1) changePage(page - 1);
      else await reload();
    } catch (cause) {
      setError(cause instanceof ApiError || cause instanceof Error ? cause.message : "Không ngắt được kết nối YouTube.");
    } finally {
      setDisconnecting(false);
    }
  };

  const deleteData = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setError(null);
    try {
      await apiFetch(`youtube/connections/${encodeURIComponent(deleteTarget.channelId)}/data`, { method: "DELETE" });
      setNotice(`Đã xóa dữ liệu kênh ${deleteTarget.title} khỏi hệ thống. Kênh và video trên YouTube không bị xóa.`);
      setDeleteTarget(null);
      if (data?.connections.length === 1 && page > 1) changePage(page - 1);
      else await reload();
    } catch (cause) {
      setError(cause instanceof ApiError || cause instanceof Error ? cause.message : "Không xóa được dữ liệu kênh YouTube.");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <DashboardShell platform="youtube" activeItem="youtube-connections" searchValue="" onSearchChange={() => {}} searchPlaceholder="Kết nối YouTube" mobileTitle="Kết nối YouTube">
      <main className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6">
        <nav aria-label="Breadcrumb" className="mb-2 text-xs text-[#71819A]"><Link href="/workspace/youtube" className="hover:text-red-600">YouTube</Link> / Kết nối</nav>
        <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div><h1 className="text-[28px] font-bold tracking-tight text-[#13213A] dark:text-white">Kết nối YouTube</h1><p className="mt-1 text-sm text-[#64748B] dark:text-slate-400">Quản lý riêng các kênh đã cấp quyền cho tài khoản của bạn.</p></div>
          <button type="button" onClick={() => void connect()} disabled={mockAuth || connecting} className="inline-flex h-11 items-center gap-2 rounded-xl bg-red-600 px-4 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"><Link2 className="h-4 w-4" />{connecting ? "Đang kết nối..." : "Kết nối YouTube"}</button>
        </header>
        {mockAuth && <p className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">Hãy đăng nhập bằng tài khoản backend thật để kết nối YouTube.</p>}
        {notice && <p role="status" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">{notice}</p>}
        {error && <p role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">{error}</p>}
        <section className="rounded-2xl border border-[#E5EBF5] bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-[#111827]">
          <h2 className="text-lg font-bold">Kênh đã kết nối ({data?.total ?? 0})</h2>
          <p className="mt-1 text-xs text-[#71819A]">Ngắt kết nối chỉ xóa quyền và token đã lưu của bạn trong hệ thống. Kênh, video và báo cáo đã đồng bộ vẫn được giữ lại.</p>
          {loading ? <p className="mt-5 text-sm text-[#71819A]">Đang tải kết nối...</p> : data?.connections.length ? (
            <ul className="mt-5 space-y-3">
              {data.connections.map((connection) => <li key={connection.channelId} className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#E5EBF5] bg-[#FAFBFE] p-4 dark:border-slate-700 dark:bg-slate-800/40">
                <div className="flex min-w-0 items-center gap-4">
                  <div className="flex w-24 shrink-0 flex-col items-center gap-2 text-center">
                    <ChannelAvatar key={connection.thumbnail ?? connection.channelId} channel={connection} size="lg" />
                    <span className="text-[11px] leading-tight text-[#64748B] dark:text-slate-400">{connection.subscribers === null ? "Chưa có số đăng ký" : `${new Intl.NumberFormat("vi-VN").format(Number(connection.subscribers))} người đăng ký`}</span>
                  </div>
                  <div className="min-w-0"><p className="font-semibold text-[#13213A] dark:text-white">{connection.title}</p><p className="mt-0.5 break-all text-xs text-[#71819A]">{connection.handle ? `${connection.handle} · ` : ""}{connection.channelId}</p><p className="mt-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">Đã kết nối</p></div>
                </div>
                <div className="flex flex-wrap justify-end gap-2">
                  <a
                    href={`https://www.youtube.com/channel/${encodeURIComponent(connection.channelId)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Mở kênh YouTube ${connection.title}`}
                    className="inline-flex items-center gap-2 rounded-xl border border-blue-200 bg-white px-3 py-2 text-sm font-semibold text-blue-700 transition hover:border-blue-300 hover:bg-blue-50 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/30 dark:border-blue-500/30 dark:bg-transparent dark:text-blue-300 dark:hover:bg-blue-500/10"
                  >
                    <ExternalLink className="h-4 w-4" />Mở kênh
                  </a>
                  <button type="button" onClick={() => setTarget(connection)} className="inline-flex items-center gap-2 rounded-xl border border-rose-200 px-3 py-2 text-sm font-semibold text-rose-700 hover:bg-rose-50 dark:border-rose-500/30 dark:text-rose-300"><Unplug className="h-4 w-4" />Ngắt kết nối</button>
                  <button type="button" onClick={() => setDeleteTarget(connection)} className="inline-flex items-center gap-2 rounded-xl border border-[#DCE4F0] px-3 py-2 text-sm font-semibold text-[#354B6B] hover:bg-[#F1F5FB] dark:border-slate-700 dark:text-slate-300"><Trash2 className="h-4 w-4" />Xóa dữ liệu kênh</button>
                </div>
              </li>)}
            </ul>
          ) : <p className="mt-5 text-sm text-[#71819A]">Chưa có kênh YouTube nào được kết nối với tài khoản này.</p>}
          {(page > 1 || data?.hasMore) && <div className="mt-4 flex items-center justify-between border-t border-[#EDF1F7] pt-4 text-sm dark:border-slate-800"><span>Trang {page}</span><div className="flex gap-2"><button type="button" disabled={loading || page === 1} onClick={() => changePage(page - 1)} aria-label="Trang trước" className="rounded-lg border border-[#DCE4F0] p-2 disabled:opacity-40 dark:border-slate-700"><ChevronLeft className="h-4 w-4" /></button><button type="button" disabled={loading || !data?.hasMore} onClick={() => changePage(page + 1)} aria-label="Trang tiếp" className="rounded-lg border border-[#DCE4F0] p-2 disabled:opacity-40 dark:border-slate-700"><ChevronRight className="h-4 w-4" /></button></div></div>}
        </section>
        <p className="mt-4 text-xs leading-5 text-[#71819A]">Việc ngắt ở đây không thu hồi quyền đã cấp trong tài khoản Google. Nếu muốn thu hồi hoàn toàn, hãy gỡ quyền ứng dụng trong phần bảo mật tài khoản Google.</p>
      </main>
      <ConfirmDialog open={Boolean(target)} title="Ngắt kết nối YouTube?" description={`Ngắt kết nối ${target?.title ?? "kênh này"} khỏi tài khoản của bạn? Bạn sẽ không thể upload hoặc đồng bộ Analytics của kênh cho đến khi kết nối lại. Dữ liệu đã lưu không bị xóa.`} confirmLabel="Ngắt kết nối" destructive busy={disconnecting} onConfirm={() => void disconnect()} onCancel={() => setTarget(null)} />
      <ConfirmDialog open={Boolean(deleteTarget)} title="Xóa toàn bộ dữ liệu kênh?" description={`Xóa kênh ${deleteTarget?.title ?? "này"} khỏi hệ thống cùng video, Analytics đã lưu và kết nối OAuth? Không thể khôi phục dữ liệu đã xóa. Kênh và video trên YouTube không bị ảnh hưởng. Nếu tài khoản khác cũng đang kết nối kênh này, hệ thống sẽ từ chối xóa.`} confirmLabel="Xóa dữ liệu kênh" destructive busy={deleting} onConfirm={() => void deleteData()} onCancel={() => setDeleteTarget(null)} />
    </DashboardShell>
  );
}
