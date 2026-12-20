"use client";

import { memo, useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowDownToLine,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  CircleHelp,
  Image as ImageIcon,
  Clock3,
  LoaderCircle,
  MessageSquareOff,
  MessageSquareText,
  Pause,
  Play,
  Repeat2,
  SearchX,
  Send,
  ShieldAlert,
  SkipForward,
  Users,
  WifiOff,
  XCircle,
} from "lucide-react";
import {
  bulkAssetUrl,
  getBulkMessages,
  MESSAGE_PAGE_SIZE,
  RECIPIENT_PAGE_SIZE,
  type BulkAction,
  type BulkCampaign,
  type BulkLane,
  type BulkMessage,
  type BulkRecipient,
  type CampaignStatus,
  type MessageStatus,
} from "@/services/zaloBulkMessaging";
import { errorMessage } from "./bulk-utils";
import { BulkLaneList } from "./bulk-lane-list";
import { optimisticStatus } from "./bulk-lanes";
import { PageJump } from "./bulk-pager";
import { isCampaignWideReason, isFailedStatus, reasonLabel } from "./bulk-reasons";
import { StatusBadge } from "./bulk-status";
import {
  patchMessages,
  sameMessages,
  type Activity,
} from "./campaign-events";
import type { BulkAccountsState } from "./use-bulk-accounts";
import {
  useCampaignControls,
  useCampaignDetail,
  type CampaignDetailState,
  type EventListener,
} from "./use-campaign-detail";
import { useWorkbookDownload } from "./use-workbook-download";
import styles from "./bulk-messaging.module.css";

const customerMetrics = [
  { key: "SUCCESS", label: "Thành công", icon: CheckCheck, tone: styles.success },
  { key: "NOT_FOUND", label: "Không tìm thấy Zalo", icon: SearchX, tone: styles.warning },
  { key: "SEARCH_RESTRICTED", label: "Bị chặn tìm kiếm", icon: ShieldAlert, tone: styles.violet },
  { key: "CANNOT_MESSAGE", label: "Không nhận tin người lạ", icon: MessageSquareOff, tone: styles.orange },
  { key: "SELF_SEND", label: "Tự gửi chính mình", icon: Repeat2, tone: styles.pink },
  { key: "UNVERIFIED", label: "Không thể xác minh", icon: CircleHelp, tone: styles.danger },
  { key: "CONNECTION_ERROR", label: "Lỗi kết nối", icon: WifiOff, tone: styles.teal },
  { key: "UNKNOWN_ERROR", label: "Lỗi chưa xác định", icon: CircleAlert, tone: styles.slate },
  { key: "SKIPPED", label: "Bỏ qua", icon: SkipForward, tone: styles.neutral },
  { key: "CANCELLED", label: "Đã hủy", icon: XCircle, tone: styles.neutral },
] as const;

const messageMetrics: ReadonlyArray<{
  key: MessageStatus;
  label: string;
  tone: string;
}> = [
  { key: "PENDING", label: "Chờ gửi", tone: styles.neutral },
  { key: "SENDING", label: "Đang gửi", tone: styles.blue },
  { key: "SENT", label: "Đã gửi", tone: styles.success },
  { key: "REJECTED", label: "Thất bại", tone: styles.danger },
  { key: "UNKNOWN", label: "Chưa xác định", tone: styles.warning },
  { key: "SKIPPED", label: "Bỏ qua", tone: styles.neutral },
];

const syncLabels = {
  idle: "Đã đồng bộ kết quả",
  live: "Đang cập nhật trực tiếp",
  connecting: "Đang kết nối cập nhật…",
  reconnecting: "Đang kết nối lại · vẫn đồng bộ định kỳ",
} as const;

const busyLabels: Record<BulkAction, string> = {
  start: "Đang khởi động chiến dịch và kiểm tra nick gửi…",
  resume: "Đang tiếp tục chiến dịch và kiểm tra nick gửi…",
  pause: "Đang tạm dừng…",
  cancel: "Đang hủy chiến dịch…",
};

