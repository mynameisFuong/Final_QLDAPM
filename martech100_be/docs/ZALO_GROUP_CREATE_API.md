# Zalo Personal: tạo nhóm — contract Frontend

Base: `/api/v1`. Bearer JWT bắt buộc. Tài khoản cá nhân chỉ thuộc JWT owner; không có quyền tạo nhóm hộ user khác, kể cả admin.

## Chọn tài khoản và thành viên

- `GET /integrations/zalo-personal/accounts`: chọn nick `connected=true`.
- `GET /inbox/zalo/groups/member-candidates?sourceAccountId=<UUID>&q=<ít nhất 2 ký tự>&page=1&limit=20`: `items[{friendId,userId,name,avatarUrl}]`, `pagination{page,limit,hasMore}`. Chỉ danh bạ đã đồng bộ của nick nguồn. Khi cần, dùng chức năng đồng bộ danh bạ hiện có trước khi chọn.

## Tạo nhóm thật

`POST /inbox/zalo/groups`, JSON:

```json
{"sourceAccountId":"<UUID nick nguồn>","requestId":"<UUID v4 giữ nguyên khi kiểm tra/retry>","confirm":true,"name":"Nhóm chăm sóc khách hàng","memberIds":["<UID Zalo đã chọn từ candidates>"]}
```

Tên được trim, 1–100 ký tự. 1–50 UID số dương duy nhất, không chứa chính nick nguồn. **50 là giới hạn batch của ứng dụng**, không phải quota nhóm Zalo. zca-js 2.2.0 chỉ công bố tối thiểu một thành viên khi tạo; không cung cấp API quota trước tạo. Zalo quyết định giới hạn thực tế theo tài khoản/quyền. Khi thêm vào nhóm đã có, Backend kiểm tra `maxMembers` từ thông tin nhóm nếu provider trả về.

HTTP 200:

```text
{
  confirmed: true, action: "CREATE", sourceAccountId, groupId, conversationId,
  succeededMemberIds: string[], failedMemberIds: string[], partial: boolean,
  syncStatus: "SYNCED" | "METADATA_PENDING",
  group: null | {
    groupId, name: string|null, avatarUrl: string|null,
    totalMembers: number, maxMembers: number|null,
    members: [{userId, displayName: string|null, avatarUrl: string|null, isAdmin: boolean|null}]
  }
}
```

`confirmed` chỉ xuất hiện sau groupId hợp lệ từ Zalo; danh sách thành công/thất bại lấy từ provider, có thể thất bại một phần. `group` chỉ chứa metadata đọc thực tế; `METADATA_PENDING` không giả lập tên/avatar/danh sách thành viên trong response. Inbox vẫn được upsert bằng khóa `(accountId, groupId)`, không xóa/sửa lịch sử tin nhắn.

FE dùng `conversationId` mở `/workspace/zalo?conversation=<conversationId>`, tải lại danh sách Inbox (cũng có SSE `conversation:update`). Lấy thông tin nhóm: `GET /inbox/zalo/groups/:conversationId`. Nhắn tin bằng API cũ `POST /inbox/zalo/messages` với `{accountId:sourceAccountId,threadId:groupId,message,requestId}`; không tạo luồng gửi mới.

## Retry, timeout và lỗi

- `POST /inbox/zalo/groups/reconcile`: nhận nguyên payload tạo nhóm (không tạo nhóm), kiểm tra owner và hash khớp ledger. GET `/inbox/zalo/actions/:requestId` tự đối soát khi đã có intent. Tác vụ legacy thiếu intent trả `LEGACY_ACTION_CONTEXT_MISSING`; FE có thể gửi payload đã lưu từ sessionStorage đến endpoint reconcile.
- Đối soát legacy chỉ nhận thành công khi có đúng một nhóm khớp tài khoản tạo, tập thành viên chính xác và thời điểm tạo từ -5s đến +120s quanh tác vụ. Tên chỉ là bộ lọc; không có nhóm khớp hoặc metadata thiếu => `UNCERTAIN`, không kết luận FAILED. Nếu đã có receipt provider thì dùng đúng groupId đã xác nhận. `GROUP_NOT_VERIFIED`, `GROUP_MATCH_AMBIGUOUS`, `GROUP_RECONCILIATION_UNAVAILABLE`, `ZALO_ACCOUNT_OFFLINE` có `canReconcile:true`; không retry lệnh tạo.
- Provider trả mã lỗi xác định => ledger `FAILED`, giữ `providerCode` và lý do; không dùng việc danh sách nhóm rỗng để suy ra thất bại. API tạo mới lưu intent trước lời gọi SDK; thành viên provider chưa báo kết quả nằm ở `unknownMemberIds`, không gán thành công giả.

- Luôn giữ cùng `requestId` và nguyên payload (kể cả thứ tự memberIds) cho cùng thao tác, tương thích ledger hiện có. Thành công được replay; đang chạy/không chắc chắn/khác payload trả 409. Không tự đổi UUID để thử lại.
- `GET /inbox/zalo/actions/:requestId`: `{requestId,status,result,updatedAt}`. Receipt lưu groupId ngay sau provider xác nhận, trước khi đồng bộ metadata/Inbox. Nếu HTTP timeout nhưng provider hoàn tất muộn, result vẫn có thể được cập nhật; không gọi tạo lại.
- Timeout HTTP 20 giây; đọc metadata tối đa 5 giây. SDK không hủy được createGroup đang chạy: khóa tài khoản được giữ đến khi lời gọi thực tế kết thúc, không retry provider tự động.
- 400: DTO/thành viên không hợp lệ, `MEMBER_NOT_IN_SOURCE_ACCOUNT`, `GROUP_MEMBER_LIMIT`. 401: JWT. 403: provider từ chối quyền. 404: tài khoản/hội thoại ngoài phạm vi hoặc không tồn tại. 409: idempotency/thao tác đang chạy. 422: connector không hỗ trợ. 429: rate limit. 502: provider không xác nhận. 503: offline/timeout/lỗi đồng bộ. Nick đang `RECONNECTING` **không** tính là offline — lệnh chờ phiên đăng nhập lại rồi chạy; xem mục 8 của `ZALO_MESSAGING_API.md`.
- `GROUP_SYNC_FAILED` hoặc `GROUP_RECEIPT_PERSISTENCE_FAILED` có `confirmed:true,groupId,sourceAccountId`; đây là lỗi lưu cục bộ **sau** khi Zalo tạo nhóm. Không tạo lại; xem action và dùng `POST /inbox/zalo/sync` với `{accountId:sourceAccountId}` để khôi phục Inbox khi DB/provider khả dụng.
- Không có exactly-once xuyên Zalo/DB nếu process chết giữa provider xác nhận và ghi receipt. Không suy diễn timeout là thất bại; kiểm tra nhóm thực tế trước thao tác tạo mới. Khóa concurrency là trong một process Backend; requestId có ledger unique trong DB.

## Khả năng connector

READY trong source: createGroup, addUserToGroup, getGroupInfo, tên/avatar/thành viên, quản trị nhóm và nhắn tin nhóm qua session hiện tại. Thêm thành viên: `POST /inbox/zalo/groups/:conversationId/members` với `{requestId,confirm:true,memberIds}`. Không đổi thư viện, không tạo nhóm trên DB trước khi Zalo xác nhận. Chưa có quota tạo nhóm được truy vấn trước lời gọi hoặc bảo đảm thành viên được thêm khi bị giới hạn quyền riêng tư/provider.

Kiểm thử dùng provider giả lập; không tạo nhóm thật. Không migration/schema change. Chưa cập nhật image Docker trong đợt này.
