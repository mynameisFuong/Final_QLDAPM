"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { DashboardShell } from "@/app/components/dashboard-shell";
import { TikTokIcon, VideoIcon, RefreshIcon } from "@/app/workspace/components/icons";
import type { TikTokAccount } from "@/lib/tiktok-account-store";
import { apiFetch, ApiError } from "@/lib/api-client";

type Creator = {
  creator_nickname: string; creator_username: string; privacy_level_options: string[];
  comment_disabled: boolean; duet_disabled: boolean; stitch_disabled: boolean;
  max_video_post_duration_sec: number;
};
type AccountChoice = { selected: boolean; loading: boolean; creator?: Creator; error?: string; privacy: string; comment: boolean; duet: boolean; stitch: boolean; commercialDisclosure: boolean; ownBrand: boolean; brandedContent: boolean; aigc: boolean };
type Job = { id: string; account?: { displayName: string; openId: string }; status: string; failReason?: string | null; bytesUploaded: number; fileSize: number; chunkSize: number; totalChunks: number; fileName: string; createdAt: string };

const privacyLabels: Record<string, string> = {
  PUBLIC_TO_EVERYONE: "Mọi người", MUTUAL_FOLLOW_FRIENDS: "Bạn bè", FOLLOWER_OF_CREATOR: "Người theo dõi", SELF_ONLY: "Chỉ mình tôi",
};
function errorText(value: unknown) {
  return value instanceof ApiError || value instanceof Error ? value.message : "Không thể kết nối TikTok.";
}

