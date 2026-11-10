import { ExternalLink, RefreshCw } from 'lucide-react';
import type { UploadChannel } from './upload-channel-picker';
import type { UploadTargetResult } from './resumable-upload';

const labels = { pending: 'Đang chờ', uploading: 'Đang đăng', completed: 'Thành công', failed: 'Thất bại', needs_review: 'Cần kiểm tra trên YouTube' };
export function UploadResults({ targets, channels, busy, size, onRetry }: { targets: UploadTargetResult[]; channels: UploadChannel[]; busy: boolean; size: number; onRetry: (target: UploadTargetResult) => void }) {
  if (!targets.length) return null;
  return <section aria-label="Kết quả đăng video theo kênh" className="mt-5 rounded-xl border border-slate-200 p-4 dark:border-slate-700">
    <div className="flex flex-wrap justify-between gap-2"><h4 className="text-sm font-semibold">Kết quả từng kênh</h4><span className="text-xs text-slate-500 dark:text-slate-400">{targets.filter((target) => target.state === 'completed').length}/{targets.length} thành công</span></div>
    <ul className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">{targets.map((target) => <li key={target.channelId} className="py-3 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center justify-between gap-2"><strong className="min-w-0 break-words text-sm">{channels.find((channel) => channel.channelId === target.channelId)?.title ?? target.channelId}</strong><span className={`text-xs font-semibold ${target.state === 'completed' ? 'text-emerald-700 dark:text-emerald-400' : target.state === 'failed' || target.state === 'needs_review' ? 'text-amber-700 dark:text-amber-400' : 'text-blue-600 dark:text-blue-400'}`}>{labels[target.state]}{target.state === 'uploading' && size > 0 ? ` · ${Math.floor(target.sent / size * 100)}%` : ''}</span></div>
      {target.error && <p className="mt-1 break-words text-xs leading-5 text-slate-600 dark:text-slate-400">{target.error}</p>}
      <div className="mt-2 flex flex-wrap gap-3">
        {target.result && <a href={target.result.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 underline-offset-2 hover:underline dark:text-blue-400">Mở video<ExternalLink className="h-3 w-3" /></a>}
        {target.state === 'needs_review' && <a href={`https://www.youtube.com/channel/${target.channelId}`} target="_blank" rel="noreferrer" className="text-xs font-semibold text-blue-600 dark:text-blue-400">Mở kênh kiểm tra</a>}
        {(target.state === 'failed' || target.state === 'needs_review') && <button type="button" disabled={busy} onClick={() => onRetry(target)} className="inline-flex items-center gap-1 rounded-lg text-xs font-semibold text-blue-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 disabled:opacity-40 dark:text-blue-400"><RefreshCw className="h-3 w-3" />{target.state === 'needs_review' ? 'Đã kiểm tra, thử lại kênh này' : 'Thử lại kênh này'}</button>}
      </div>
    </li>)}</ul>
  </section>;
}
