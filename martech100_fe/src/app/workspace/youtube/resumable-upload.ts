import { getToken } from "@/lib/auth-token-store";

export const MAX_VIDEO_BYTES = 1024 * 1024 * 1024;
type Fields = { title: string; description: string; privacyStatus: string; madeForKids: string; uploadKind: string };
type Result = { url: string; privacyStatus: string };
export type UploadTargetResult = { channelId: string; state: 'pending' | 'uploading' | 'completed' | 'failed' | 'needs_review'; sent: number; result?: Result; error?: string };
type Status = { state: 'receiving' | 'uploading' | 'completed' | 'failed'; offset: number; size: number; sent: number; result?: Result; error?: string; targets: UploadTargetResult[] };
export type PendingUpload = { file: File; signature: string; endpoint: string; chunkBytes: number };
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function authHeaders(): HeadersInit {
  const token = getToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function request<T>(url: string, init: RequestInit = {}): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(url, {
        ...init,
        headers: { ...authHeaders(), ...init.headers },
        signal: AbortSignal.timeout(120000),
      });
      const body = await response.json();
      if (!response.ok) {
        if ((response.status >= 500 || response.status === 429) && attempt < 3) { await delay(1000 * 2 ** attempt); continue; }
        throw new Error(body.message ?? 'Upload video thất bại.');
      }
      return body as T;
    } catch (error) {
      if (error instanceof Error && (error.name === 'TypeError' || error.name === 'TimeoutError') && attempt < 3) { await delay(1000 * 2 ** attempt); continue; }
      throw error;
    }
  }
}

/** Retain the session in the open dialog so retries query status instead of creating duplicates. */
export async function uploadInChunks(file: File, channelId: string, fields: Fields, pending: { current: PendingUpload | null }, onProgress: (percent: number, label: string) => void, channelIds?: string[], onTargets?: (targets: UploadTargetResult[]) => void): Promise<Status> {
  const base = `/api/youtube/channels/${encodeURIComponent(channelId)}/upload-sessions`;
  const signature = JSON.stringify({ channelId, fields, channelIds });
  if (pending.current && (pending.current.file !== file || pending.current.signature !== signature)) {
    const status = await request<Status>(pending.current.endpoint);
    if (status.state === 'uploading') throw new Error('Video trước đang được gửi lên YouTube. Hãy giữ thông tin cũ để xem kết quả.');
    await request(pending.current.endpoint, { method: 'DELETE' });
    pending.current = null;
  }
  if (!pending.current) {
    // Do not automatically retry session creation: a lost response must not create duplicate jobs.
    const response = await fetch(base, { method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeaders() }, body: JSON.stringify({ ...fields, size: file.size, name: file.name, channelIds }), signal: AbortSignal.timeout(30000) });
    const session = await response.json();
    if (!response.ok) throw new Error(session.message ?? 'Không tạo được phiên upload.');
    pending.current = { file, signature, endpoint: `${base}/${encodeURIComponent(session.id)}`, chunkBytes: session.chunkBytes };
  }
  const session = pending.current;
  let status = await request<Status>(session.endpoint);
  if (status.state === 'receiving') {
    let offset = status.offset;
    while (offset < file.size) {
      onProgress(Math.floor(offset / file.size * 50), 'Đang tải video lên máy chủ');
      const form = new FormData();
      form.set('offset', String(offset));
      form.set('file', file.slice(offset, Math.min(offset + session.chunkBytes, file.size)), 'chunk.mp4');
      const result = await request<{ offset: number }>(session.endpoint, { method: 'POST', body: form });
      if (result.offset <= offset || result.offset > file.size) throw new Error('Vị trí upload không hợp lệ.');
      offset = result.offset;
    }
    status = await request<Status>(`${session.endpoint}?action=complete`, { method: 'POST' });
  }
  return await waitForUpload(status, session.endpoint, pending, onProgress, onTargets);
}

async function waitForUpload(initial: Status, endpoint: string, pending: { current: PendingUpload | null }, onProgress: (percent: number, label: string) => void, onTargets?: (targets: UploadTargetResult[]) => void): Promise<Status> {
  let status = initial;
  onTargets?.(status.targets);
  while (status.state === 'uploading') {
    const total = status.targets.length * status.size;
    const sent = status.targets.reduce((sum, target) => sum + (target.state === 'completed' ? status.size : target.sent), 0);
    onProgress(Math.min(99, 50 + Math.floor(sent / total * 50)), 'Đang đăng video lên các kênh YouTube');
    await delay(1500);
    status = await request<Status>(endpoint);
    onTargets?.(status.targets);
  }
  if (status.state === 'completed') {
    onProgress(100, 'Đã upload thành công');
    pending.current = null;
  }
  return status;
}

export async function retryUploadTarget(channelId: string, reviewed: boolean, pending: { current: PendingUpload | null }, onProgress: (percent: number, label: string) => void, onTargets: (targets: UploadTargetResult[]) => void) {
  if (!pending.current) throw new Error('Phiên upload đã hết hạn.');
  const endpoint = pending.current.endpoint;
  const status = await request<Status>(`${endpoint}?action=retry`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ channelId, reviewed }) });
  return waitForUpload(status, endpoint, pending, onProgress, onTargets);
}
