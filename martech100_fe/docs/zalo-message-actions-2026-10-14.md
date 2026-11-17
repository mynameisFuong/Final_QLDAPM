# Inbox Zalo — thao tác tin nhắn, 14/10/2026

Đã nâng cấp trực tiếp trên Inbox hiện có; giữ lịch sử, sticker, tag, composer và API đang hoạt động. Không thay đổi Backend/database, không commit/push/deploy. Các ảnh tham chiếu Zalo PC không có trong ngữ cảnh truy cập của lần làm việc này; giao diện được triển khai theo yêu cầu chi tiết, không khẳng định khớp từng pixel với ảnh.

## Giao diện và hành vi

- Desktop: thanh icon Reply, Forward, cảm xúc, More xuất hiện khi hover/focus; popup dùng body portal, giới hạn theo visual viewport. Không thêm hàng công cụ vào luồng bố cục của bong bóng.
- Mobile: nút More 44px cạnh bong bóng và nhấn giữ 500ms. Di chuyển hơn 10px hủy nhấn giữ để tiếp tục cuộn. Menu dạng bottom sheet; popup theo vùng nhìn thấy khi bàn phím xuất hiện.
- Reply: tên người gửi/nội dung phía trên composer, hủy trả lời và giữ focus. Enter dùng luồng gửi hiện có, Shift+Enter xuống dòng, giữ bảo vệ IME. Chỉ bật khi metadata `canQuote` và trạng thái kết nối cho phép. Gọi đúng endpoint Reply, không gửi văn bản thông thường thay thế khi Reply bị từ chối.
- Click trích dẫn: đi tới tin gốc đã tải; nếu có provider ID thì tìm thêm trong lịch sử đã đồng bộ, tối đa 1.000 tin cũ mỗi lần. Không đoán provider ID thành database ID, không tự đồng bộ/ghi dữ liệu. Khi tin gốc thiếu metadata hoặc chưa được đồng bộ, hiển thị thông báo đúng tình trạng.
- Forward: tìm kiếm, chọn nhiều hội thoại/người/nhóm cùng nick nguồn, xem trước. Gửi tuần tự qua API đơn người nhận, dùng request ID riêng cho từng cặp tin/người nhận. Theo dõi phần đã xác nhận; thử lại không gửi lại phần thành công và giữ request ID cho phần chưa rõ kết quả. Chỉ báo thành công toàn bộ sau xác nhận đúng tin nguồn, đúng người nhận và provider message ID. Không hỗ trợ chuyển tiếp media khi Backend công bố không hỗ trợ.
- More: Copy với phản hồi clipboard thật, Ghim/Bỏ ghim có trạng thái, Chọn nhiều, Chi tiết dữ liệu thật, Tùy chọn khác, Thu hồi với mọi người chỉ cho tin tự gửi, Xóa phía tôi với xác nhận riêng. Các thao tác ghi bị giới hạn theo quyền hiện có.
- Chọn nhiều: checkbox theo hội thoại và thanh Copy/Forward/Xóa phía tôi. Danh sách tin cho thao tác hàng loạt được chụp lại khi mở xác nhận để phản hồi xóa từng tin không làm mất các tin còn lại trong tác vụ.
- Chi tiết: người gửi, thời gian, loại, ID, nội dung, trạng thái lịch sử và ghim từ dữ liệu hiện có. Không tạo thông tin giao nhận giả.
- Submenu chuyển sang cùng bề mặt popup có nút quay lại, tránh menu con mở ngoài cạnh màn hình. Escape, click ngoài, điều hướng bằng Arrow/Home/End và giữ focus trong modal.

## Đối chiếu API thực tế

Phiên localhost hiện có đã xác minh `GET /api/auth/me` HTTP 200. `GET /api/zalo/inbox` HTTP 200 trả 158 hội thoại tại thời điểm đầu kiểm tra; dữ liệu thay đổi theo phiên local. `GET /api/zalo/inbox/capabilities` HTTP 200 xác nhận các khả năng bên dưới. Đã đọc controller/DTO/service Backend để đối chiếu hợp đồng, chỉ sửa source Frontend.

| Chức năng | Backend `/api/v1` | Phạm vi/thông tin xác nhận |
| --- | --- | --- |
| Reply | `POST /inbox/zalo/messages/:messageId/reply` | `{requestId,message}`; yêu cầu quoteData gốc, trả `sent:true` và provider messageId |
| Forward | `POST /inbox/zalo/messages/:messageId/forward` | `{requestId,confirm:true,destinationConversationId}`; native text, cùng account, một đích/request |
| Cảm xúc | `POST /inbox/zalo/messages/:messageId/reaction` | Luồng cảm xúc hiện có; không click gửi cảm xúc thật trong kiểm thử |
| Ghim | `POST/DELETE /inbox/zalo/messages/:messageId/pin` | Lưu nội bộ MARTECH theo người dùng; không phải ghim native Zalo |
| Danh sách ghim | `GET /inbox/zalo/conversations/:conversationId/pins` | Trạng thái ghim và vị trí tin thật |
| Xóa phía tôi | `POST /inbox/zalo/messages/:messageId/recall` | `mode:ONLY_ME`, yêu cầu `confirm:true`, chỉ cập nhật UI sau hiddenForSelfAt |
| Thu hồi | Cùng endpoint `/recall` | `mode:EVERYONE`, riêng tin tự gửi; giữ chức năng thu hồi thành viên hiện có |
| Nhắc hẹn | `POST /inbox/zalo/conversations/:conversationId/reminders` | `{requestId,title,startsAt,repeat:0}`; UTC ISO; yêu cầu `confirmed:true`, đúng conversation/account và reminderId |
| Context tin gốc | `GET /inbox/zalo/conversations/:conversationId/messages/:messageId/context` | ID hàng Backend; lịch sử cũ dùng GET `/messages?before=...&limit=100` |

