"use client";

import { useEffect, useState } from "react";
import { MoreHorizontal, Trash2 } from 'lucide-react';
import { ConfirmDialog } from '@/app/settings/confirm-dialog';
import { CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, Film, MessageCircle, RefreshCw, Search, Send, ShieldCheck } from "lucide-react";
import { apiFetch, ApiError } from '@/lib/api-client';
import { useUrlFilterState, nullableTextFilterCodec, textFilterCodec } from '@/lib/use-url-filter-state';

type Video = { id: string; title: string; comments: string | null };
type Comment = { id: string; snippet?: { videoId?: string; parentId?: string; textDisplay?: string; textOriginal?: string; authorDisplayName?: string; authorProfileImageUrl?: string; publishedAt?: string; authorChannelId?: { value?: string } } };
type Thread = { id: string; totalReplyCount: number; canReply: boolean; topLevelComment?: Comment };
type Page<T> = { comments?: T[]; replies?: T[]; nextPageToken?: string | null; message?: string };

async function getJson<T>(url: string, options?: RequestInit): Promise<T> {
  try {
    return await apiFetch<T>(url, options);
  } catch (error) {
    throw error instanceof ApiError ? new Error(error.message) : error;
  }
}

const date = (value?: string) => value ? new Intl.DateTimeFormat("vi-VN", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value)) : "";

function CommentActions({ own, disabled, onRemove }: { own: boolean; disabled: boolean; onRemove: () => void }) {
  return <details className="relative inline-block" onKeyDown={(event) => { if (event.key === 'Escape') event.currentTarget.open = false; }}><summary aria-label="Tùy chọn bình luận" className="flex h-8 w-8 list-none items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-blue-500 dark:hover:bg-slate-800 [&::-webkit-details-marker]:hidden"><MoreHorizontal className="h-4 w-4" /></summary><div className="absolute right-0 top-8 z-20 w-48 rounded-xl border border-slate-200 bg-white p-1 shadow-lg dark:border-slate-700 dark:bg-slate-900"><button type="button" disabled={disabled} onClick={(event) => { event.currentTarget.closest('details')?.removeAttribute('open'); onRemove(); }} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-semibold text-red-600 hover:bg-red-50 disabled:opacity-40 dark:text-red-400 dark:hover:bg-red-500/10"><Trash2 className="h-4 w-4" />{own ? 'Xóa bình luận' : 'Gỡ bình luận'}</button></div></details>;
}

