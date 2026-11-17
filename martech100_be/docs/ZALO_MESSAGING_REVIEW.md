# Bàn giao thay đổi Zalo messaging — 2026-10-15

## Kết quả khảo sát

Đã đọc controller, DTO, services inbox/actions/state/sync/query, connector interface, adapter zca-js, connection manager, Prisma schema và các request Frontend trong `martech100_fe/src/app/workspace/zalo` cùng proxy routes. Source sạch trước thay đổi. Không có AGENTS.md trong Backend tại thời điểm khảo sát.

Các phần được giữ: runtime/session và recovery backoff của nick; xác thực JWT toàn cục; quyền theo owner; idempotency ledger; sticker, quote, forward text; listener cập nhật lịch sử; cursor của shared media. Frontend vẫn dùng status file PENDING/SUCCESS/FAILED/UNCERTAIN, nên không đổi các giá trị này thành lowercase.

Vấn đề xác định và xử lý:

| Trước | Sau |
|---|---|
| Multer giữ nhiều file trong RAM trước khi kiểm tra tổng dung lượng | Disk spool riêng, hạn file/count/fields/aggregate ngay khi stream; admission limit; cleanup khi thành công/lỗi/ngắt upload |
| Tên UTF-8 trong multipart dễ bị latin1 mojibake | Giải mã một lần tại biên upload; không giải mã lại metadata provider hoặc header download; giữ dấu, combining marks, emoji, khoảng trắng đầu |
| Chỉ có trạng thái file cuối cùng | Thêm phase và metadata/hash từng file; giữ status cũ; polling qua action ledger |
| Provider đã chấp nhận nhưng persistence lỗi có thể bị hiển thị chưa xác nhận | Bảo toàn message id trong lỗi persistence đã biết; không resend file đã được chấp nhận |
| SDK photo-upload nhận totalSize nhưng thiếu width/height | Đọc kích thước JPEG/PNG/WebP từ header, không giải nén ảnh; truyền metadata tới provider |
| Danh thiếp/rich text chưa nối API | Route + DTO + service + adapter native, dùng ledger có sẵn |
| Chưa có model CRM template/bank | Preset server opt-in theo owner; CRUD DB vẫn được đánh dấu NEEDS IMPLEMENTATION |
| Chưa có download proxy thống nhất giữ filename Unicode | Metadata và stream download theo owner, RFC 8187, allowlist CDN, pin DNS, chặn SSRF, không redirect |
| History chỉ lọc sentAt < before, có thể bỏ sót timestamp trùng | Thêm beforeId và nextCursor, order sentAt/id; giữ query cũ tương thích |

Nguồn kiểm chứng provider là code/types của **package đã cài**: `node_modules/zca-js/dist/apis/{sendMessage,uploadAttachment,sendCard,forwardMessage}.d.ts/.js`. Không dựa vào giả định rằng tên API có nghĩa đã gửi/đã đọc. `sendMessage` có message/attachment ids riêng; file phải có attachment id; sendCard trả msgId; forwardMessage có success/fail. Metadata reference optional tồn tại trong SDK nhưng app chưa lưu đủ dữ liệu để truyền đúng, nên không tự dựng metadata nguồn.

## Kiểm thử và vận hành

- Unit và HTTP integration dùng provider giả lập, bao gồm JWT guard/strategy thật với secret chỉ dành cho test.
- Kiểm tra multipart Unicode thực tế, DOC/XLS/OOXML signatures, large files, file sửa sau preflight, provider rejection, timeout/late confirmation, concurrency admission, replay idempotency và quyền owner khác.
- Download tests không truy cập mạng: kiểm tra DNS pinning, private/reserved IP, HTTP lỗi/redirect, Content-Length và giới hạn bytes thực, RFC 8187, client cancellation.
- Database integration chỉ opt-in `ZALO_TEST_DATABASE_URL` tới database độc lập *_test, dùng rollback, không chạy migration/reset. Chưa có cấu hình này trong phiên làm việc nên test DB được skip.
- Đã chạy Prisma validate, TypeScript noEmit, build Nest và ESLint các file TypeScript thay đổi. Số test cuối cùng được báo trong kết quả bàn giao.
- Không có benchmark throughput/provider hoặc database production. Các số concurrency/bytes là giới hạn kỹ thuật, không phải throughput đo được. SDK vẫn tạo multipart/chunks nội bộ; không tuyên bố upload zero-copy hoặc RAM cố định bằng kích thước một buffer.
- Không có dependency mới, thay đổi schema/index, migration, test gửi thật, thao tác session, restart service, rebuild image, deploy, commit hay push.
- `npm run build` chỉ tạo dist local. Container Backend đang chạy giữ image trước đó; các endpoint mới cần quy trình phát hành được cho phép ở lượt riêng.

