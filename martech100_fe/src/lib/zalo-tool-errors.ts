const messages: Record<string, string> = {
  UNSUPPORTED: "Chức năng này chưa được API Zalo hỗ trợ.",
  GROUP_MEMBERSHIP_REQUIRED:
    "Nick Zalo này chưa được xác nhận là thành viên nhóm. Kiểm tra lại thành viên trên Zalo rồi tải lại.",
  GROUP_PERMISSION_UNKNOWN:
    "Chưa xác minh được quyền trong nhóm từ Zalo. Vui lòng tải lại sau.",
  GROUP_CREATE_PERMISSION_DENIED:
    "Cài đặt nhóm không cho phép nick này tạo bình chọn hoặc nhắc hẹn.",
  ZALO_ACCOUNT_OFFLINE:
    "Nick Zalo đang ngoại tuyến. Kết nối lại tài khoản trước khi thao tác.",
  ZALO_READ_TIMEOUT: "Zalo phản hồi chậm. Vui lòng tải lại sau.",
  ZALO_API_ERROR:
    "Zalo chưa trả được dữ liệu. Vui lòng tải lại sau; không có dữ liệu giả thay thế.",
  ZALO_CONFIRMATION_INVALID:
    "Zalo chưa xác nhận kết quả hợp lệ. Kiểm tra trạng thái trước khi thử lại.",
  ZALO_CONFIRMATION_UNKNOWN:
    "Chưa xác định được kết quả trên Zalo. Không gửi lại bằng mã mới.",
  POLL_NOT_IN_VERIFIED_GROUP_WINDOW:
    "Không tìm thấy bình chọn trong trang nhóm đã xác minh. Hãy tải lại danh sách.",
  REMINDER_NOT_IN_VERIFIED_THREAD_WINDOW:
    "Không tìm thấy nhắc hẹn trong trang đã xác minh. Hãy tải lại danh sách.",
};

export function zaloToolErrorMessage(
  code: string | undefined,
  fallback: string,
): string {
  return (code && messages[code]) || fallback;
}