function Countdown({
  until,
  waiting,
  done,
}: {
  until: string;
  waiting: (seconds: number) => string;
  done: string;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds = Math.ceil((new Date(until).getTime() - now) / 1000);
  return <>{seconds > 0 ? waiting(seconds) : done}</>;
}

function ActivityLine({
  campaign,
  status,
  activity,
  busy,
}: {
  campaign: BulkCampaign;
  status: CampaignStatus;
  activity: Activity | null;
  busy: BulkAction | null;
}) {
  if (!busy && status !== "RUNNING") return null;
  return (
    <p className={styles.activity} role="status">
      {busy ? (
        <>
          <LoaderCircle size={14} className={styles.spin} />
          {busyLabels[busy]}
        </>
      ) : activity?.kind === "SEND" ? (
        <>
          <LoaderCircle size={14} className={styles.spin} />
          Đang gửi{activity.image ? " ảnh" : ""}
          {activity.sourceColumn ? ` Tin ${activity.sourceColumn}` : " tin"}{" "}
          cho dòng Excel {activity.rowNumber}
        </>
      ) : activity?.kind === "LOOKUP" ? (
        <>
          <LoaderCircle size={14} className={styles.spin} />
          Đang tìm tài khoản Zalo cho dòng Excel {activity.rowNumber}
          {activity.attempt && activity.attempt > 1
            ? ` (lần ${activity.attempt})`
            : ""}
        </>
      ) : activity?.kind === "RETRY" ? (
        <>
          <Clock3 size={14} />
          <Countdown
            until={activity.retryAt}
            waiting={(seconds) =>
              `Dòng Excel ${activity.rowNumber} gặp lỗi tạm thời (lần ${activity.attempt}/${activity.maxAttempts}). Thử lại sau ${seconds} giây`
            }
            done={`Đang thử lại dòng Excel ${activity.rowNumber}…`}
          />
        </>
      ) : activity?.kind === "BACKOFF" ? (
        <>
          <Clock3 size={14} />
          <Countdown
            until={activity.retryAt}
            waiting={(seconds) =>
              `${reasonLabel(activity.code) || "Đang tạm nghỉ"} Tiếp tục sau ${seconds} giây`
            }
            done="Đang tiếp tục chiến dịch…"
          />
        </>
      ) : (
        <>
          <Clock3 size={14} />
          <Countdown
            until={campaign.nextActionAt}
            waiting={(seconds) => `Lượt gửi tiếp theo sau ${seconds} giây`}
            done="Đang chuẩn bị lượt gửi tiếp theo…"
          />
        </>
      )}
    </p>
  );
}

const RecipientRow = memo(function RecipientRow({
  recipient,
  laneName,
  selected,
  onSelect,
}: {
  recipient: BulkRecipient;
  laneName?: string;
  selected: boolean;
  onSelect: (id: string) => void;
}) {
  return (
    <tr
      className={`${selected ? styles.rowSelected : ""} ${recipient.status === "PROCESSING" ? styles.rowActive : ""}`}
    >
      <td>
        <button
          type="button"
          className={styles.recipientButton}
          onClick={() => onSelect(recipient.id)}
          aria-pressed={selected}
        >
          <span className={styles.miniAvatar}>
            {recipient.displayName?.charAt(0).toUpperCase() || (
              <Users size={14} />
            )}
          </span>
          <span>
            <strong>{recipient.displayName || recipient.phone}</strong>
            <small>
              {recipient.displayName
                ? recipient.phone
                : `Dòng Excel ${recipient.rowNumber}`}
              {laneName ? ` · ${laneName}` : ""}
            </small>
          </span>
        </button>
      </td>
      <td>
        <StatusBadge status={recipient.status} />
        {recipient.errorCode && (
          <small className={styles.errorCode} title={recipient.errorDetail ?? undefined}>
            {recipient.status === "PROCESSING" && recipient.lookupAttempts > 0
              ? `Lần ${recipient.lookupAttempts} lỗi: `
              : ""}
            {reasonLabel(recipient.errorCode, recipient.status)}
            {(recipient.providerCode || recipient.errorDetail) &&
              ` · ${[
                recipient.providerCode && `Zalo ${recipient.providerCode}`,
                recipient.errorDetail,
              ]
                .filter(Boolean)
                .join(": ")}`}
          </small>
        )}
      </td>
      <td className={styles.tabular}>
        {recipient.sentMessages}/{recipient.totalMessages}
        {isFailedStatus(recipient.status) &&
          recipient.totalMessages > recipient.sentMessages && (
            <small className={styles.skipNote}>
              Bỏ qua {recipient.totalMessages - recipient.sentMessages}
            </small>
          )}
      </td>
      <td>
        <button
          type="button"
          onClick={() => onSelect(recipient.id)}
          aria-label={`Xem nội dung gửi cho ${recipient.phone}`}
          className={styles.iconButton}
        >
          <ChevronRight size={15} />
        </button>
      </td>
    </tr>
  );
});

const RecipientResults = memo(function RecipientResults({
  campaignId,
  recipients,
  total,
  page,
  resultsLoading,
  setPage,
  previewVersion,
  subscribe,
  lanes,
}: Pick<
  CampaignDetailState,
  | "recipients"
  | "total"
  | "page"
  | "resultsLoading"
  | "setPage"
  | "previewVersion"
  | "subscribe"
> & { campaignId: string; lanes?: BulkLane[] }) {
  const [selectedId, setSelectedId] = useState("");
  const laneNames = useMemo(
    () =>
      lanes && lanes.length > 1
        ? new Map(lanes.map((lane) => [lane.id, lane.accountName || "Nick Zalo"]))
        : null,
    [lanes],
  );
  const selected =
    recipients.find((recipient) => recipient.id === selectedId) ??
    recipients[0];
  const pages = Math.max(1, Math.ceil(total / RECIPIENT_PAGE_SIZE));

  return (
    <>
      <div className={styles.resultsHeading}>
        <div>
          <h3>Khách hàng</h3>
          <span>{total.toLocaleString("vi-VN")} khách trong danh sách</span>
        </div>
        <span className={styles.subtle}>Chọn khách để xem nội dung</span>
      </div>
      {resultsLoading ? (
        <div className={styles.loading}>
          <LoaderCircle size={19} className={styles.spin} />
          Đang tải khách hàng…
        </div>
      ) : (
        <div className={styles.tableScroll}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Khách hàng / SĐT</th>
                <th>Kết quả</th>
                <th>Tin đã gửi</th>
                <th>
                  <span className={styles.srOnly}>Xem nội dung</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {recipients.map((recipient) => (
                <RecipientRow
                  key={recipient.id}
                  recipient={recipient}
                  laneName={laneNames?.get(recipient.laneId ?? "")}
                  selected={recipient.id === selected?.id}
                  onSelect={setSelectedId}
                />
              ))}
            </tbody>
          </table>
          {!recipients.length && (
            <p className={styles.noResults}>
              Chưa có khách hàng trên trang này.
            </p>
          )}
        </div>
      )}
      <div className={styles.pagination}>
        <PageJump page={page} pages={pages} onChange={setPage} />
        <div>
          <button
            type="button"
            disabled={page <= 1 || resultsLoading}
            onClick={() => setPage(page - 1)}
            aria-label="Trang trước"
          >
            <ChevronLeft size={16} />
          </button>
          <button
            type="button"
            disabled={page >= pages || resultsLoading}
            onClick={() => setPage(page + 1)}
            aria-label="Trang sau"
          >
            <ChevronRight size={16} />
          </button>
        </div>
      </div>
      {selected && !resultsLoading && (
        <MessagePreview
          key={selected.id}
          campaignId={campaignId}
          recipient={selected}
          version={previewVersion}
          subscribe={subscribe}
        />
      )}
    </>
  );
});

function RecipientDetail({ recipient }: { recipient: BulkRecipient }) {
  const failed = !["SUCCESS", "PENDING", "PROCESSING"].includes(recipient.status);
  return (
    <dl className={styles.detail}>
      <div>
        <dt>Kết quả</dt>
        <dd>
          <StatusBadge status={recipient.status} />
        </dd>
      </div>
      <div>
        <dt>SĐT</dt>
        <dd>
          {recipient.phone} · dòng Excel {recipient.rowNumber}
        </dd>
      </div>
      {recipient.errorCode && (
        <div>
          <dt>{failed ? "Nguyên nhân" : "Lần thử gần nhất"}</dt>
          <dd>{reasonLabel(recipient.errorCode, recipient.status)}</dd>
        </div>
      )}
      {recipient.errorDetail && (
        <div>
          <dt>Chi tiết từ Zalo</dt>
          <dd>{recipient.errorDetail}</dd>
        </div>
      )}
      {(recipient.errorCode || recipient.providerCode) && (
        <div>
          <dt>Mã lỗi</dt>
          <dd>
            {[recipient.errorCode, recipient.providerCode && `Zalo ${recipient.providerCode}`]
              .filter(Boolean)
              .join(" · ")}
          </dd>
        </div>
      )}
      {recipient.lookupAttempts > 0 && (
        <div>
          <dt>Tra cứu số</dt>
          <dd>{recipient.lookupAttempts} lần</dd>
        </div>
      )}
    </dl>
  );
}

const MessagePreview = memo(function MessagePreview({
  recipient,
  campaignId,
  version,
  subscribe,
}: {
  recipient: BulkRecipient;
  campaignId: string;
  version: number;
  subscribe: (listener: EventListener) => () => void;
}) {
  const [messages, setMessages] = useState<BulkMessage[]>([]);
  const [page, setPage] = useState(1);
  const [loadedPage, setLoadedPage] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const rows = useRef<BulkMessage[]>([]);
  const loading = recipient.totalMessages > 0 && loadedPage !== page && !error;
  const pages = Math.max(
    1,
    Math.ceil(recipient.totalMessages / MESSAGE_PAGE_SIZE),
  );

  useEffect(() => {
    if (!recipient.totalMessages) return;
    const controller = new AbortController();
    void getBulkMessages(campaignId, recipient.id, page, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        if (!sameMessages(rows.current, result.items)) {
          rows.current = result.items;
          setMessages(result.items);
        }
        setError(null);
        setLoadedPage(page);
      })
      .catch((caught) => {
        if (!controller.signal.aborted) setError(errorMessage(caught));
      });
    return () => controller.abort();
  }, [campaignId, recipient.id, recipient.totalMessages, page, version, retry]);

  useEffect(
    () =>
      subscribe((event) => {
        const next = patchMessages(rows.current, recipient.id, event);
        if (!next) return;
        rows.current = next;
        setMessages(next);
      }),
    [subscribe, recipient.id],
  );

  function turn(next: number) {
    rows.current = [];
    setMessages([]);
    setError(null);
    setPage(next);
  }

  return (
    <section
      className={styles.preview}
      aria-label={`Xem trước tin nhắn cho ${recipient.phone}`}
    >
      <div className={styles.previewHeading}>
        <span>
          <MessageSquareText size={17} /> Nội dung gửi ·{" "}
          {recipient.totalMessages} tin
        </span>
        <strong>{recipient.displayName || recipient.phone}</strong>
      </div>
      <RecipientDetail recipient={recipient} />
      <div className={styles.previewMessages} aria-busy={loading}>
        {error && (
          <p className={styles.fieldError}>
            {error}{" "}
            <button
              type="button"
              onClick={() => {
                setError(null);
                setLoadedPage(0);
                setRetry((value) => value + 1);
              }}
            >
              Thử lại
            </button>
          </p>
        )}
        {loading && !messages.length && (
          <p className={styles.help}>Đang tải nội dung…</p>
        )}
        {messages.map((item) => (
          <div key={item.id} className={styles.messageCard}>
            <div>
              <strong>
                Tin nhắn {item.sourceColumn}
                {item.kind === "IMAGE" ? " · Ảnh" : ""}
              </strong>
              <StatusBadge status={item.status} />
            </div>
            {item.kind === "IMAGE" && item.assetId ? (
              <figure className={styles.messageImage}>
                <Image
                  src={bulkAssetUrl(campaignId, item.assetId)}
                  alt={item.content}
                  width={160}
                  height={160}
                  unoptimized
                />
                <figcaption>{item.content}</figcaption>
              </figure>
            ) : (
              <p>{item.content}</p>
            )}
            <footer>
              Thứ tự {item.position + 1}
              {item.providerMessageId ? (
                <span>
                  <CheckCheck size={12} /> Mã Zalo: {item.providerMessageId}
                </span>
              ) : item.errorCode ? (
                <span className={styles.messageNote}>
                  {reasonLabel(item.errorCode)}
                  {item.errorDetail ? ` · ${item.errorDetail}` : ""}
                </span>
              ) : null}
            </footer>
          </div>
        ))}
        {!recipient.totalMessages && (
          <p className={styles.help}>
            Khách hàng không có tin nhắn để gửi. Các ô trống được bỏ qua.
          </p>
        )}
      </div>
      {pages > 1 && (
        <div className={styles.pagination}>
          <span>
            Trang tin {page} / {pages}
          </span>
          <button
            type="button"
            disabled={page === 1 || loading}
            onClick={() => turn(page - 1)}
          >
            Trước
          </button>
          <button
            type="button"
            disabled={page === pages || loading}
            onClick={() => turn(page + 1)}
          >
            Sau
          </button>
        </div>
      )}
    </section>
  );
});

