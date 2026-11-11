const reasonLabels: Record<string, string> = {
  ADMIN_PAUSED: "Bạn đã tạm dừng chiến dịch.",
  ADMIN_CANCELLED: "Bạn đã hủy chiến dịch.",
  NO_MESSAGE_CONTENT: "Không có nội dung để gửi.",
  CAMPAIGN_CANCELLED: "Chiến dịch đã bị hủy.",
  PREVIOUS_STEP_NOT_CONFIRMED: "Bỏ qua vì tin trước chưa được xác nhận.",
  ZALO_USER_NOT_FOUND: "Số điện thoại chưa đăng ký hoặc không có tài khoản Zalo.",
  ZALO_SEARCH_RESTRICTED:
    "Người này không cho phép tìm kiếm bằng số điện thoại.",
  RECIPIENT_CANNOT_MESSAGE: "Khách không nhận tin nhắn từ người lạ.",
  LOOKUP_CONNECTION_ERROR: "Mất kết nối khi tìm tài khoản Zalo của khách.",
  LOOKUP_TIMEOUT: "Zalo không phản hồi khi tìm số điện thoại.",
  ACCOUNT_STATUS_TIMEOUT: "Không kiểm tra được trạng thái nick gửi.",
  SEND_OUTCOME_UNKNOWN: "Chưa xác định Zalo đã nhận tin hay chưa.",
  SEND_UNCONFIRMED: "Zalo chưa xác nhận tin đã gửi.",
  PROVIDER_RATE_LIMITED: "Zalo giới hạn tốc độ. Hệ thống tự tạm nghỉ rồi thử lại.",
  PROVIDER_PROTECTION: "Zalo đang bảo vệ tài khoản. Chiến dịch tự tạm dừng.",
  PROVIDER_AUTH_OR_RESTRICTION: "Nick Zalo bị hạn chế hoặc hết phiên.",
  PROVIDER_TIMEOUT: "Zalo phản hồi quá chậm.",
  PROVIDER_UNKNOWN_ERROR: "Không thể xác minh số điện thoại với Zalo.",
  ACCOUNT_OFFLINE: "Nick Zalo đang mất kết nối.",
  ZALO_SESSION_OFFLINE: "Nick Zalo đang mất kết nối.",
  ZALO_RECONNECTING: "Nick Zalo đang kết nối lại.",
  ZALO_EXPIRED: "Phiên Zalo đã hết hạn.",
  ZALO_ACCOUNT_UNAVAILABLE: "Nick Zalo không khả dụng.",
  CONNECTOR_UNAVAILABLE: "Dịch vụ kết nối Zalo chưa sẵn sàng.",
  LOCAL_LOOKUP_RATE_LIMIT: "Đang chờ giới hạn tra cứu số của hệ thống.",
  LOCAL_RATE_LIMIT: "Đang chờ giới hạn gửi tin của hệ thống.",
  ZALO_LOCAL_LOOKUP_RATE_LIMIT: "Đang chờ giới hạn tra cứu số.",
  ZALO_LOCAL_SEND_RATE_LIMIT: "Đang chờ giới hạn gửi tin.",
  THREAD_TYPE_CONFLICT:
    "Không thể xác minh: cuộc trò chuyện không phải hội thoại cá nhân.",
  SELF_SEND: "Số điện thoại trùng với chính nick đang gửi.",
  INVALID_PROVIDER_USER_ID: "Không thể xác minh: Zalo trả về mã người dùng không hợp lệ.",
  REPEATED_PROVIDER_ERRORS:
    "Nhiều khách liên tiếp lỗi chưa rõ nguyên nhân. Kiểm tra nick gửi rồi tiếp tục.",
  DUPLICATE_ZALO_USER: "Hai số điện thoại trùng một tài khoản Zalo.",
  OWNER_NO_LONGER_ADMIN: "Tài khoản không còn quyền quản trị.",
  INTERNAL_WORKER_ERROR: "Lỗi nội bộ, chiến dịch đã tạm dừng.",
};

const campaignWideReasons = new Set([
  "ADMIN_PAUSED",
  "ADMIN_CANCELLED",
  "PROVIDER_RATE_LIMITED",
  "PROVIDER_PROTECTION",
  "PROVIDER_AUTH_OR_RESTRICTION",
  "ACCOUNT_OFFLINE",
  "ACCOUNT_STATUS_TIMEOUT",
  "ZALO_SESSION_OFFLINE",
  "ZALO_RECONNECTING",
  "ZALO_EXPIRED",
  "ZALO_ACCOUNT_UNAVAILABLE",
  "CONNECTOR_UNAVAILABLE",
  "LOCAL_RATE_LIMIT",
  "LOCAL_LOOKUP_RATE_LIMIT",
  "ZALO_LOCAL_SEND_RATE_LIMIT",
  "ZALO_LOCAL_LOOKUP_RATE_LIMIT",
  "REPEATED_PROVIDER_ERRORS",
  "OWNER_NO_LONGER_ADMIN",
  "INTERNAL_WORKER_ERROR",
]);

const failedStatuses = new Set([
  "NOT_FOUND",
  "SEARCH_RESTRICTED",
  "CANNOT_MESSAGE",
  "SELF_SEND",
  "UNVERIFIED",
  "CONNECTION_ERROR",
  "UNKNOWN_ERROR",
]);

export const isCampaignWideReason = (code: string | null | undefined) =>
  !!code && campaignWideReasons.has(code);

export const isFailedStatus = (status: string) => failedStatuses.has(status);

export const reasonLabel = (code: string | null | undefined) =>
  code ? (reasonLabels[code] ?? code) : "";
