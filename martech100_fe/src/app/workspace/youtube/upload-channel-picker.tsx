"use client";

import { useEffect, useState } from 'react';
import { useUrlFilterState, textFilterCodec } from '@/lib/use-url-filter-state';
import { ChannelAvatar } from './overview-components';
import { apiFetch, ApiError } from '@/lib/api-client';

export type UploadChannel = { channelId: string; title: string; thumbnail: string | null };
type ConnectionsPage = { connections: UploadChannel[]; hasMore: boolean; message?: string };

export function UploadChannelPicker({ selected, onChange, disabled }: { selected: UploadChannel[]; onChange: (channels: UploadChannel[]) => void; disabled: boolean }) {
  const [channels, setChannels] = useState<UploadChannel[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [query, setQuery] = useUrlFilterState('uploadChannelQ', '', textFilterCodec);
  useEffect(() => {
    const controller = new AbortController();
    void apiFetch<ConnectionsPage>(`youtube/connections?page=${page}`, { signal: controller.signal }).then((body) => {
      if (!controller.signal.aborted) { setChannels((items) => page === 1 ? body.connections : [...new Map([...items, ...body.connections].map((item) => [item.channelId, item])).values()]); setHasMore(body.hasMore); }
    }).catch((cause) => { if (!controller.signal.aborted) setError(cause instanceof ApiError || cause instanceof Error ? cause.message : 'Không tải được kênh.'); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [page, reload]);
  const toggle = (channel: UploadChannel) => onChange(selected.some((item) => item.channelId === channel.channelId) ? selected.filter((item) => item.channelId !== channel.channelId) : [...selected, channel]);
  const visible = channels.filter((channel) => `${channel.title} ${channel.channelId}`.toLocaleLowerCase('vi').includes(query.toLocaleLowerCase('vi').trim()));
  return <fieldset disabled={disabled} className="mt-4 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
    <legend className="px-1 text-sm font-semibold">Chọn kênh đăng video ({selected.length}/20)</legend>
    <p className="mb-3 text-xs leading-5 text-slate-500 dark:text-slate-400">Một video sẽ được đăng riêng lên từng kênh, dùng chung tiêu đề, mô tả và chế độ hiển thị.</p>
    <input aria-label="Tìm kênh đăng video" placeholder="Tìm trong các kênh đã tải..." value={query} onChange={(event) => setQuery(event.target.value)} className="mb-2 h-10 w-full rounded-lg border border-slate-200 bg-transparent px-3 text-sm outline-none focus:ring-2 focus:ring-blue-500 dark:border-slate-700" />
    <div className="max-h-52 space-y-1 overflow-y-auto">{visible.map((channel) => { const checked = selected.some((item) => item.channelId === channel.channelId); return <label key={channel.channelId} className={`flex items-center gap-3 rounded-lg p-2 ${checked ? 'bg-blue-50 dark:bg-blue-500/10' : 'hover:bg-slate-50 dark:hover:bg-slate-800'}`}><input type="checkbox" checked={checked} disabled={!checked && selected.length >= 20} onChange={() => toggle(channel)} className="h-4 w-4 accent-blue-600" /><ChannelAvatar channel={channel} size="sm" /><span className="min-w-0"><span className="block truncate text-sm font-semibold">{channel.title}</span><span className="block text-xs text-emerald-700 dark:text-emerald-400">Đã kết nối</span></span></label>; })}</div>
    {!loading && !error && !visible.length && <p className="py-3 text-xs text-slate-500">Không có kênh phù hợp. Kết nối kênh trước khi đăng.</p>}
    {loading && <p role="status" className="py-2 text-xs text-slate-500">Đang tải kênh...</p>}
    {error && <div role="alert" className="py-2 text-xs text-red-600">{error} <button type="button" onClick={() => { setLoading(true); setError(''); setReload((value) => value + 1); }} className="underline">Thử lại</button></div>}
    {hasMore && !loading && <button type="button" onClick={() => { setLoading(true); setError(''); setPage((value) => value + 1); }} className="mt-2 text-xs font-semibold text-blue-600">Tải thêm kênh</button>}
  </fieldset>;
}