const CampaignSummary = memo(function CampaignSummary({
  campaign,
  status,
  senderName,
  sync,
  activity,
  busy,
}: {
  campaign: BulkCampaign;
  status: CampaignStatus;
  senderName: string;
  sync: CampaignDetailState["sync"];
  activity: Activity | null;
  busy: BulkAction | null;
}) {
  const { progress } = campaign;
  return (
    <div className={styles.campaignSummary}>
      <div className={styles.campaignName}>
        <h3>{campaign.name}</h3>
        <StatusBadge status={status} />
      </div>
      <div className={styles.campaignMeta}>
        <span>
          Nick gửi: <strong>{senderName}</strong>
        </span>
        <details>
          <summary>{campaign.messageOrder.length} cột tin nhắn</summary>
          <p className={styles.columnOrder}>
            {campaign.messageOrder.map((column) => `Tin ${column}`).join(" → ") ||
              "Không có cột tin nhắn"}
          </p>
        </details>
        <span>{campaign.intervalMs / 1000} giây / thao tác</span>
      </div>
      <div className={styles.progressLabel}>
        <span>
          {progress.processed.toLocaleString("vi-VN")} /{" "}
          {campaign.total.toLocaleString("vi-VN")} khách đã xử lý
        </span>
        <strong>{progress.percent}%</strong>
      </div>
      <div
        className={styles.progress}
        role="progressbar"
        aria-label="Tiến độ xử lý"
        aria-valuenow={progress.percent}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          style={{ width: `${Math.min(100, Math.max(0, progress.percent))}%` }}
        />
      </div>
      <ActivityLine
        campaign={campaign}
        status={status}
        activity={activity}
        busy={busy}
      />
      <div className={styles.liveRow}>
        <span className={styles.live}>
          <i className={sync === "live" ? styles.online : styles.offline} />
          {syncLabels[sync]}
        </span>
        <span>
          {progress.sentMessages} / {progress.totalMessages} tin đã gửi
        </span>
      </div>
    </div>
  );
});