Thêm frontend proxy `/api/zalo/inbox/conversations/:conversationId/reminders`; whitelist trường DTO. Không thêm endpoint Backend.

## Backend còn thiếu

| Chức năng | Tình trạng | Hợp đồng cần bổ sung (đề xuất, chưa triển khai) |
| --- | --- | --- |
| Đánh dấu tin nhắn | Chưa có API/trạng thái persisted; menu ghi “Chưa được hỗ trợ” | `PUT/DELETE /inbox/zalo/messages/:messageId/bookmark`, GET danh sách/trạng thái theo người dùng; trả messageId, bookmarked và thời điểm sau lưu thành công. Kiểm tra ownership/account, cập nhật SSE |
| My Documents | Chưa có API; không lưu tạm vào localStorage để giả chức năng | `POST /inbox/zalo/messages/:messageId/documents` với requestId; GET danh sách tài liệu theo chủ sở hữu; trả documentId/messageId sau lưu. Cần quyền, xử lý attachment/URL hết hạn, chống trùng request |
| Forward media/reference | Capabilities `forwardMedia/forwardReference.supported:false` | API chuyển tiếp theo từng loại media và xác nhận provider ID; công bố capability sau hỗ trợ thật |
| Reply metadata/history thiếu | Endpoint có thật nhưng một số tin chưa có quoteData/tin gốc trong lịch sử | Backend cần giữ metadata provider chính xác khi ingest. Có thể bổ sung GET context theo provider ID + sender ID, luôn scope conversation/account, để tránh giới hạn quét 1.000 tin |

Nhắc hẹn native hiện có không lưu quan hệ với messageId; UI nói rõ tạo nhắc hẹn trong hội thoại từ nội dung chọn. Nếu cần quan hệ bền vững với tin gốc, Backend cần bổ sung trường và lưu liên kết.

## Kiểm thử và ảnh

Kết quả bản sửa cuối: **146/146 kiểm tra đạt** — mỗi trình duyệt 14 kiểm tra ở 1440/1024px và 15 kiểm tra ở 430/390/375px. Build production, TypeScript, ESLint các file sửa và `git diff --check` đạt. Không có lỗi tràn ngang hoặc runtime trong các ca cuối. Kiểm tra bổ sung tin tự gửi đã phát hiện và sửa chồng lấn giữa More/checkbox; kiểm tra WebKit đã xác nhận luồng menu → cảm xúc và focus Reply sau đóng popup.

Chạy `node tools/ui-audit/zalo-message-actions.mjs` với `AUDIT_BASE_URL` và phiên local đã xác minh. Chromium/WebKit tại 1440, 1024, 430, 390, 375px; chỉ dữ liệu Zalo thật, không fixture hội thoại/tin nhắn/capabilities. Request browser ghi dữ liệu được đáp ứng cục bộ bằng 409 để kiểm tra luồng lỗi. Không gửi tin, xóa, ghim, tạo nhắc hẹn hoặc thay đổi dữ liệu thật.

- [Kết quả cuối](../artifacts/ui-audit/zalo-actions/results.json) chứa từng assertion, request đã chặn và giới hạn dữ liệu.
- [Desktop hover](../artifacts/ui-audit/zalo-actions/chromium-1440-hover.png), [Desktop menu](../artifacts/ui-audit/zalo-actions/chromium-1440-menu.png).
- [Mobile menu WebKit](../artifacts/ui-audit/zalo-actions/webkit-390-menu.png), [Forward nhiều người nhận](../artifacts/ui-audit/zalo-actions/webkit-390-forward.png), [Reply](../artifacts/ui-audit/zalo-actions/webkit-390-reply.png).
- Thư mục ảnh: `artifacts/ui-audit/zalo-actions/`, có các trạng thái menu/submenu/details/reply/forward/batch/xác nhận xóa và viewport giảm chiều cao.

Kết quả thành công của thao tác ghi trên Zalo thật **không được thử end-to-end**, theo yêu cầu không gửi/xóa dữ liệu. Đã nối API có thật, đối chiếu hợp đồng xác nhận và kiểm tra rằng phản hồi từ chối không tạo thành công giả. Ghim/đánh dấu/My Documents không được giả lập để chụp trạng thái thành công. WebKit + pointer events/viewport thấp mô phỏng thao tác Mobile; chưa dùng iPhone vật lý. Các lỗi 409 trong ảnh là guard kiểm thử, không phải lỗi Backend.

Trong dữ liệu chọn cho ma trận cuối, không có trích dẫn với provider ID khớp tin gốc đã tải để khẳng định coverage cho mọi liên kết trích dẫn lịch sử. Ca Reply đã mở trích dẫn composer và click đi tới tin đang trả lời; giới hạn metadata của trích dẫn lịch sử được ghi riêng trong JSON. Ảnh `*-failure.png` là bằng chứng các vòng sửa trước; kết quả cuối tham chiếu `results.json`, không dùng các ảnh này làm ảnh nghiệm thu.

Build, TypeScript và ESLint các file sửa được kiểm tra sau thay đổi. Không công bố ảnh/dữ liệu local ra bên ngoài.