export function TikTokPostComposer({ accounts, loadError }: { accounts: TikTokAccount[]; loadError?: string }) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState("");
  const [duration, setDuration] = useState(0);
  const [title, setTitle] = useState("");
  const [choices, setChoices] = useState<Record<string, AccountChoice>>({});
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState("");
  const [jobs, setJobs] = useState<Job[]>([]);
  const [resumeFiles, setResumeFiles] = useState<Record<string, File>>({});
  const [search, setSearch] = useState("");

  useEffect(() => { void apiFetch<Job[]>("tiktok/posts").then(setJobs).catch(() => undefined); }, []);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  const selected = useMemo(() => accounts.filter((account) => choices[account.openId]?.selected), [accounts, choices]);
  const visible = useMemo(() => accounts.filter((account) => account.displayName.toLocaleLowerCase("vi").includes(search.toLocaleLowerCase("vi"))), [accounts, search]);

  function update(openId: string, patch: Partial<AccountChoice>) {
    setChoices((current) => ({ ...current, [openId]: { ...(current[openId] ?? { selected: false, loading: false, privacy: "", comment: false, duet: false, stitch: false, commercialDisclosure: false, ownBrand: false, brandedContent: false, aigc: false }), ...patch } }));
  }

  async function select(account: TikTokAccount, checked: boolean) {
    update(account.openId, { selected: checked });
    if (!checked) return;
    update(account.openId, { loading: true, error: undefined, creator: undefined, privacy: "" });
    try {
      const creator = await apiFetch<Creator>(`tiktok/accounts/${encodeURIComponent(account.openId)}/posting/creator-info`);
      update(account.openId, { creator, loading: false });
    } catch (caught) { update(account.openId, { loading: false, error: errorText(caught) }); }
  }

  const refreshJobs = useCallback(async () => {
    const current = await apiFetch<Job[]>("tiktok/posts");
    const pending = current.filter((job) => job.status === "PROCESSING_UPLOAD").slice(0, 5);
    if (pending.length) {
      await Promise.allSettled(pending.map((job) => apiFetch(`tiktok/posts/${job.id}/status`, { method: "POST" })));
    }
    setJobs(await apiFetch<Job[]>("tiktok/posts"));
  }, []);
  useEffect(() => {
    if (!jobs.some((job) => job.status === "PROCESSING_UPLOAD")) return;
    const timer = window.setInterval(() => { void refreshJobs().catch(() => undefined); }, 30_000);
    return () => window.clearInterval(timer);
  }, [jobs, refreshJobs]);

  async function uploadRemaining(job: Job, source: File, accountName: string) {
    if (job.bytesUploaded % job.chunkSize !== 0 && job.bytesUploaded !== job.fileSize)
      throw new Error("Tiến độ tải không khớp ranh giới phần video.");
    for (let index = job.bytesUploaded / job.chunkSize; index < job.totalChunks; index++) {
      const start = index * job.chunkSize;
      const end = index === job.totalChunks - 1 ? source.size : start + job.chunkSize;
      setProgress(`${accountName}: tải phần ${index + 1}/${job.totalChunks}...`);
      await apiFetch(`/api/tiktok/posting/jobs/${job.id}/chunks/${index}`, {
        method: "PUT", body: source.slice(start, end), headers: { "Content-Type": "application/octet-stream" },
      });
    }
  }

  async function resume(job: Job) {
    const source = resumeFiles[job.id];
    if (!source) { setError("Hãy chọn lại video gốc cho lần tải này."); return; }
    if (source.size !== job.fileSize || source.name.normalize("NFC") !== job.fileName.normalize("NFC")) {
      setError("Tệp đã chọn không khớp tên hoặc dung lượng của video đang tải. Hãy chọn đúng video gốc.");
      return;
    }
    setBusy(true); setError(null); setProgress(`Đang kiểm tra tiến độ của ${job.account?.displayName || "TikTok"}...`);
    try {
      const ready = await apiFetch<Job>(`tiktok/posts/${job.id}/resume`, { method: "POST" });
      if (ready.fileSize !== source.size || ready.fileName.normalize("NFC") !== source.name.normalize("NFC"))
        throw new Error("Thông tin video đã thay đổi. Không thể tiếp tục tải.");
      if (ready.status === "UPLOADING") await uploadRemaining(ready, source, job.account?.displayName || "TikTok");
      await refreshJobs();
      setProgress("Đã gửi phần còn lại tới TikTok. Đang chờ xử lý.");
    } catch (caught) { setError(errorText(caught)); await refreshJobs().catch(() => undefined); }
    finally { setBusy(false); }
  }

  async function publish() {
    if (!file || !duration || !selected.length || !title.trim() || !consent) return;
    setBusy(true); setError(null); setProgress("");
    const failures: string[] = [];
    for (const account of selected) {
      const choice = choices[account.openId];
      if (!choice?.creator || !choice.privacy) { failures.push(`${account.displayName}: chưa chọn quyền riêng tư`); continue; }
      try {
        setProgress(`Đang chuẩn bị ${account.displayName}...`);
        const job = await apiFetch<Job>("tiktok/posts", {
          method: "POST",
          body: JSON.stringify({
            openId: account.openId, fileName: file.name, fileSize: file.size, mimeType: file.type || "video/mp4", durationSec: duration,
            title: title.trim(), privacyLevel: choice.privacy, allowComment: choice.comment,
            allowDuet: choice.duet, allowStitch: choice.stitch,
            brandOrganic: choice.commercialDisclosure && choice.ownBrand,
            brandContent: choice.commercialDisclosure && choice.brandedContent,
            isAigc: choice.aigc, consent: true,
          }),
        });
        await uploadRemaining(job, file, account.displayName);
      } catch (caught) { failures.push(`${account.displayName}: ${errorText(caught)}`); }
      await refreshJobs().catch(() => undefined);
    }
    setBusy(false);
    setProgress(failures.length ? `Hoàn tất với ${failures.length} kênh gặp lỗi.` : "Đã gửi video tới TikTok. Đang chờ xử lý và kiểm duyệt.");
    if (failures.length) setError(failures.join("\n"));
  }

  return <DashboardShell platform="tiktok" activeItem="tiktok-posts" searchValue={search} onSearchChange={setSearch} searchPlaceholder="Tìm kênh TikTok..." mobileTitle="Đăng video TikTok">
    <main className="mx-auto w-full max-w-[1300px] px-4 py-6 sm:px-6 lg:px-7">
      <nav className="mb-2 text-xs text-slate-500"><Link href="/workspace/tiktok" className="hover:text-blue-600">TikTok</Link> / Đăng video</nav>
      <h1 className="text-3xl font-bold tracking-tight text-slate-900 dark:text-white">Đăng video TikTok</h1>
      <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Chọn kênh, xem trước video và xác nhận từng bài đăng. TikTok sẽ xử lý video sau khi tải lên.</p>
      {loadError && <div role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/20 dark:text-rose-300">
        {loadError} <Link href="/workspace/tiktok" className="font-semibold underline">Kiểm tra kết nối TikTok</Link>
      </div>}
      <div className="mt-6 grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(360px,1fr)]">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="text-lg font-semibold dark:text-white">Nội dung video</h2>
          <label className="mt-4 flex min-h-40 cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-blue-200 bg-blue-50/50 p-5 text-center text-sm text-slate-600 hover:bg-blue-50 dark:border-blue-900 dark:bg-blue-950/20 dark:text-slate-300 dark:hover:bg-blue-950/40">
            <VideoIcon className="mb-2 h-8 w-8 text-blue-600" />
            <span>{file ? `${file.name} · ${(file.size / 1_000_000).toFixed(1)} MB` : "Chọn video MP4 từ máy (tối đa 1 GB)"}</span>
            <input type="file" accept="video/mp4,.mp4" className="sr-only" onChange={(event) => { const picked = event.target.files?.[0] || null; setFile(picked); setDuration(0); setPreview(picked ? URL.createObjectURL(picked) : ""); }} />
          </label>
          {preview && <video className="mt-4 max-h-80 w-full rounded-xl bg-black" src={preview} controls onLoadedMetadata={(event) => setDuration(event.currentTarget.duration)} />}
          <label className="mt-4 block text-sm font-medium dark:text-slate-200">Chú thích / hashtag
            <textarea value={title} onChange={(event) => setTitle(event.target.value)} maxLength={2200} rows={4} className="mt-2 w-full rounded-xl border border-slate-200 bg-transparent p-3 text-sm outline-none focus:border-blue-500 dark:border-slate-700" placeholder="Viết nội dung để đăng..." />
          </label>
          <span className="text-xs text-slate-500">{title.length}/2200 ký tự · {duration ? Math.ceil(duration) : "—"} giây</span>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="text-lg font-semibold dark:text-white">Kênh nhận video</h2>
          <p className="mt-1 text-sm text-slate-500">Mỗi kênh cần cấp quyền <code>video.publish</code> và chọn riêng quyền xem bài đăng.</p>
          <div className="mt-4 max-h-[620px] space-y-3 overflow-y-auto">
            {visible.map((account) => {
              const choice = choices[account.openId];
              const canPost = account.scopes.includes("video.publish");
              return <div key={account.openId} className="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
                <label className="flex items-center gap-3 font-semibold text-slate-800 dark:text-white">
                  <input type="checkbox" checked={Boolean(choice?.selected)} disabled={!canPost || busy} onChange={(event) => void select(account, event.target.checked)} className="h-4 w-4 accent-blue-600" />
                  <TikTokIcon className="h-5 w-5" />{account.displayName}
                </label>
                {!canPost && <p className="mt-2 text-xs text-amber-600">{account.connectionType === "PUBLIC_CRAWL" ? "Kênh kết nối bằng URL chỉ có quyền đọc dữ liệu công khai và không thể đăng video." : <>Chưa có quyền video.publish. Bật Content Posting API rồi <Link href="/api/tiktok/oauth/start" className="underline">kết nối lại</Link> bằng kênh này.</>}</p>}
                {choice?.loading && <p className="mt-2 text-xs text-slate-500">Đang đọc quyền đăng của kênh...</p>}
                {choice?.error && <p className="mt-2 text-xs text-red-600">{choice.error}</p>}
                {choice?.selected && choice.creator && <div className="mt-3 space-y-3 border-t border-slate-100 pt-3 text-sm dark:border-slate-800">
                  <p className="text-xs text-slate-500">TikTok: @{choice.creator.creator_username} · tối đa {choice.creator.max_video_post_duration_sec} giây</p>
                  {choice.creator.privacy_level_options.includes("PUBLIC_TO_EVERYONE") && <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">Kênh này hiện là tài khoản công khai. Ứng dụng Sandbox/chưa kiểm duyệt chỉ có thể đăng lên tài khoản TikTok riêng tư, kể cả khi video được chọn “Chỉ mình tôi”. Hãy chuyển tài khoản sang Riêng tư trong TikTok rồi chọn lại kênh này để cập nhật quyền đăng.</p>}
                  <label className="block text-xs font-medium">Ai có thể xem?
                    <select value={choice.privacy} onChange={(event) => update(account.openId, { privacy: event.target.value, ...(!["PUBLIC_TO_EVERYONE", "MUTUAL_FOLLOW_FRIENDS"].includes(event.target.value) ? { brandedContent: false } : {}) })} className="mt-1 w-full rounded-lg border border-slate-200 bg-white p-2 dark:border-slate-700 dark:bg-slate-900">
                      <option value="">Chọn quyền riêng tư</option>
                      {choice.creator.privacy_level_options.map((value) => <option key={value} value={value}>{privacyLabels[value] || value}</option>)}
                    </select>
                  </label>
                  <div className="flex flex-wrap gap-3 text-xs">
                    <label className={choice.creator.comment_disabled ? "opacity-40" : ""}><input type="checkbox" checked={choice.comment} disabled={choice.creator.comment_disabled} onChange={(event) => update(account.openId, { comment: event.target.checked })} /> Cho bình luận</label>
                    <label className={choice.creator.duet_disabled ? "opacity-40" : ""}><input type="checkbox" checked={choice.duet} disabled={choice.creator.duet_disabled} onChange={(event) => update(account.openId, { duet: event.target.checked })} /> Cho Duet</label>
                    <label className={choice.creator.stitch_disabled ? "opacity-40" : ""}><input type="checkbox" checked={choice.stitch} disabled={choice.creator.stitch_disabled} onChange={(event) => update(account.openId, { stitch: event.target.checked })} /> Cho Stitch</label>
                  </div>
                  <div className="space-y-2 rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-700">
                    <label className="flex items-center gap-2"><input type="checkbox" checked={choice.commercialDisclosure} onChange={(event) => update(account.openId, { commercialDisclosure: event.target.checked, ...(!event.target.checked ? { ownBrand: false, brandedContent: false } : {}) })} /> Nội dung này quảng bá thương hiệu, sản phẩm hoặc dịch vụ</label>
                    {choice.commercialDisclosure && <div className="ml-5 space-y-2">
                      <label className="flex items-center gap-2"><input type="checkbox" checked={choice.ownBrand} onChange={(event) => update(account.openId, { ownBrand: event.target.checked })} /> Thương hiệu của tôi</label>
                      <label className="flex items-center gap-2"><input type="checkbox" checked={choice.brandedContent} disabled={!choice.privacy || !["PUBLIC_TO_EVERYONE", "MUTUAL_FOLLOW_FRIENDS"].includes(choice.privacy)} onChange={(event) => update(account.openId, { brandedContent: event.target.checked })} /> Hợp tác quảng bá thương hiệu khác</label>
                      {choice.brandedContent && <p className="text-slate-500">TikTok sẽ gắn nhãn “Paid partnership”.</p>}
                      {choice.ownBrand && !choice.brandedContent && <p className="text-slate-500">TikTok sẽ gắn nhãn “Promotional content”.</p>}
                      {!choice.privacy && <p className="text-amber-600">Chọn quyền riêng tư trước khi chọn nội dung hợp tác thương hiệu.</p>}
                      {choice.privacy === "SELF_ONLY" && <p className="text-amber-600">Nội dung hợp tác thương hiệu không thể đặt “Chỉ mình tôi”.</p>}
                    </div>}
                    <label className="flex items-center gap-2"><input type="checkbox" checked={choice.aigc} onChange={(event) => update(account.openId, { aigc: event.target.checked })} /> Video này có nội dung do AI tạo</label>
                  </div>
                </div>}
              </div>;
            })}
          </div>
        </section>
      </div>
      <div className="mt-5 rounded-2xl border border-blue-200 bg-blue-50 p-5 dark:border-blue-900 dark:bg-blue-950/20">
        <label className="flex items-start gap-3 text-sm text-slate-700 dark:text-slate-200"><input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} className="mt-1 accent-blue-600" /><span>Tôi đã xem trước nội dung, chọn quyền đăng cho từng kênh và đồng ý gửi video này tới TikTok. Khi đăng, tôi đồng ý với <a href="https://www.tiktok.com/legal/page/global/music-usage-confirmation/en" target="_blank" rel="noopener noreferrer" className="text-blue-600 underline">Xác nhận sử dụng âm nhạc của TikTok</a>{selected.some((account) => choices[account.openId]?.brandedContent) && <> và <a href="https://www.tiktok.com/legal/page/global/bc-policy/en" target="_blank" rel="noopener noreferrer" className="text-blue-600 underline">Chính sách nội dung hợp tác thương hiệu</a></>}.</span></label>
        <div className="mt-4 flex flex-wrap items-center gap-3"><button type="button" disabled={busy || !file || !duration || !title.trim() || !selected.length || !consent || selected.some((account) => !choices[account.openId]?.creator || !choices[account.openId]?.privacy || duration > choices[account.openId].creator!.max_video_post_duration_sec || (choices[account.openId].commercialDisclosure && !choices[account.openId].ownBrand && !choices[account.openId].brandedContent) || (choices[account.openId].brandedContent && !["PUBLIC_TO_EVERYONE", "MUTUAL_FOLLOW_FRIENDS"].includes(choices[account.openId].privacy)))} onClick={() => void publish()} className="rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">{busy ? "Đang gửi..." : `Đăng lên ${selected.length} kênh`}</button><span role="status" className="text-sm text-slate-600 dark:text-slate-300">{progress}</span></div>
        {error && <p role="alert" className="mt-3 whitespace-pre-line text-sm text-red-600">{error}</p>}
        <p className="mt-3 text-xs text-slate-500">Khi ứng dụng TikTok chưa qua kiểm duyệt, tài khoản nhận bài đăng phải ở chế độ Riêng tư và video phải chọn “Chỉ mình tôi”. Video có thể cần vài phút để xử lý.</p>
      </div>
      <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between"><h2 className="text-lg font-semibold dark:text-white">Lịch sử đăng gần đây</h2><button type="button" onClick={() => void refreshJobs().catch((caught) => setError(errorText(caught)))} className="inline-flex items-center gap-2 text-sm text-blue-600"><RefreshIcon className="h-4 w-4" />Cập nhật trạng thái</button></div>
        <div className="mt-3 space-y-2">{jobs.length ? jobs.map((job) => <div key={job.id} className="rounded-lg border border-slate-100 p-3 text-sm dark:border-slate-800"><div className="flex flex-wrap justify-between gap-2"><span className="min-w-0 break-all"><strong>{job.account?.displayName || "TikTok"}</strong> · {job.fileName}</span><span>{job.status === "UPLOADING" ? `Đã tải ${Math.round(job.bytesUploaded / job.fileSize * 100)}%` : job.status === "PUBLISH_COMPLETE" ? "Đã đăng" : job.status === "FAILED" ? `Lỗi: ${job.failReason || "Không rõ"}` : "TikTok đang xử lý"}</span></div>{job.status === "UPLOADING" && <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-3 dark:border-slate-800"><label className="cursor-pointer rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 dark:border-slate-600 dark:text-slate-200">{resumeFiles[job.id] ? resumeFiles[job.id].name : "Chọn lại video gốc"}<input type="file" accept="video/mp4,.mp4" className="sr-only" disabled={busy} onChange={(event) => { const picked = event.target.files?.[0]; if (picked) setResumeFiles((current) => ({ ...current, [job.id]: picked })); }} /></label><button type="button" disabled={busy || !resumeFiles[job.id]} onClick={() => void resume(job)} className="rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">Tiếp tục tải</button><span className="text-xs text-slate-500">Chỉ gửi phần video còn thiếu; không tạo bài đăng mới.</span></div>}</div>) : <p className="text-sm text-slate-500">Chưa có video nào được gửi.</p>}</div>
      </section>
    </main>
  </DashboardShell>;
}
