"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  CircleAlert,
  History,
  LoaderCircle,
  RefreshCw,
  Search,
  SearchX,
} from "lucide-react";
import { BulkCampaignMonitor } from "./bulk-campaign-monitor";
import { BulkMessagingShell } from "./bulk-messaging-shell";
import { StatusBadge } from "./bulk-status";
import { useBulkAccounts } from "./use-bulk-accounts";
import { historyFilters } from "./bulk-history-model";
import { useBulkHistory } from "./use-bulk-history";
import styles from "./bulk-messaging.module.css";

const CREATE_HREF = "/workspace/zalo/bulk-messaging";
const STACKED_QUERY = "(max-width: 1050px)";

const createdFormatter = new Intl.DateTimeFormat("vi-VN", {
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

const createdLabel = (value: string) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : createdFormatter.format(date);
};

function HistoryList({
  history,
  selectedId,
  onSelect,
}: {
  history: ReturnType<typeof useBulkHistory>;
  selectedId: string;
  onSelect: (id: string) => void;
}) {
  return (
    <section className={`${styles.section} ${styles.historyList}`}>
      <div className={styles.historyToolbar}>
        <label className={styles.searchBox}>
          <Search size={15} />
          <span className={styles.srOnly}>Tìm chiến dịch</span>
          <input
            value={history.query}
            onChange={(event) => history.setQuery(event.target.value)}
            placeholder="Tìm theo tên chiến dịch"
          />
        </label>
        <button
          type="button"
          className={styles.iconButton}
          onClick={history.reload}
          disabled={history.loading}
          aria-label="Tải lại lịch sử"
          title="Tải lại lịch sử"
        >
          <RefreshCw
            size={16}
            className={history.loading ? styles.spin : ""}
          />
        </button>
      </div>
      <div className={styles.chips} role="group" aria-label="Lọc theo trạng thái">
        {historyFilters.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            aria-pressed={history.filter === id}
            className={`${styles.chip} ${history.filter === id ? styles.chipActive : ""}`}
            onClick={() => history.setFilter(id)}
          >
            {label}
            <span>{history.counts[id]}</span>
          </button>
        ))}
      </div>
      {history.loading && !history.items.length ? (
        <div className={styles.loading}>
          <LoaderCircle size={19} className={styles.spin} />
          Đang tải lịch sử…
        </div>
      ) : history.error && !history.items.length ? (
        <div className={styles.inlineError} role="alert">
          <CircleAlert size={17} />
          <div>
            <p>{history.error}</p>
            <button type="button" onClick={history.reload}>
              Thử lại
            </button>
          </div>
        </div>
      ) : !history.items.length ? (
        <div className={styles.historyEmpty}>
          <History size={26} />
          <strong>Chưa có chiến dịch nào</strong>
          <p>Các chiến dịch bạn tạo, hoàn tất hoặc hủy sẽ được lưu tại đây.</p>
          <Link href={CREATE_HREF} className={styles.secondary}>
            Tạo chiến dịch <ArrowRight size={15} />
          </Link>
        </div>
      ) : !history.visible.length ? (
        <div className={styles.historyEmpty}>
          <SearchX size={26} />
          <strong>Không có chiến dịch phù hợp</strong>
          <p>Thử đổi bộ lọc hoặc từ khóa tìm kiếm.</p>
        </div>
      ) : (
        <ul className={styles.historyItems}>
          {history.visible.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                aria-pressed={item.id === selectedId}
                className={`${styles.historyItem} ${item.id === selectedId ? styles.historyItemSelected : ""}`}
                onClick={() => onSelect(item.id)}
              >
                <strong>{item.name}</strong>
                <span>
                  <StatusBadge status={item.status} />
                  <small>
                    {item.total.toLocaleString("vi-VN")} khách ·{" "}
                    {createdLabel(item.createdAt)}
                  </small>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {history.error && !!history.items.length && (
        <p className={styles.fieldError} role="alert">
          {history.error}
        </p>
      )}
      {history.hasMore && (
        <button
          type="button"
          className={styles.secondary}
          disabled={history.loadingMore}
          onClick={history.loadMore}
        >
          {history.loadingMore && (
            <LoaderCircle size={15} className={styles.spin} />
          )}
          Tải thêm
        </button>
      )}
    </section>
  );
}

function HistoryContent() {
  const history = useBulkHistory();
  const accounts = useBulkAccounts();
  const [selectedId, setSelectedId] = useState("");
  const detail = useRef<HTMLDivElement>(null);

  function select(id: string) {
    setSelectedId(id);
    if (window.matchMedia(STACKED_QUERY).matches)
      requestAnimationFrame(() =>
        detail.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
      );
  }

  return (
    <div className={styles.historyLayout}>
      <HistoryList history={history} selectedId={selectedId} onSelect={select} />
      <div ref={detail} className={styles.historyDetail}>
        {selectedId ? (
          <BulkCampaignMonitor
            key={selectedId}
            campaignId={selectedId}
            accounts={accounts}
            onStatusChange={history.patch}
          />
        ) : (
          <section className={`${styles.monitor} ${styles.section}`}>
            <div className={styles.monitorEmpty}>
              <div className={styles.emptyIllustration}>
                <History size={37} />
              </div>
              <h3>Chọn một chiến dịch để xem lại</h3>
              <p>
                Mở chiến dịch trong danh sách để xem tiến độ, kết quả từng khách
                và nội dung đã gửi.
              </p>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

export function BulkHistory() {
  return (
    <BulkMessagingShell>
      <HistoryContent />
    </BulkMessagingShell>
  );
}
