"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { TikTokPageHeader, formatTikTokError } from "../workspace-ui";
import { useUrlFilterState, textFilterCodec } from "@/lib/use-url-filter-state";
import { useCallback, useEffect, useMemo, useState } from "react";
import { DashboardShell } from "@/app/components/dashboard-shell";
import { WorkspaceConnectEmptyState } from "@/app/components/ui-primitives";
import {
  TikTokIcon,
  VideoIcon,
  RefreshIcon,
} from "@/app/workspace/components/icons";
import type { TikTokAccount } from "@/lib/tiktok-account-store";
import { apiFetch, ApiError } from "@/lib/api-client";

type Creator = {
  creator_nickname: string;
  creator_username: string;
  privacy_level_options: string[];
  comment_disabled: boolean;
  duet_disabled: boolean;
  stitch_disabled: boolean;
  max_video_post_duration_sec: number;
};
type AccountChoice = {
  selected: boolean;
  loading: boolean;
  creator?: Creator;
  error?: string;
  privacy: string;
  comment: boolean;
  duet: boolean;
  stitch: boolean;
  commercialDisclosure: boolean;
  ownBrand: boolean;
  brandedContent: boolean;
  aigc: boolean;
};
type Job = {
  id: string;
  account?: { displayName: string; openId: string };
  status: string;
  failReason?: string | null;
  bytesUploaded: number;
  fileSize: number;
  chunkSize: number;
  totalChunks: number;
  fileName: string;
  title?: string;
  createdAt: string;
};

const privacyLabels: Record<string, string> = {
  PUBLIC_TO_EVERYONE: "privacyPublic",
  MUTUAL_FOLLOW_FRIENDS: "privacyMutualFollow",
  FOLLOWER_OF_CREATOR: "privacyFollower",
  SELF_ONLY: "privacySelfOnly",
};
function errorText(value: unknown, fallback: string) {
  return value instanceof ApiError || value instanceof Error
    ? value.message
    : fallback;
}