export const CampaignMetrics = memo(function CampaignMetrics({
  counts,
  messageCounts,
  imageCounts,
}: {
  counts: BulkCampaign["counts"];
  messageCounts: BulkCampaign["messageCounts"];
  imageCounts?: BulkCampaign["imageCounts"];
}) {
  const images = Object.values(imageCounts ?? {}).reduce((sum, value) => sum + (value ?? 0), 0);
  const waiting = (counts.PENDING ?? 0) + (counts.PROCESSING ?? 0);
  return (
    <>
      <div className={styles.metrics}>
        <div className={styles.metric}>
          <span className={`${styles.metricIcon} ${styles.blue}`}>
            <Clock3 size={17} />
          </span>
          <strong>{waiting.toLocaleString("vi-VN")}</strong>
          <span>Chờ xử lý</span>
        </div>
        {customerMetrics.map(({ key, label, icon: Icon, tone }) => (
          <div
            key={key}
            className={`${styles.metric} ${counts[key] ? "" : styles.zero}`}
          >
            <span className={`${styles.metricIcon} ${tone}`}>
              <Icon size={17} />
            </span>
            <strong>
              {(counts[key] ?? 0).toLocaleString("vi-VN")}
            </strong>
            <span>{label}</span>
          </div>
        ))}
      </div>
      <ul className={styles.messageStats} aria-label="Trạng thái tin nhắn">
        {messageMetrics.map(({ key, label, tone }) => (
          <li
            key={key}
            className={(messageCounts?.[key] ?? 0) ? "" : styles.zero}
          >
            <i className={tone} />
            {label}
            <strong>
              {(messageCounts?.[key] ?? 0).toLocaleString("vi-VN")}
            </strong>
          </li>
        ))}
      </ul>
      {images > 0 && (
        <ul className={styles.messageStats} aria-label="Trạng thái ảnh">
          <li>
            <ImageIcon size={12} />
            Ảnh
            <strong>{images.toLocaleString("vi-VN")}</strong>
          </li>
          {messageMetrics.map(({ key, label, tone }) => (
            <li key={key} className={(imageCounts?.[key] ?? 0) ? "" : styles.zero}>
              <i className={tone} />
              {label}
              <strong>{(imageCounts?.[key] ?? 0).toLocaleString("vi-VN")}</strong>
            </li>
          ))}
        </ul>
      )}
    </>
  );
});

