import styles from "./bulk-messaging.module.css";

const statusLabels: Record<string, string> = {
  DRAFT: "Bản nháp",
  SCHEDULED: "Đã hẹn giờ",
  RUNNING: "Đang gửi",
  PAUSED: "Tạm dừng",
  CANCELLING: "Đang hủy",
  COMPLETED: "Hoàn tất",
  CANCELLED: "Đã hủy",
  PENDING: "Chờ gửi",
  PROCESSING: "Đang xử lý",
  SUCCESS: "Thành công",
  NOT_FOUND: "Không tìm thấy Zalo",
  SEARCH_RESTRICTED: "Bị chặn tìm kiếm",
  CANNOT_MESSAGE: "Không nhận tin người lạ",
  SELF_SEND: "Tự gửi chính mình",
  UNVERIFIED: "Không thể xác minh",
  CONNECTION_ERROR: "Lỗi kết nối",
  UNKNOWN_ERROR: "Lỗi chưa xác định",
  SENDING: "Đang gửi",
  SENT: "Đã gửi",
  REJECTED: "Thất bại",
  UNKNOWN: "Chưa xác định",
  SKIPPED: "Đã bỏ qua",
};

const toneByStatus: Record<string, string> = {
  SUCCESS: styles.success,
  SENT: styles.success,
  COMPLETED: styles.success,
  NOT_FOUND: styles.warning,
  PAUSED: styles.warning,
  UNKNOWN: styles.warning,
  SEARCH_RESTRICTED: styles.violet,
  CANNOT_MESSAGE: styles.orange,
  SELF_SEND: styles.pink,
  CONNECTION_ERROR: styles.teal,
  UNVERIFIED: styles.danger,
  UNKNOWN_ERROR: styles.slate,
  REJECTED: styles.danger,
  RUNNING: styles.blue,
  SCHEDULED: styles.violet,
  PROCESSING: styles.blue,
  SENDING: styles.blue,
  CANCELLING: styles.blue,
};

const liveStatuses = new Set(["RUNNING", "PROCESSING", "SENDING", "CANCELLING"]);

export const statusTone = (status: string) =>
  toneByStatus[status] ?? styles.neutral;

export function StatusBadge({ status }: { status: string }) {
  return (
    <span
      className={`${styles.badge} ${statusTone(status)} ${liveStatuses.has(status) ? styles.pulse : ""}`}
    >
      {statusLabels[status] ?? status}
    </span>
  );
}