## Cấu hình cần có để dùng chức năng tùy chọn

1. ZALO_COMPOSER_PRESETS_JSON: catalog theo owner. Mặc định rỗng; không lấy tài khoản ngân hàng bất kỳ từ request làm preset.
2. ZALO_DOWNLOAD_ALLOWED_HOSTS: hostname CDN chính xác do operator xác nhận. Mặc định download proxy từ chối; không cho phép wildcard hoặc địa chỉ private. Không thay đổi .env thật.
3. ZALO_TEST_DATABASE_URL: chỉ để chạy database test độc lập đã được provision.

Các giới hạn còn lại được ghi trong [API contract](ZALO_MESSAGING_API.md): chưa có CRUD template/bank trong DB, kho file dài hạn, antivirus/transcoder, provider byte-progress hoặc forward media nguyên bản. Zalo runtime hiện thuộc một Backend process; không khởi động thêm instance giữ cùng nick để thử tải. Timeout không chứng minh provider chưa gửi; ledger UNCERTAIN phải được đối soát, không tự retry.

## File thay đổi

Nghiệp vụ và HTTP:

- `src/modules/zalo-inbox/zalo-inbox.controller.ts`
- `src/modules/zalo-inbox/zalo-inbox-actions.service.ts`
- `src/modules/zalo-inbox/zalo-inbox-conversation.service.ts`
- `src/modules/zalo-inbox/zalo-inbox-query.service.ts`
- `src/modules/zalo-inbox/zalo-inbox-sync.service.ts`
- `src/modules/zalo-inbox/zalo-inbox.module.ts`
- `src/modules/zalo-inbox/zalo-composer.controller.ts` (mới)
- `src/modules/zalo-inbox/zalo-composer.service.ts` (mới)
- `src/modules/zalo-inbox/zalo-file.service.ts` (mới)
- `src/modules/zalo-inbox/zalo-filename.ts` (mới)
- `src/modules/zalo-inbox/zalo-files-upload.interceptor.ts` (mới)
- `src/modules/zalo-inbox/zalo-upload-validation.ts`
- `src/modules/zalo-inbox/dto/send-zalo-files.dto.ts`
- `src/modules/zalo-inbox/dto/list-older-zalo-messages.dto.ts`
- `src/modules/zalo-inbox/dto/zalo-composer.dto.ts` (mới)

Adapter/provider:

- `src/modules/zalo-personal/zalo-personal.connector.ts`
- `src/modules/zalo-personal/zca-js-zalo-personal.connector.ts`
- `src/modules/zalo-personal/zalo-personal-connection.manager.ts`
- `src/modules/zalo-personal/zalo-image-metadata.ts` (mới)

Kiểm thử:

- `src/modules/zalo-inbox/zalo-messaging-hardening.spec.ts` (mới)
- `src/modules/zalo-inbox/zalo-upload.http.spec.ts` (mới)
- `src/modules/zalo-inbox/zalo-composer.http.spec.ts` (mới)
- `src/modules/zalo-inbox/zalo-file.service.spec.ts` (mới)
- `src/modules/zalo-inbox/zalo-messaging.integration.spec.ts` (mới)
- `src/modules/zalo-inbox/zalo-upload-validation.spec.ts`
- `src/modules/zalo-inbox/zalo-inbox-query.service.spec.ts`
- `src/modules/zalo-personal/zalo-personal-connection.manager.spec.ts`

Cấu hình/tài liệu: `.env.example`, `docs/ZALO_MESSAGING_API.md` (mới), tài liệu này (mới). Không sửa package.json, lockfile, tsconfig, Prisma schema hoặc source Frontend.