type MonitorProps = {
  campaignId: string;
  initial?: BulkCampaign;
  accounts: BulkAccountsState;
  onCancel?: () => void;
  onStatusChange?: (campaign: BulkCampaign) => void;
  onUpdate?: (campaign: BulkCampaign) => void;
  hideControls?: boolean;
};

export function BulkCampaignMonitor({
  campaignId,
  initial,
  accounts,
  onCancel,
  onStatusChange,
  onUpdate,
  hideControls = false,
}: MonitorProps) {
  const detail = useCampaignDetail(campaignId, {
    initial,
    onStatusChange,
    onUpdate,
  });
  const controls = useCampaignControls(detail);
  const exporter = useWorkbookDownload();
  const { campaign } = detail;

  if (!campaign)
    return (
      <section className={`${styles.monitor} ${styles.section}`}>
        <div className={styles.monitorEmpty}>
          {detail.resultsError && !detail.resultsLoading ? (
            <>
              <CircleAlert size={32} />
              <h3>Chưa tải được chiến dịch</h3>
              <p>{detail.resultsError}</p>
              <button
                type="button"
                onClick={detail.retry}
                className={styles.secondary}
              >
                Tải lại chiến dịch
              </button>
            </>
          ) : (
            <>
              <LoaderCircle size={32} className={styles.spin} />
              <h3>Đang tải chiến dịch</h3>
            </>
          )}
        </div>
      </section>
    );

  const status = controls.busy
    ? optimisticStatus[controls.busy]
    : campaign.status;
  const candidateLanes = campaign.lanes?.length
    ? campaign.lanes.filter((lane) =>
        status === "PAUSED"
          ? lane.status === "PAUSED"
          : ["DRAFT", "SCHEDULED", "PAUSED"].includes(lane.status),
      )
    : [];
  const connectedIds = new Set(
    accounts.accounts
      .filter((account) => account.connected)
      .map((account) => account.accountId),
  );
  const senderReady = candidateLanes.length
    ? candidateLanes.some(
        (lane) =>
          (lane.status === "PAUSED" && lane.pauseReason === "SCHEDULE_PAUSED") ||
          connectedIds.has(lane.accountId),
      )
    : connectedIds.has(campaign.accountId);
  const laneAccountIds = campaign.lanes?.length
    ? campaign.lanes.map((lane) => lane.accountId)
    : (campaign.accountIds ?? [campaign.accountId]);
  const laneNames = (campaign.lanes?.length
    ? campaign.lanes.map(
        (lane) =>
          lane.accountName ||
          accounts.accounts.find((a) => a.accountId === lane.accountId)
            ?.displayName,
      )
    : laneAccountIds.map(
        (id) => accounts.accounts.find((a) => a.accountId === id)?.displayName,
      )
  ).filter((name): name is string => !!name);
  const senderName =
    laneNames.length > 2
      ? `${laneNames.slice(0, 2).join(", ")} (+${laneNames.length - 2})`
      : laneNames.length > 0
        ? laneNames.join(", ")
        : accounts.loading
          ? "Đang tải nick gửi…"
          : accounts.error
            ? "Chưa tải được nick gửi"
            : "Nick không còn liên kết";
  const canSend =
    senderReady &&
    campaign.workerEnabled &&
    campaign.progress.totalMessages > 0 &&
    !campaign.inFlight &&
    !detail.resultsLoading &&
    !detail.resultsError &&
    !controls.busy;
  const cancel = onCancel ?? (() => void controls.run("cancel"));
  const failure = controls.error ?? exporter.error;

  return (
    <section
      className={`${styles.monitor} ${styles.section}`}
      aria-label="Chi tiết chiến dịch"
    >
      <CampaignSummary
        campaign={campaign}
        status={status}
        senderName={senderName}
        sync={detail.sync}
        activity={detail.activity}
        busy={controls.busy}
      />
      <CampaignMetrics
        counts={campaign.counts}
        messageCounts={campaign.messageCounts}
        imageCounts={campaign.imageCounts}
      />
      {campaign.lanes && campaign.lanes.length > 1 && (
        <BulkLaneList lanes={campaign.lanes} action={controls.busy} />
      )}
      {status === "PAUSED" && isCampaignWideReason(campaign.pauseReason) && (
        <div className={styles.pauseReason}>
          <Pause size={16} />
          <span>Đã tạm dừng: {reasonLabel(campaign.pauseReason)}</span>
        </div>
      )}
      {status === "SCHEDULED" && (
        <p className={styles.pendingNote}>
          <Clock3 size={15} /> Chiến dịch đang chờ đến lượt nick rảnh hoặc lịch
          hẹn để tự động gửi.
        </p>
      )}
      {campaign.inFlight && status === "PAUSED" && (
        <p className={styles.pendingNote}>
          <Clock3 size={15} /> Đang hoàn tất thao tác hiện tại. Bạn có thể tiếp
          tục khi thao tác này kết thúc.
        </p>
      )}
      {status === "CANCELLING" && (
        <p className={styles.pendingNote}>
          <Clock3 size={15} /> Đã ngừng nhận việc gửi mới. Đang ghi nhận kết quả
          thao tác hiện tại và hủy phần còn lại.
        </p>
      )}
      {["DRAFT", "SCHEDULED", "PAUSED"].includes(status) &&
        !accounts.loading &&
        !senderReady && (
          <div className={styles.pendingNote}>
            <CircleAlert size={16} />
            <span>
              Nick gửi chưa sẵn sàng.{" "}
              <Link href="/platforms/connections?platform=zalo&manage=zalo">
                Kiểm tra kết nối Zalo
              </Link>
              .
            </span>
          </div>
        )}
      {["DRAFT", "SCHEDULED", "PAUSED"].includes(status) &&
        !campaign.workerEnabled && (
          <p className={styles.pendingNote}>
            <Clock3 size={16} /> Dịch vụ gửi hàng loạt chưa được bật. Bạn vẫn có
            thể xem trước và xuất kết quả.
          </p>
        )}
      {failure && (
        <div className={styles.monitorError} role="alert">
          <CircleAlert size={16} />
          <span>{failure}</span>
        </div>
      )}
      <div className={styles.actions}>
        {hideControls ? <span /> : (
        <div>
          {(status === "DRAFT" || status === "SCHEDULED") && (
            <button
              type="button"
              className={styles.primary}
              disabled={!canSend}
              onClick={() => void controls.run("start")}
            >
              <Send size={16} />
              {status === "SCHEDULED" ? "Gửi ngay" : "Gửi chiến dịch"}
            </button>
          )}
          {(status === "RUNNING" || status === "SCHEDULED") && (
            <button
              type="button"
              className={styles.secondary}
              disabled={controls.busy === "pause"}
              onClick={() => void controls.run("pause")}
            >
              <Pause size={16} />
              Tạm dừng
            </button>
          )}
          {status === "PAUSED" && (
            <button
              type="button"
              className={styles.primary}
              disabled={!canSend}
              onClick={() => void controls.run("resume")}
            >
              <Play size={16} />
              Tiếp tục gửi
            </button>
          )}
          {["DRAFT", "SCHEDULED", "RUNNING", "PAUSED"].includes(status) && (
            <button
              type="button"
              className={styles.secondary}
              disabled={controls.busy === "cancel"}
              onClick={cancel}
            >
              <XCircle size={16} />
              Hủy chiến dịch
            </button>
          )}
        </div>
        )}
        <button
          type="button"
          className={styles.secondary}
          title="Xuất kết quả từng khách kèm nguyên nhân và chi tiết lỗi"
          disabled={exporter.busy}
          onClick={() =>
            void exporter.download(
              `/${campaign.id}/export`,
              `zalo-ket-qua-${campaign.id}.xlsx`,
            )
          }
        >
          <ArrowDownToLine size={16} />
          {exporter.busy ? "Đang xuất…" : "Xuất Excel"}
        </button>
      </div>
      {detail.resultsError && (
        <div className={styles.pendingNote} role="alert">
          <CircleAlert size={16} />
          <span>{detail.resultsError}</span>
          <button
            type="button"
            className={styles.secondary}
            onClick={detail.retry}
          >
            Tải lại kết quả
          </button>
        </div>
      )}
      <RecipientResults
        key={`${campaign.id}-${detail.page}`}
        campaignId={campaign.id}
        recipients={detail.recipients}
        total={detail.total}
        page={detail.page}
        resultsLoading={detail.resultsLoading}
        setPage={detail.setPage}
        previewVersion={detail.previewVersion}
        subscribe={detail.subscribe}
        lanes={campaign.lanes}
      />
    </section>
  );
}