export function CommentsManager({ channelId, channelTitle, connected, videos, videosLoading, videoPage, videoHasMore, onVideoPageChange }: { channelId: string; channelTitle: string; connected: boolean; videos: Video[]; videosLoading: boolean; videoPage: number; videoHasMore: boolean; onVideoPageChange: (page: number) => void }) {
  const [videoId, setVideoId] = useUrlFilterState("video", null, nullableTextFilterCodec);
  const [videoSearch, setVideoSearch] = useUrlFilterState("q", "", textFilterCodec);
  const [threads, setThreads] = useState<Thread[]>([]);
  const [nextPage, setNextPage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [opened, setOpened] = useState<string | null>(null);
  const [replies, setReplies] = useState<Comment[]>([]);
  const [repliesNext, setRepliesNext] = useState<string | null>(null);
  const [repliesLoading, setRepliesLoading] = useState(false);
  const [replyText, setReplyText] = useState("");
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [removeTarget, setRemoveTarget] = useState<{ comment: Comment; videoId: string; own: boolean } | null>(null);
  const [removing, setRemoving] = useState(false);
  const askRemove = (comment: Comment) => {
    if (videoId) setRemoveTarget({ comment, videoId, own: comment.snippet?.authorChannelId?.value === channelId });
  };
  async function removeComment() {
    if (!removeTarget || removing) return;
    const target = removeTarget;
    setRemoving(true); setError(null); setNotice(null);
    try {
      const result = await getJson<{ action: string }>(`youtube/channels/${encodeURIComponent(channelId)}/videos/${encodeURIComponent(target.videoId)}/comments/${encodeURIComponent(target.comment.id)}`, { method: 'DELETE' });
      if (target.comment.snippet?.parentId) {
        setReplies((items) => items.filter((item) => item.id !== target.comment.id));
        setThreads((items) => items.map((thread) => thread.topLevelComment?.id === target.comment.snippet?.parentId ? { ...thread, totalReplyCount: Math.max(0, thread.totalReplyCount - 1) } : thread));
      } else {
        setThreads((items) => items.filter((thread) => thread.topLevelComment?.id !== target.comment.id));
        setOpened(null); setReplies([]);
      }
      setNotice(result.action === 'deleted' ? 'Đã xóa bình luận trên YouTube.' : 'Đã gỡ bình luận khỏi phần hiển thị công khai trên YouTube.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Chưa xác nhận được kết quả. Hãy kiểm tra YouTube.'); }
    finally { setRemoving(false); setRemoveTarget(null); }
  }
  const selected = videos.find((video) => video.id === videoId) ?? null;
  const filteredVideos = videos.filter((video) => video.title.toLocaleLowerCase("vi").includes(videoSearch.toLocaleLowerCase("vi").trim()));
  const base = videoId ? `youtube/channels/${encodeURIComponent(channelId)}/videos/${encodeURIComponent(videoId)}/comments` : "";

  useEffect(() => {
    if (!videoId) return;
    const controller = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- selection starts a remote fetch
    setThreads([]); setNextPage(null); setOpened(null); setError(null); setNotice(null); setLoading(true);
    void getJson<Page<Thread>>(`youtube/channels/${encodeURIComponent(channelId)}/videos/${encodeURIComponent(videoId)}/comments`, { signal: controller.signal }).then((data) => {
      if (!controller.signal.aborted) { setThreads(data.comments ?? []); setNextPage(data.nextPageToken ?? null); }
    }).catch((cause) => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Không tải được bình luận."); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [channelId, videoId, reload]);

  async function moreComments() {
    if (!nextPage || loading) return;
    setLoading(true); setError(null);
    try { const data = await getJson<Page<Thread>>(`${base}?pageToken=${encodeURIComponent(nextPage)}`); setThreads((items) => [...items, ...(data.comments ?? [])]); setNextPage(data.nextPageToken ?? null); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Không tải được trang tiếp theo."); }
    finally { setLoading(false); }
  }

  async function openReplies(parentId: string, pageToken?: string, keepNotice = false) {
    if (repliesLoading) return;
    setOpened(parentId); setRepliesLoading(true); setError(null); if (!keepNotice) setNotice(null);
    if (!pageToken) { setReplies([]); setRepliesNext(null); setReplyText(""); }
    try { const data = await getJson<Page<Comment>>(`${base}/${encodeURIComponent(parentId)}/replies${pageToken ? `?pageToken=${encodeURIComponent(pageToken)}` : ""}`); setReplies((items) => pageToken ? [...items, ...(data.replies ?? [])] : data.replies ?? []); setRepliesNext(data.nextPageToken ?? null); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Không tải được câu trả lời."); }
    finally { setRepliesLoading(false); }
  }

  async function sendReply(parentId: string) {
    const text = replyText.trim();
    if (!text || sending) return;
    setSending(true); setError(null); setNotice(null);
    try {
      await getJson<Comment>(`${base}/${encodeURIComponent(parentId)}/replies`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) });
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Không xác nhận được kết quả gửi. Hãy kiểm tra trên YouTube trước khi thử lại để tránh gửi trùng."); setSending(false); return; }
    setReplyText(""); setNotice("YouTube đã nhận câu trả lời. Đang cập nhật danh sách...");
    await openReplies(parentId, undefined, true);
    setNotice("Đã gửi trả lời lên YouTube.");
    setSending(false);
  }

  if (!connected) return <div className="rounded-3xl border border-amber-200 bg-amber-50 p-8 text-center text-sm text-amber-900"><ShieldCheck className="mx-auto mb-3 h-9 w-9" /><h3 className="font-bold">Cần kết nối quyền quản trị</h3><p className="mx-auto mt-2 max-w-md">Kênh này chỉ đang được theo dõi. Hãy kết nối tài khoản Google quản trị kênh để đọc và trả lời bình luận.</p></div>;

  return (
    <div className="grid min-w-0 lg:grid-cols-[minmax(250px,38fr)_minmax(0,62fr)]">
      <ConfirmDialog open={Boolean(removeTarget)} title={removeTarget?.own ? 'Xóa bình luận trên YouTube?' : 'Gỡ bình luận trên YouTube?'} description={`${removeTarget?.comment.snippet?.authorDisplayName ?? 'Người xem'}: “${(removeTarget?.comment.snippet?.textOriginal ?? removeTarget?.comment.snippet?.textDisplay ?? '').slice(0, 300)}”. ${removeTarget?.own ? 'Bình luận này sẽ bị xóa vĩnh viễn.' : 'Bình luận sẽ bị gỡ khỏi phần hiển thị công khai trên video.'} Nếu là bình luận gốc, các câu trả lời trong luồng cũng có thể không còn hiển thị.`} confirmLabel={removeTarget?.own ? 'Xóa bình luận' : 'Gỡ bình luận'} destructive busy={removing} onConfirm={() => void removeComment()} onCancel={() => { if (!removing) setRemoveTarget(null); }} />
      <aside className="min-w-0 border-b border-[#E2E8F0] pb-5 dark:border-slate-700 lg:border-b-0 lg:border-r lg:pb-0 lg:pr-5">
        <div className="flex items-center gap-3"><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-50 text-red-600 dark:bg-red-500/10"><Film className="h-5 w-5" /></span><div><h3 className="text-sm font-bold">Chọn video</h3><p className="text-xs text-[#71819A]">Kênh {channelTitle}</p></div></div>
        <label className="mt-4 flex items-center gap-2 rounded-xl border border-[#DCE4F0] bg-white px-3 focus-within:border-app-primary focus-within:ring-2 focus-within:ring-app-primary/20 dark:border-slate-700 dark:bg-[#111827]"><Search className="h-4 w-4 text-[#8290A8]" /><input type="search" value={videoSearch} onChange={(event) => setVideoSearch(event.target.value)} placeholder="Tìm video trong trang này" aria-label="Tìm video trong trang này" className="h-10 min-w-0 flex-1 bg-transparent text-sm outline-none" /></label>
        <div className="mt-3 max-h-[calc(100vh-360px)] space-y-1 overflow-y-auto pr-1 [scrollbar-color:#CBD5E1_transparent] [scrollbar-width:thin]">{videosLoading ? <p className="px-2 py-4 text-sm text-[#71819A]">Đang tải video...</p> : filteredVideos.length ? filteredVideos.map((video) => { const count = video.comments === null ? null : Number(video.comments); const hasComments = count !== null && count > 0; return <button key={video.id} type="button" onClick={() => setVideoId(video.id)} aria-current={videoId === video.id ? "true" : undefined} className={`group relative flex h-16 w-full items-center gap-3 rounded-xl border-l-[3px] px-3 text-left transition ${videoId === video.id ? "border-blue-600 bg-[#EFF6FF] dark:bg-blue-500/10" : "border-transparent hover:bg-[#F8FAFC] dark:hover:bg-slate-800"}`}><span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${videoId === video.id ? "bg-blue-100 text-blue-600 dark:bg-blue-500/20 dark:text-blue-300" : "bg-slate-100 text-slate-500 dark:bg-slate-700"}`}><Film className="h-4 w-4" /></span><span className="min-w-0 flex-1"><span className={`block truncate text-sm font-semibold ${videoId === video.id ? "text-blue-700 dark:text-blue-300" : ""}`}>{video.title}</span><span className={`mt-0.5 block truncate text-xs ${hasComments ? "text-[#64748B] dark:text-slate-400" : "text-[#94A3B8]"}`}>{video.comments === null ? "Bình luận chưa có thống kê" : `${new Intl.NumberFormat("vi-VN").format(count ?? 0)} bình luận · số tích lũy`}</span></span>{hasComments && <span className="h-2 w-2 shrink-0 rounded-full bg-blue-600" aria-hidden="true" />}<ChevronRight className="h-4 w-4 shrink-0 text-[#A4B0C1]" /></button>; }) : <p className="px-2 py-4 text-sm text-[#71819A]">{videoSearch ? "Không tìm thấy video trong trang này." : "Chưa có video. Hãy đồng bộ kênh trước."}</p>}</div>
        {(videoPage > 1 || videoHasMore) && <div className="mt-4 flex items-center justify-between border-t border-[#E5EBF5] pt-3 text-xs text-[#64748B] dark:border-slate-700 dark:text-slate-400"><span>Trang video {videoPage}</span><div className="flex gap-2"><button type="button" aria-label="Trang video trước" disabled={videoPage === 1 || videosLoading} onClick={() => { setVideoId(null); onVideoPageChange(videoPage - 1); }} className="rounded-lg border border-[#DCE4F0] bg-white p-1.5 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800"><ChevronLeft className="h-4 w-4" /></button><button type="button" aria-label="Trang video tiếp" disabled={!videoHasMore || videosLoading} onClick={() => { setVideoId(null); onVideoPageChange(videoPage + 1); }} className="rounded-lg border border-[#DCE4F0] bg-white p-1.5 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800"><ChevronRight className="h-4 w-4" /></button></div></div>}
      </aside>

      <div className="min-w-0 pt-5 lg:pl-5 lg:pt-0"><div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5EBF5] pb-4 dark:border-slate-700"><div className="min-w-0"><p className="text-[11px] font-bold uppercase tracking-[0.15em] text-[#2563EB]">Hội thoại trên video</p><h3 className="mt-1 truncate text-lg font-bold">{selected?.title ?? "Chọn một video để bắt đầu"}</h3><p className="mt-1 text-xs text-[#71819A] max-sm:hidden">Bình luận công khai mới nhất · 20 luồng mỗi lần tải</p></div>{videoId && <button type="button" disabled={loading} onClick={() => setReload((value) => value + 1)} className="inline-flex items-center gap-2 rounded-xl border border-[#DCE4F0] px-3 py-2 text-xs font-semibold hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:hover:bg-slate-800"><RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />Tải lại</button>}</div>
        {error && <p role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}{notice && <p role="status" className="mt-4 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"><CheckCircle2 className="h-4 w-4 shrink-0" />{notice}</p>}
        {!videoId ? <div className="mt-5 flex min-h-[360px] flex-col items-center justify-center rounded-2xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] px-6 text-center dark:border-slate-700 dark:bg-slate-900/30"><MessageCircle className="h-12 w-12 text-[#B5C2D5]" /><p className="mt-3 text-sm font-semibold">Chọn video ở bên trái</p><p className="mt-1 text-xs text-[#8290A8] max-sm:hidden">Bình luận và câu trả lời của video sẽ xuất hiện tại đây.</p></div> : <div className="mt-4 space-y-3">{loading && !threads.length && <p className="rounded-xl bg-slate-50 p-5 text-sm text-[#71819A] dark:bg-slate-800">Đang tải bình luận...</p>}{!loading && !threads.length && !error && <p className="rounded-xl bg-slate-50 p-5 text-sm text-[#71819A] dark:bg-slate-800">Video này chưa có bình luận công khai.</p>}
          {threads.map((thread) => { const comment = thread.topLevelComment; const parentId = comment?.id; const isOpen = opened === parentId; return <article key={thread.id} className={`rounded-2xl border bg-white p-4 transition dark:bg-[#111827] sm:p-5 ${isOpen ? "border-red-200 shadow-sm dark:border-red-500/40" : "border-[#E5EBF5] dark:border-slate-700"}`}><div className="flex items-start gap-3"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-blue-100 to-violet-100 text-sm font-bold text-blue-700">{(comment?.snippet?.authorDisplayName ?? "N").trim().slice(0, 1).toUpperCase()}</span><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center justify-between gap-2"><strong className="text-sm">{comment?.snippet?.authorDisplayName ?? "Người xem"}</strong><span className="text-xs text-[#8290A8]">{date(comment?.snippet?.publishedAt)}</span>{comment && <CommentActions own={comment.snippet?.authorChannelId?.value === channelId} disabled={removing || sending || loading || repliesLoading} onRemove={() => askRemove(comment)} />}</div><p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-[#34445E] dark:text-slate-200">{comment?.snippet?.textDisplay ?? ""}</p><button type="button" onClick={() => isOpen ? setOpened(null) : parentId && void openReplies(parentId)} className="mt-3 inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-semibold text-red-600 hover:bg-red-50 dark:hover:bg-red-500/10"><MessageCircle className="h-4 w-4" />{thread.totalReplyCount} câu trả lời {isOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}</button></div></div>
            {isOpen && parentId && <div className="ml-5 mt-4 space-y-3 border-l-2 border-red-100 pl-5 dark:border-red-500/20 sm:ml-12">{repliesLoading && !replies.length && <p className="text-xs text-[#71819A]">Đang tải câu trả lời...</p>}{replies.map((reply) => <div key={reply.id} className="rounded-xl bg-[#F7F9FD] p-3 dark:bg-slate-800"><div className="flex flex-wrap justify-between gap-2"><strong className="text-xs">{reply.snippet?.authorDisplayName ?? "Người xem"}</strong><span className="text-xs text-[#8290A8]">{date(reply.snippet?.publishedAt)}</span><CommentActions own={reply.snippet?.authorChannelId?.value === channelId} disabled={removing || sending || loading || repliesLoading} onRemove={() => askRemove(reply)} /></div><p className="mt-1 whitespace-pre-wrap break-words text-sm leading-6">{reply.snippet?.textDisplay ?? ""}</p></div>)}{repliesNext && <button type="button" disabled={repliesLoading} onClick={() => void openReplies(parentId, repliesNext)} className="text-xs font-semibold text-red-600 disabled:opacity-50">Xem thêm câu trả lời</button>}{thread.canReply ? <div className="rounded-xl border border-[#E5EBF5] bg-white p-3 dark:border-slate-700 dark:bg-slate-900"><div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[#52627A] dark:text-slate-300"><ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />Trả lời bằng kênh {channelTitle}</div><textarea value={replyText} onChange={(event) => setReplyText(event.target.value)} maxLength={10000} rows={3} placeholder="Viết câu trả lời của bạn..." className="w-full resize-y bg-transparent text-sm outline-none placeholder:text-[#A4B0C1]" /><div className="mt-2 flex items-center justify-between border-t border-[#EDF1F7] pt-3 dark:border-slate-700"><span className="text-xs text-[#8290A8]">{replyText.length.toLocaleString("vi-VN")}/10.000</span><button type="button" disabled={sending || !replyText.trim()} onClick={() => void sendReply(parentId)} className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50">{sending ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}{sending ? "Đang gửi..." : "Gửi trả lời"}</button></div></div> : <p className="text-xs text-amber-700">YouTube không cho phép trả lời luồng này.</p>}</div>}</article>; })}
          {nextPage && <button type="button" disabled={loading} onClick={() => void moreComments()} className="w-full rounded-xl border border-[#DCE4F0] bg-white p-3 text-sm font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900">{loading ? "Đang tải..." : "Xem thêm bình luận"}</button>}
        </div>}
      </div>
    </div>
  );
}
