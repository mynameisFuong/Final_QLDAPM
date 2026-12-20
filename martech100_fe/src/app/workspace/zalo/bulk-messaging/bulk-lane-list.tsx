"use client";

import { memo } from "react";
import type { BulkAction, BulkLane } from "@/services/zaloBulkMessaging";
import { optimisticStatus } from "./bulk-lanes";
import { isFailedStatus, reasonLabel } from "./bulk-reasons";
import { StatusBadge } from "./bulk-status";
import styles from "./bulk-messaging.module.css";

const AFFECTED_STATUSES: Record<BulkAction, ReadonlySet<string>> = {
  start: new Set(["DRAFT", "SCHEDULED", "PAUSED"]),
  resume: new Set(["PAUSED"]),
  pause: new Set(["RUNNING", "SCHEDULED"]),
  cancel: new Set(["DRAFT", "SCHEDULED", "RUNNING", "PAUSED"]),
};

const LaneCard = memo(function LaneCard({
  lane,
  action,
}: {
  lane: BulkLane;
  action: BulkAction | null;
}) {
  const failures = Object.entries(lane.counts).reduce(
    (sum, [key, value]) => sum + (isFailedStatus(key) ? (value ?? 0) : 0),
    0,
  );
  const images = Object.values(lane.imageCounts ?? {}).reduce(
    (sum, value) => sum + (value ?? 0),
    0,
  );
  const displayStatus =
    action && AFFECTED_STATUSES[action].has(lane.status)
      ? optimisticStatus[action]
      : lane.status;
  return (
    <li className={styles.nickCard}>
      <span className={styles.nickHead}>
        <strong>{lane.accountName || "Nick Zalo"}</strong>
        <StatusBadge status={displayStatus} />
      </span>
      <span className={styles.nickMeta}>
        {lane.total.toLocaleString("vi-VN")} khách được phân bổ
      </span>
      <span className={styles.nickProgress}>
        <span style={{ width: `${Math.min(100, Math.max(0, lane.progress.percent))}%` }} />
      </span>
      <span className={styles.nickNumbers}>
        <span>
          {lane.progress.processed.toLocaleString("vi-VN")}/
          {lane.total.toLocaleString("vi-VN")} khách · {lane.progress.percent}%
        </span>
        <span>
          {lane.progress.sentMessages} tin
          {images > 0 && ` · ${lane.imageCounts?.SENT ?? 0}/${images} ảnh`}
          {failures > 0 && <em className={styles.nickFailures}> · {failures} lỗi</em>}
        </span>
      </span>
      {lane.status === "PAUSED" && lane.pauseReason && (
        <span className={styles.nickMeta}>{reasonLabel(lane.pauseReason)}</span>
      )}
    </li>
  );
});

export function BulkLaneList({
  lanes,
  action,
}: {
  lanes: BulkLane[];
  action: BulkAction | null;
}) {
  return (
    <ul className={styles.nickList} aria-label="Tiến độ từng nick">
      {lanes.map((lane) => (
        <LaneCard key={lane.id} lane={lane} action={action} />
      ))}
    </ul>
  );
}
