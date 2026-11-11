"use client";

import { useState, type FormEvent } from "react";
import { Plus, X } from "lucide-react";

export function TrackChannelPopover({ value, onChange, onSubmit, busy, disabled }: {
  value: string;
  onChange: (value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  busy: boolean;
  disabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  return <div className="relative">
    <button type="button" onClick={() => setOpen((current) => !current)} aria-expanded={open} className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-yt-border bg-yt-surface px-3 text-sm font-semibold text-yt-ink shadow-yt-card transition hover:border-blue-300 hover:text-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"><Plus className="h-4 w-4 text-blue-600" /> Theo dõi kênh</button>
    {open && <div role="dialog" aria-label="Theo dõi kênh bằng Channel ID" className="absolute right-0 top-12 z-40 w-[min(24rem,calc(100vw-2rem))] rounded-2xl border border-yt-border bg-yt-surface p-4 shadow-xl"><div className="flex items-center justify-between gap-2"><h2 className="text-sm font-semibold text-yt-ink">Theo dõi kênh bằng Channel ID</h2><button type="button" onClick={() => setOpen(false)} aria-label="Đóng" className="rounded-lg p-1 text-yt-muted hover:bg-slate-100 dark:hover:bg-slate-800"><X className="h-4 w-4" /></button></div><p className="mt-2 text-xs leading-5 text-yt-muted">Dùng cho kênh không sở hữu. Chỉ hiển thị dữ liệu công khai và cần YouTube API key. Muốn quản trị kênh của bạn, hãy dùng mục Kết nối.</p><form onSubmit={onSubmit} className="mt-3 space-y-2"><input value={value} onChange={(event) => onChange(event.target.value)} placeholder="Channel ID bắt đầu bằng UC..." aria-label="YouTube channel ID" className="h-10 w-full rounded-xl border border-yt-border bg-yt-surface px-3 text-sm text-yt-ink outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20" /><button type="submit" disabled={disabled || busy || !value.trim()} className="h-10 w-full rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:opacity-50">{busy ? "Đang thêm..." : "Theo dõi kênh"}</button></form></div>}
  </div>;
}