export function TikTokPostComposer({
  accounts,
  loadError,
}: {
  accounts: TikTokAccount[];
  loadError?: string;
}) {
  const t = useTranslations("workspaceTiktok.unified");
  const pc = useTranslations("workspaceTiktok.postComposer");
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
  const [search, setSearch] = useUrlFilterState("q", "", textFilterCodec);

  useEffect(() => {
    void apiFetch<Job[]>("tiktok/posts")
      .then(setJobs)
      .catch(() => undefined);
  }, []);
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview);
    },
    [preview],
  );

  const selected = useMemo(
    () => accounts.filter((account) => choices[account.openId]?.selected),
    [accounts, choices],
  );
  const visible = useMemo(
    () =>
      accounts.filter((account) =>
        account.displayName
          .toLocaleLowerCase("vi")
          .includes(search.toLocaleLowerCase("vi")),
      ),
    [accounts, search],
  );

  function update(openId: string, patch: Partial<AccountChoice>) {
    setChoices((current) => ({
      ...current,
      [openId]: {
        ...(current[openId] ?? {
          selected: false,
          loading: false,
          privacy: "",
          comment: false,
          duet: false,
          stitch: false,
          commercialDisclosure: false,
          ownBrand: false,
          brandedContent: false,
          aigc: false,
        }),
        ...patch,
      },
    }));
  }

  async function select(account: TikTokAccount, checked: boolean) {
    update(account.openId, { selected: checked });
    if (!checked) return;
    update(account.openId, {
      loading: true,
      error: undefined,
      creator: undefined,
      privacy: "",
    });
    try {
      const creator = await apiFetch<Creator>(
        `tiktok/accounts/${encodeURIComponent(account.openId)}/posting/creator-info`,
      );
      update(account.openId, { creator, loading: false });
    } catch (caught) {
      update(account.openId, {
        loading: false,
        error: errorText(caught, pc("connectError")),
      });
    }
  }

  const refreshJobs = useCallback(async () => {
    const current = await apiFetch<Job[]>("tiktok/posts");
    const pending = current
      .filter((job) => job.status === "PROCESSING_UPLOAD")
      .slice(0, 5);
    if (pending.length) {
      await Promise.allSettled(
        pending.map((job) =>
          apiFetch(`tiktok/posts/${job.id}/status`, { method: "POST" }),
        ),
      );
    }
    setJobs(await apiFetch<Job[]>("tiktok/posts"));
  }, []);
  useEffect(() => {
    if (!jobs.some((job) => job.status === "PROCESSING_UPLOAD")) return;
    const timer = window.setInterval(() => {
      void refreshJobs().catch(() => undefined);
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [jobs, refreshJobs]);

  function chooseFile(picked: File | null) {
    if (
      picked &&
      (!/\.mp4$/i.test(picked.name) ||
        (picked.type && picked.type !== "video/mp4") ||
        picked.size > 1_000_000_000 ||
        picked.size === 0)
    ) {
      setFile(null);
      setDuration(0);
      setPreview("");
      setConsent(false);
      setError(t("fileInvalid"));
      return;
    }
    setError(null);
    setFile(picked);
    setDuration(0);
    setConsent(false);
    setPreview(picked ? URL.createObjectURL(picked) : "");
  }

  async function uploadRemaining(job: Job, source: File, accountName: string) {
    if (
      job.bytesUploaded % job.chunkSize !== 0 &&
      job.bytesUploaded !== job.fileSize
    )
      throw new Error(pc("chunkMismatchError"));
    for (
      let index = job.bytesUploaded / job.chunkSize;
      index < job.totalChunks;
      index++
    ) {
      const start = index * job.chunkSize;
      const end =
        index === job.totalChunks - 1 ? source.size : start + job.chunkSize;
      setProgress(
        pc("uploadingChunk", {
          name: accountName,
          current: index + 1,
          total: job.totalChunks,
        }),
      );
      await apiFetch(`/api/tiktok/posting/jobs/${job.id}/chunks/${index}`, {
        method: "PUT",
        body: source.slice(start, end),
        headers: { "Content-Type": "application/octet-stream" },
      });
    }
  }

  async function resume(job: Job) {
    const source = resumeFiles[job.id];
    if (!source) {
      setError(pc("resumeMismatchPrompt"));
      return;
    }
    if (
      source.size !== job.fileSize ||
      source.name.normalize("NFC") !== job.fileName.normalize("NFC")
    ) {
      setError(pc("resumeMismatchError"));
      return;
    }
    setBusy(true);
    setError(null);
    setProgress(
      pc("checkingProgress", { name: job.account?.displayName || "TikTok" }),
    );
    try {
      const ready = await apiFetch<Job>(`tiktok/posts/${job.id}/resume`, {
        method: "POST",
      });
      if (
        ready.fileSize !== source.size ||
        ready.fileName.normalize("NFC") !== source.name.normalize("NFC")
      )
        throw new Error(pc("videoChangedError"));
      if (ready.status === "UPLOADING")
        await uploadRemaining(
          ready,
          source,
          job.account?.displayName || "TikTok",
        );
      await refreshJobs();
      setProgress(pc("resumeSuccess"));
    } catch (caught) {
      setError(errorText(caught, pc("connectError")));
      await refreshJobs().catch(() => undefined);
    } finally {
      setBusy(false);
    }
  }

  async function retry(job: Job) {
    if (busy) return;
    const target = accounts.find(
      (account) =>
        account.openId === job.account?.openId &&
        account.connectionType === "OAUTH" &&
        account.scopes.includes("video.publish"),
    );
    if (!target) {
      setError(pc("retryAccountUnavailable"));
      return;
    }
    // Failed provider jobs cannot resume. Prepare a new post only for this
    // account; current privacy and disclosure options must be confirmed again.
    setChoices({});
    setSearch("");
    setTitle(job.title ?? "");
    setConsent(false);
    setError(null);
    if (!file || file.name !== job.fileName || file.size !== job.fileSize)
      chooseFile(null);
    setProgress(pc("retryReady", { name: target.displayName }));
    await select(target, true);
    document
      .getElementById("tiktok-publish-content")
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function publish() {
    if (!file || !duration || !selected.length || !title.trim() || !consent)
      return;
    setBusy(true);
    setError(null);
    setProgress("");
    const failures: string[] = [];
    for (const account of selected) {
      const choice = choices[account.openId];
      if (!choice?.creator || !choice.privacy) {
        failures.push(pc("privacyNotChosen", { name: account.displayName }));
        continue;
      }
      try {
        setProgress(pc("preparingAccount", { name: account.displayName }));
        const job = await apiFetch<Job>("tiktok/posts", {
          method: "POST",
          body: JSON.stringify({
            openId: account.openId,
            fileName: file.name,
            fileSize: file.size,
            mimeType: file.type || "video/mp4",
            durationSec: duration,
            title: title.trim(),
            privacyLevel: choice.privacy,
            allowComment: choice.comment,
            allowDuet: choice.duet,
            allowStitch: choice.stitch,
            brandOrganic: choice.commercialDisclosure && choice.ownBrand,
            brandContent: choice.commercialDisclosure && choice.brandedContent,
            isAigc: choice.aigc,
            consent: true,
          }),
        });
        await uploadRemaining(job, file, account.displayName);
      } catch (caught) {
        failures.push(
          `${account.displayName}: ${errorText(caught, pc("connectError"))}`,
        );
      }
      await refreshJobs().catch(() => undefined);
    }
    setBusy(false);
    setProgress(
      failures.length
        ? pc("publishPartialFailure", { count: failures.length })
        : pc("publishSuccess"),
    );
    if (failures.length) setError(failures.join("\n"));
  }

  return (
    <DashboardShell
      platform="tiktok"
      activeItem="tiktok-posts"
      searchValue={search}
      onSearchChange={setSearch}
      searchPlaceholder={pc("searchPlaceholder")}
      mobileTitle={pc("title")}
    >
      <main className="mx-auto w-full max-w-[1500px] px-4 py-6 sm:px-6 lg:px-7">
        <TikTokPageHeader page="posts" />
        {loadError && (
          <div
            role="alert"
            className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/20 dark:text-rose-300"
          >
            <span className="min-w-0 flex-1">{formatTikTokError(loadError)}</span>
            <Link
              href="/platforms/connections?platform=tiktok&manage=tiktok"
              className="inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-lg border border-rose-300 bg-white px-3 text-xs font-semibold text-rose-800 transition hover:bg-rose-100 dark:border-rose-700 dark:bg-rose-950/50 dark:text-rose-100"
            >
              Kiểm tra kết nối →
            </Link>
          </div>
        )}
        <div className="mt-6 grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(360px,1fr)]">
          <section
            id="tiktok-publish-content"
            className="rounded-2xl border border-app-border bg-app-surface p-5 shadow-[0_2px_10px_rgba(15,23,42,0.03)]"
          >
            <h2 className="flex items-center gap-2 text-base font-bold text-app-ink">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-app-primary-soft text-xs font-bold text-app-primary-ink">1</span>
              {pc("contentSectionTitle")}
            </h2>
            <label
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault();
                if (!busy) chooseFile(event.dataTransfer.files[0] ?? null);
              }}
              className="mt-4 flex min-h-40 cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-blue-200 bg-blue-50/50 p-5 text-center text-sm text-slate-600 hover:bg-blue-50 dark:border-blue-900 dark:bg-blue-950/20 dark:text-slate-300 dark:hover:bg-blue-950/40"
            >
              <VideoIcon className="mb-2 h-8 w-8 text-blue-600" />
              <span>
                {file
                  ? `${file.name} · ${(file.size / 1_000_000).toFixed(1)} MB`
                  : t("fileDrop")}
              </span>
              <input
                type="file"
                accept="video/mp4,.mp4"
                className="sr-only"
                disabled={busy}
                onChange={(event) =>
                  chooseFile(event.target.files?.[0] ?? null)
                }
              />
            </label>
            {preview && (
              <video
                className="mt-4 max-h-80 w-full rounded-xl bg-black"
                src={preview}
                controls
                onError={() => {
                  setDuration(0);
                  setError(t("durationInvalid"));
                }}
                onLoadedMetadata={(event) => {
                  const seconds = event.currentTarget.duration;
                  if (Number.isFinite(seconds) && seconds > 0)
                    setDuration(seconds);
                  else {
                    setDuration(0);
                    setError(t("durationInvalid"));
                  }
                }}
              />
            )}
            <label className="mt-4 block text-sm font-medium dark:text-slate-200">
              {pc("captionLabel")}
              <textarea
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                maxLength={2200}
                rows={4}
                className="mt-2 w-full rounded-xl border border-slate-200 bg-transparent p-3 text-sm outline-none focus:border-blue-500 dark:border-slate-700"
                placeholder={pc("captionPlaceholder")}
              />
            </label>
            <span className="text-xs text-slate-500">
              {pc("charAndSeconds", {
                chars: title.length,
                seconds: duration ? Math.ceil(duration) : pc("unknownSeconds"),
              })}
            </span>
          </section>

          <section className="rounded-2xl border border-app-border bg-app-surface p-5 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
            <h2 className="flex items-center gap-2 text-base font-bold text-app-ink">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-app-primary-soft text-xs font-bold text-app-primary-ink">2</span>
              {pc("channelsSectionTitle")}
            </h2>
            <p className="mt-1 text-sm text-app-ink-muted">
              {pc.rich("channelsSectionDescription", {
                code: (chunks) => <code>{chunks}</code>,
              })}
            </p>
            <div className="mt-4 max-h-[620px] space-y-3 overflow-y-auto">
              {!accounts.length && !loadError && (
                <WorkspaceConnectEmptyState
                  platform="tiktok"
                  title="Chưa kết nối tài khoản TikTok"
                  description="Hãy kết nối ít nhất một tài khoản TikTok có quyền đăng video trước khi xuất bản."
                  ctaLabel="Kết nối TikTok"
                />
              )}
              {visible.map((account) => {
                const choice = choices[account.openId];
                const canPost = account.scopes.includes("video.publish");
                return (
                  <div
                    key={account.openId}
                    className="rounded-xl border border-slate-200 p-4 dark:border-slate-700"
                  >
                    <label className="flex items-center gap-3 font-semibold text-slate-800 dark:text-white">
                      <input
                        type="checkbox"
                        checked={Boolean(choice?.selected)}
                        disabled={!canPost || busy}
                        onChange={(event) =>
                          void select(account, event.target.checked)
                        }
                        className="h-4 w-4 accent-blue-600"
                      />
                      <TikTokIcon className="h-5 w-5" />
                      {account.displayName}
                    </label>
                    {!canPost && (
                      <p className="mt-2 text-xs text-amber-600">
                        {account.connectionType === "PUBLIC_CRAWL" ? (
                          pc("publicCrawlNoPublish")
                        ) : (
                          <>
                            {pc("noPublishScopePrefix")}{" "}
                            <Link
                              href="/platforms/connections?platform=tiktok&manage=tiktok"
                              className="underline"
                            >
                              {pc("reconnectLink")}
                            </Link>{" "}
                            {pc("noPublishScopeSuffix")}
                          </>
                        )}
                      </p>
                    )}
                    {choice?.loading && (
                      <p className="mt-2 text-xs text-slate-500">
                        {pc("loadingCreatorInfo")}
                      </p>
                    )}
                    {choice?.error && (
                      <p className="mt-2 text-xs text-red-600">
                        {choice.error}
                      </p>
                    )}
                    {choice?.selected && choice.creator && (
                      <div className="mt-3 space-y-3 border-t border-slate-100 pt-3 text-sm dark:border-slate-800">
                        <p className="text-xs text-slate-500">
                          {pc("creatorInfo", {
                            username: choice.creator.creator_username,
                            maxDuration:
                              choice.creator.max_video_post_duration_sec,
                          })}
                        </p>
                        {choice.creator.privacy_level_options.includes(
                          "PUBLIC_TO_EVERYONE",
                        ) && (
                          <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
                            {pc("publicAccountWarning")}
                          </p>
                        )}
                        <label className="block text-xs font-medium">
                          {pc("privacyLabel")}
                          <select
                            value={choice.privacy}
                            onChange={(event) =>
                              update(account.openId, {
                                privacy: event.target.value,
                                ...(![
                                  "PUBLIC_TO_EVERYONE",
                                  "MUTUAL_FOLLOW_FRIENDS",
                                ].includes(event.target.value)
                                  ? { brandedContent: false }
                                  : {}),
                              })
                            }
                            className="mt-1 w-full rounded-lg border border-slate-200 bg-white p-2 dark:border-slate-700 dark:bg-[#111F35]"
                          >
                            <option value="">{pc("choosePrivacy")}</option>
                            {choice.creator.privacy_level_options.map(
                              (value) => (
                                <option key={value} value={value}>
                                  {privacyLabels[value]
                                    ? pc(privacyLabels[value])
                                    : value}
                                </option>
                              ),
                            )}
                          </select>
                        </label>
                        <div className="flex flex-wrap gap-3 text-xs">
                          <label
                            className={
                              choice.creator.comment_disabled
                                ? "opacity-40"
                                : ""
                            }
                          >
                            <input
                              type="checkbox"
                              checked={choice.comment}
                              disabled={choice.creator.comment_disabled}
                              onChange={(event) =>
                                update(account.openId, {
                                  comment: event.target.checked,
                                })
                              }
                            />{" "}
                            {pc("allowComment")}
                          </label>
                          <label
                            className={
                              choice.creator.duet_disabled ? "opacity-40" : ""
                            }
                          >
                            <input
                              type="checkbox"
                              checked={choice.duet}
                              disabled={choice.creator.duet_disabled}
                              onChange={(event) =>
                                update(account.openId, {
                                  duet: event.target.checked,
                                })
                              }
                            />{" "}
                            {pc("allowDuet")}
                          </label>
                          <label
                            className={
                              choice.creator.stitch_disabled ? "opacity-40" : ""
                            }
                          >
                            <input
                              type="checkbox"
                              checked={choice.stitch}
                              disabled={choice.creator.stitch_disabled}
                              onChange={(event) =>
                                update(account.openId, {
                                  stitch: event.target.checked,
                                })
                              }
                            />{" "}
                            {pc("allowStitch")}
                          </label>
                        </div>
                        <div className="space-y-2 rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-700">
                          <label className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={choice.commercialDisclosure}
                              onChange={(event) =>
                                update(account.openId, {
                                  commercialDisclosure: event.target.checked,
                                  ...(!event.target.checked
                                    ? { ownBrand: false, brandedContent: false }
                                    : {}),
                                })
                              }
                            />{" "}
                            {pc("commercialDisclosure")}
                          </label>
                          {choice.commercialDisclosure && (
                            <div className="ml-5 space-y-2">
                              <label className="flex items-center gap-2">
                                <input
                                  type="checkbox"
                                  checked={choice.ownBrand}
                                  onChange={(event) =>
                                    update(account.openId, {
                                      ownBrand: event.target.checked,
                                    })
                                  }
                                />{" "}
                                {pc("ownBrand")}
                              </label>
                              <label className="flex items-center gap-2">
                                <input
                                  type="checkbox"
                                  checked={choice.brandedContent}
                                  disabled={
                                    !choice.privacy ||
                                    ![
                                      "PUBLIC_TO_EVERYONE",
                                      "MUTUAL_FOLLOW_FRIENDS",
                                    ].includes(choice.privacy)
                                  }
                                  onChange={(event) =>
                                    update(account.openId, {
                                      brandedContent: event.target.checked,
                                    })
                                  }
                                />{" "}
                                {pc("brandedContent")}
                              </label>
                              {choice.brandedContent && (
                                <p className="text-slate-500">
                                  {pc("brandedContentNotice")}
                                </p>
                              )}
                              {choice.ownBrand && !choice.brandedContent && (
                                <p className="text-slate-500">
                                  {pc("ownBrandNotice")}
                                </p>
                              )}
                              {!choice.privacy && (
                                <p className="text-amber-600">
                                  {pc("choosePrivacyFirst")}
                                </p>
                              )}
                              {choice.privacy === "SELF_ONLY" && (
                                <p className="text-amber-600">
                                  {pc("brandedSelfOnlyWarning")}
                                </p>
                              )}
                            </div>
                          )}
                          <label className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={choice.aigc}
                              onChange={(event) =>
                                update(account.openId, {
                                  aigc: event.target.checked,
                                })
                              }
                            />{" "}
                            {pc("aigcLabel")}
                          </label>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="mt-5 rounded-2xl border border-blue-200 bg-blue-50 p-5 dark:border-blue-900 dark:bg-blue-950/20">
              <label className="flex items-start gap-3 text-sm text-slate-700 dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={consent}
                  onChange={(event) => setConsent(event.target.checked)}
                  className="mt-1 accent-blue-600"
                />
                <span>
                  {pc("consentText")}{" "}
                  <a
                    href="https://www.tiktok.com/legal/page/global/music-usage-confirmation/en"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-blue-600 underline"
                  >
                    {pc("musicUsageLink")}
                  </a>
                  {selected.some(
                    (account) => choices[account.openId]?.brandedContent,
                  ) && (
                    <>
                      {" "}
                      {pc("andText")}{" "}
                      <a
                        href="https://www.tiktok.com/legal/page/global/bc-policy/en"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-blue-600 underline"
                      >
                        {pc("brandedPolicyLink")}
                      </a>
                    </>
                  )}
                  .
                </span>
              </label>
              <div className="mt-4 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled={
                    busy ||
                    !file ||
                    !duration ||
                    !title.trim() ||
                    !selected.length ||
                    !consent ||
                    selected.some(
                      (account) =>
                        !choices[account.openId]?.creator ||
                        !choices[account.openId]?.privacy ||
                        duration >
                          choices[account.openId].creator!
                            .max_video_post_duration_sec ||
                        (choices[account.openId].commercialDisclosure &&
                          !choices[account.openId].ownBrand &&
                          !choices[account.openId].brandedContent) ||
                        (choices[account.openId].brandedContent &&
                          ![
                            "PUBLIC_TO_EVERYONE",
                            "MUTUAL_FOLLOW_FRIENDS",
                          ].includes(choices[account.openId].privacy)),
                    )
                  }
                  onClick={() => void publish()}
                  className="rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {busy
                    ? pc("sendingButton")
                    : pc("publishButton", { count: selected.length })}
                </button>
                <span
                  role="status"
                  className="text-sm text-slate-600 dark:text-slate-300"
                >
                  {progress}
                </span>
              </div>
              {error && (
                <p
                  role="alert"
                  className="mt-3 whitespace-pre-line text-sm text-red-600"
                >
                  {error}
                </p>
              )}
              <p className="mt-3 text-xs text-slate-500">
                {pc("unverifiedAppNotice")}
              </p>
            </div>
            <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111F35]">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-semibold dark:text-white">
                  {pc("historyTitle")}
                </h2>
                <button
                  type="button"
                  onClick={() =>
                    void refreshJobs().catch((caught) =>
                      setError(errorText(caught, pc("connectError"))),
                    )
                  }
                  className="inline-flex items-center gap-2 text-sm text-blue-600"
                >
                  <RefreshIcon className="h-4 w-4" />
                  {pc("updateStatus")}
                </button>
              </div>
              <div className="mt-3 space-y-2">
                {jobs.length ? (
                  jobs.map((job) => (
                    <div
                      key={job.id}
                      className="rounded-lg border border-slate-100 p-3 text-sm dark:border-slate-800"
                    >
                      <div className="flex flex-wrap justify-between gap-2">
                        <span className="min-w-0 break-all">
                          <strong>
                            {job.account?.displayName || "TikTok"}
                          </strong>{" "}
                          · {job.fileName}
                        </span>
                        <span>
                          {job.status === "UPLOADING"
                            ? pc("uploadedPercent", {
                                percent: Math.round(
                                  (job.bytesUploaded / job.fileSize) * 100,
                                ),
                              })
                            : job.status === "PUBLISH_COMPLETE"
                              ? pc("published")
                              : job.status === "FAILED"
                                ? pc("failed", {
                                    reason:
                                      job.failReason || pc("unknownReason"),
                                  })
                                : pc("processing")}
                        </span>
                      </div>
                      {job.status === "FAILED" && (
                        <div className="mt-3 border-t border-slate-100 pt-3 dark:border-slate-800">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void retry(job)}
                            className="rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
                          >
                            {pc("retryButton")}
                          </button>
                          <p className="mt-2 text-xs text-slate-500">
                            {pc("retryHint")}
                          </p>
                        </div>
                      )}
                      {job.status === "UPLOADING" && (
                        <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-3 dark:border-slate-800">
                          <label className="cursor-pointer rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 dark:border-slate-600 dark:text-slate-200">
                            {resumeFiles[job.id]
                              ? resumeFiles[job.id].name
                              : pc("resumeFilePrompt")}
                            <input
                              type="file"
                              accept="video/mp4,.mp4"
                              className="sr-only"
                              disabled={busy}
                              onChange={(event) => {
                                const picked = event.target.files?.[0];
                                if (picked)
                                  setResumeFiles((current) => ({
                                    ...current,
                                    [job.id]: picked,
                                  }));
                              }}
                            />
                          </label>
                          <button
                            type="button"
                            disabled={busy || !resumeFiles[job.id]}
                            onClick={() => void resume(job)}
                            className="rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
                          >
                            {pc("resumeButton")}
                          </button>
                          <span className="text-xs text-slate-500">
                            {pc("resumeHint")}
                          </span>
                        </div>
                      )}
                    </div>
                  ))
                ) : (
                  <p className="text-sm text-slate-500">{pc("noJobs")}</p>
                )}
              </div>
            </section>
          </section>
        </div>
      </main>
    </DashboardShell>
  );
}
