# Zalo messaging — contract bàn giao Frontend

Ngày: 2026-10-15. Backend NestJS, Prisma, MariaDB; provider **zca-js 2.2.0** đang cài trong source.

`READY` bên dưới nghĩa là đã có implementation và kiểm thử trong working tree. Không có thao tác deploy/rebuild/restart Docker trong đợt thay đổi này; image đang chạy chưa tự nhận code mới. Không có migration hoặc thay đổi schema.

## 1. Kiến trúc và phạm vi quyền

- Base URL `/api/v1/inbox/zalo`, Bearer JWT, validation whitelist + reject unknown fields.
- `ZaloInboxController` giữ các route cũ; `ZaloComposerController` bổ sung route mới. Nghiệp vụ trong actions/composer/file services; gửi qua connector → connection manager → API của zca-js.
- Zalo cá nhân hiện thuộc **một user**, không phải tài nguyên chia sẻ theo organization. Mọi route mới tìm hội thoại/tin nhắn qua `account.userId = JWT.user.id`; không nhận `ownerId`/`workspaceId` tùy ý. User khác, kể cả cùng workspace, không được đọc/gửi/tải file của nick này. Không mở rộng quyền cho admin/supervisor.
- `conversationId` và `messageId` trong URL là UUID nội bộ. `messageId` trong kết quả gửi là id **provider**, không dùng thay UUID nội bộ để truy vấn lịch sử.
- Nội dung file không lưu DB. Bảng action chỉ chứa hash, tên, MIME, dung lượng và kết quả; lịch sử giữ metadata/URL provider.

## 2. Ma trận chức năng

| Chức năng | Phân loại | Contract / giới hạn |
|---|---|---|
| Văn bản, Unicode, emoji, mentions | READY | `POST messages`; route cũ giữ nguyên |
| Preflight file | READY | `POST files/validate`, không gửi provider |
| Nhiều file / ảnh | READY | `POST files`, tối đa 5; gửi tuần tự |
| Sticker | READY | `POST conversations/:id/stickers`; nên luôn có requestId |
| Danh thiếp Zalo | READY | `POST conversations/:id/contact-card` → native sendCard |
| Định dạng văn bản | READY | `POST conversations/:id/rich-text` → native styles |
| Trả lời / quote | READY | `POST messages/:id/reply`, dùng metadata gốc đã lưu |
| Chuyển tiếp văn bản | READY | `POST messages/:id/forward`, cùng nick nguồn |
| Mẫu văn bản / chèn tài khoản ngân hàng | READY | Preset server cấu hình theo owner; không chuyển tiền |
| Metadata file / tải có kiểm tra quyền | READY | Các route file dưới đây; tải CDN cần allowlist |
| Lịch sử phân trang | READY | before + beforeId, không mất tin có cùng timestamp |
| CRUD mẫu CRM / tài khoản ngân hàng trong DB | NEEDS IMPLEMENTATION | Source chưa có model; cần thiết kế quyền và review migration riêng. Preset cấu hình đáp ứng gửi ngay trong phạm vi không đổi schema |
| Phần trăm upload tới provider | PROVIDER UNSUPPORTED | SDK không cung cấp callback byte-progress cho luồng sendMessage này |
| Chuyển tiếp media nguyên bản | PROVIDER UNSUPPORTED | forwardMessage hiện hỗ trợ nội dung text; không đổi thành gửi bản sao rồi gọi là forward |
| Forward reference | NEEDS IMPLEMENTATION | SDK có optional reference, nhưng app chưa lưu đủ metadata gốc logSrcType/fwLvl để truyền chính xác; API hiện không nhận reference tự khai |
| HTML / Markdown tùy ý | PROVIDER UNSUPPORTED | Chỉ styles do zca-js định nghĩa; không gửi HTML giả |
| Cuộc gọi, danh sách toàn bộ sticker pack/recent/favourite | PROVIDER UNSUPPORTED | Connector hiện tại không có API phù hợp |

Provider có thêm giới hạn file động theo tài khoản (`sharefile.restricted_ext_file`, max_size); validation local không đảm bảo provider chấp nhận. `sent` chỉ là provider xác nhận message id, **không** có nghĩa đã nhận/đã đọc.

## 3. Kiểm tra và gửi file

`POST files/validate` và `POST files`: multipart/form-data.

| Field | Kiểu | Bắt buộc |
|---|---|---|
| files | 1–5 file, cùng tên field `files` | Có |
| conversationId | UUID v4 nội bộ | Có |
| requestId | UUID v4 | Có |
| confirm | chuỗi `true` | Có |

Các trường requestId và confirm chỉ bắt buộc cho `POST files`; `POST files/validate` chỉ nhận files + conversationId. Frontend phải để browser tự đặt Content-Type/boundary. Chỉ gọi `files` sau thao tác xác nhận của user. Preflight không tạo action hoặc gửi provider, không lưu file để tái sử dụng: lúc gửi cần upload lại và backend kiểm tra lại toàn bộ lô.

Giới hạn: 25 MiB/file (có thể hạ bằng ZALO_UPLOAD_MAX_FILE_BYTES); 50 MiB/lô; tối đa 4 request upload/validation đồng thời mỗi process, 2 lô gửi đồng thời, một file đang gửi trong mỗi lô. Request upload chậm bị đóng sau 120 giây. File multipart được stream vào thư mục OS temp riêng, tên ngẫu nhiên, xóa khi hoàn thành/lỗi; không public static thư mục này.

Nếu process/OS bị kill cưỡng bức, cleanup request không chạy; operator cần chính sách dọn OS temp theo tuổi file sau khi xác định không có request sử dụng. Backend không tự xóa thư mục session, volume hoặc dữ liệu người dùng.

MIME/extension cho phép: JPEG (.jpg/.jpeg), PNG, WebP, GIF, MP4, PDF, ZIP, DOCX/XLSX/PPTX, DOC/XLS dạng CFB, TXT UTF-8. Kiểm tra chữ ký, ZIP central directory và entry Office, directory stream CFB cho Word/Excel. Ảnh photo-upload JPEG/PNG/WebP phải có kích thước header hợp lệ, tối đa 40 megapixel và 16384 px mỗi chiều. GIF đi theo file route của SDK; không hứa chuyển thành sticker/ảnh động inline. Không có transcoder hoặc antivirus; kiểm tra định dạng không phải xác nhận file sạch mã độc.

Nếu browser gửi MIME trống hoặc application/octet-stream, backend chỉ suy ra MIME chuẩn khi extension thuộc allowlist và nội dung khớp. MIME cụ thể nhưng không khớp nội dung vẫn bị từ chối.

Tên Unicode được giữ, bao gồm dấu tiếng Việt, dạng combining và emoji. Backend sửa tên UTF-8 bị multipart parser đọc như latin1 khi có phép giải mã UTF-8 hợp lệ; không normalize/loại bỏ dấu. Tên có ký tự điều khiển, đường dẫn, ký tự không an toàn trên Windows, bidi-control, dấu chấm/khoảng trắng cuối hoặc quá 240 byte UTF-8 bị từ chối. File gửi với tên gốc, không dùng tên gốc làm đường dẫn local.

Response preflight `200`:

```json
{"valid":true,"conversationId":"uuid","files":[{"index":0,"filename":"Hợp đồng Nguyễn Ánh.pdf","contentType":"application/pdf","size":12345,"sha256":"64-hex","phase":"pending"}]}
```

Response gửi `200`:

```json
{"conversationId":"uuid","sourceAccountId":"uuid","files":[{"index":0,"filename":"Hợp đồng Nguyễn Ánh.pdf","contentType":"application/pdf","size":12345,"sha256":"64-hex","status":"SUCCESS","phase":"sent","messageId":"provider-id","errorCode":null,"retrySafe":false}]}
```

- Field cũ `status` giữ `PENDING | SUCCESS | FAILED | UNCERTAIN`, để FE hiện tại tiếp tục hoạt động.
- Field mới `phase`: `pending → uploading → sending → sent | failed`. `uploading` là bước load/kiểm tra file đã spool; `sending` bao gồm upload + send bên provider vì SDK gộp hai bước. Không suy diễn phần trăm hay xác nhận gửi từ phase.
- `sent`/`SUCCESS` chỉ khi có message id provider hợp lệ. `errorCode=LOCAL_PERSISTENCE_FAILED` có thể đi kèm sent nếu provider đã chấp nhận nhưng lưu lịch sử lỗi; không gửi lại.
- Lỗi một file dừng lô: file trước giữ kết quả, file sau chưa bắt đầu giữ pending. File chưa rõ kết quả có status UNCERTAIN, phase failed và CONFIRMATION_UNKNOWN. `retrySafe=false` giữ chính sách không tự resend.
- Các file được preflight hết trước khi bắt đầu gửi; một file không hợp lệ khiến cả lô bị từ chối trước provider.
- Sau timeout HTTP, request provider có thể vẫn đang chạy; giữ slot đến khi công việc thật kết thúc. Nếu có xác nhận muộn, cập nhật file tương ứng nhưng không bắt đầu file kế tiếp. Không disconnect nick để hủy upload.

## 4. Idempotency và polling

`GET actions/:requestId` trả `{requestId,status,result,updatedAt}`. Kết quả trong `result` là response gửi, có metadata từng file. Gửi lại cùng owner + requestId + payload đã SUCCESS trả kết quả cũ; khác payload hoặc PENDING/UNCERTAIN trả 409 và **không** gọi provider lần hai. Unique constraint có sẵn xử lý hai request cạnh tranh.

Action PENDING không cập nhật trên 120 giây được trả thành UNCERTAIN (có thể process đã restart). File gửi có timeout 45 giây × số file, tối đa 120 giây; composer/card mặc định 15 giây. PENDING/UNCERTAIN không được retry mù quáng hoặc đổi requestId tự động; kiểm tra lịch sử và hỏi user trước quyết định gửi mới. Ledger không thể đảm bảo exactly-once khi provider không có idempotency key: cửa sổ provider nhận nhưng DB hỏng được biểu diễn là chưa chắc chắn.

FE phải giữ requestId nếu request bị mất mạng. Không tạo UUID mới khi bấm kiểm tra lại. Các thao tác gửi mới qua action chịu hạn 10 action/user/phút; sendMessage còn có hạn 10 lần/nick/phút sẵn có. Recovery kết nối giữ backoff hiện tại; không thêm vòng retry cho send.

## 5. Danh thiếp, định dạng và preset

`POST conversations/:conversationId/contact-card`, JSON:

```json
{"requestId":"uuid-v4","contactUserId":"123456789","phoneNumber":"+84901234567"}
```

phoneNumber không bắt buộc; contactUserId là UID Zalo của danh thiếp. Native provider gọi getQR rồi sendCard, không tự tra số điện thoại hay gửi một ảnh thay danh thiếp. `200`: `{sent:true,messageId,conversationId,syncStatus:"LISTENER_PENDING"}`. Listener tạo metadata lịch sử. Connector không có sender này trả 422, không giả lập.

`POST conversations/:conversationId/rich-text`, JSON:

```json
{"requestId":"uuid-v4","message":"Xin chào Nguyễn Ánh","styles":[{"start":0,"len":8,"st":"b"}]}
```

`200`: `{sent:true,messageId,conversationId,styles,errorCode:null}`. Tối đa 4000 ký tự, 100 style. Offset/len là UTF-16 như JS String, không byte UTF-8; không được cắt đôi surrogate pair. Không trim trước gửi vì làm lệch offset. Các st: b, i, u, s, c_db342e, c_f27806, c_f7b503, c_15a85f, f_13, f_18, lst_1, lst_2, ind_$. Chỉ ind_$ cho phép indentSize (1–8). Có thể chồng style theo ngữ nghĩa SDK. Lịch sử định dạng đầy đủ lấy qua listener/provider metadata; không thêm cột DB cho style.

`GET composer-presets`: `{items:[{id,kind:"template"|"bank",label,text}]}`, chỉ trả preset owner hiện tại.

`POST conversations/:conversationId/presets`, JSON:

```json
{"requestId":"uuid-v4","kind":"bank","presetId":"billing-main"}
```

Gửi chính xác text cấu hình phía server, không cho request thay text/số tài khoản của preset. Kết quả như rich-text (styles rỗng). Cấu hình opt-in qua `ZALO_COMPOSER_PRESETS_JSON`, mặc định []:

```json
[{"ownerId":"00000000-0000-4000-8000-000000000001","id":"billing-main","kind":"bank","label":"Thông tin thanh toán","text":"Ngân hàng: <đã cấu hình>\nSTK: <đã cấu hình>\nChủ tài khoản: <đã cấu hình>"}]
```

Đây là catalog cấu hình server, chưa phải CRUD template trong CRM. Không tự chèn dữ liệu khách hàng, biến template, tra cứu ngân hàng hoặc xác minh chủ tài khoản. Không ghi nội dung preset vào log. Preset sai cấu hình trả 503 PRESETS_CONFIG_INVALID; không thuộc owner trả 404.

## 6. Giữ nguyên API có sẵn

| API | Request | Response chính |
|---|---|---|
| POST messages | JSON `{accountId,threadId,message,requestId?,mentions?,origin?}` hoặc multipart một file | Có requestId: SEND_ATTEMPT (SENDING/SENT/FAILED/UNCERTAIN); không có: `{sent,messageId}` |
| POST conversations/:id/stickers | `{id,cateId,type,requestId?}` | Nhánh idempotent: `{sent,messageId,conversationId,sourceAccountId,mode,syncStatus}` |
| POST messages/:id/reply | `{requestId,message}` | `{sent,messageId,conversationId,replyToMessageId}` |
| POST messages/:id/forward | `{requestId,confirm:true,destinationConversationId}` | `{forwarded:true,mode:"NATIVE_TEXT",messageId,sourceMessageId,destinationConversationId,syncStatus}` |
| GET stickers/search | accountId,q,limit | Kết quả tìm sticker provider, có cache/rate limit sẵn có |
| GET conversations/:id/shared | bucket,limit,cursor | Phân trang metadata file/ảnh/video/link đã đồng bộ |
| GET conversations/:id/messages | before ISO timestamp,limit?,beforeId? | `{messages,hasMore,nextCursor:{before,beforeId}|null}` |

Legacy single-file `messages` cũng dùng disk spool và cùng validation file. Với upload mới, ưu tiên files để có trạng thái từng file/idempotency bắt buộc. Dùng requestId cho sticker/text để không mất bảo vệ retry; nhánh legacy không requestId được giữ để tương thích.

Pagination mới thêm beforeId optional, thứ tự sentAt DESC, id DESC; FE cũ chỉ gửi before vẫn chạy theo ngữ nghĩa cũ. Lần tải tiếp dùng nguyên nextCursor; lần đầu có thể lấy timestamp/messageId của tin cũ nhất đang hiển thị. Query lấy limit+1, không COUNT và không query riêng cho từng message. Giữ index hiện có (conversationId,sentAt); không tự thêm index khi chưa có EXPLAIN/benchmark chứng minh cần.

## 7. Metadata và tải file

- `GET messages/:messageId/file-metadata`: `{messageId,filename,contentType,size,downloadPath}`. Không trả URL CDN từ route mới này.
- `GET messages/:messageId/file`: stream file qua backend sau kiểm tra owner và trạng thái tin (không deleted/hidden/recalled). Không có URL provider thì 404.
- Header: Content-Type application/octet-stream; X-Content-Type-Options nosniff; Cache-Control private,no-store; Content-Disposition attachment với ASCII fallback + `filename*=UTF-8''...` (RFC 8187).
- Phải cấu hình `ZALO_DOWNLOAD_ALLOWED_HOSTS`: các **hostname CDN chính xác** được operator kiểm tra từ provider, phân tách dấu phẩy. Mặc định chặn tải CDN (503 DOWNLOAD_HOST_NOT_ALLOWED), không wildcard. Không sửa .env thật trong đợt này.
- Chỉ HTTPS/443, không URL credentials, không forward cookie/JWT, không redirect; DNS pinning và chặn địa chỉ private/loopback/link-local/reserved, kiểm tra IPv4/IPv6. Tối đa 8 download/process, 50 MiB/file và giới hạn thời gian DNS/connect/body riêng 30 giây. Stream có backpressure, hủy upstream khi client ngắt.
- URL CDN có thể hết hạn; không tự reconnect hoặc gửi lại tin để lấy URL. Chưa có kho lưu file dài hạn riêng. Route shared/lịch sử cũ vẫn giữ metadata/URL như trước để không phá Frontend.

## 8. Trạng thái kết nối — `RECONNECTING` **không phải lỗi**

Quy tắc chung cho mọi API dùng Zalo. Nguồn sự thật trong source: `src/modules/zalo-personal/zalo-connection-status.ts`.

Một nick ở `RECONNECTING` nghĩa là đang đăng nhập lại (sau restart tiến trình, sau khi socket rớt, hoặc recovery policy đang thử lại). Không có gì hỏng và không cần người dùng làm gì — trạng thái này tự hết, thường trong vài giây.

Vì vậy **không request nào được fail chỉ vì nick đang `RECONNECTING`**:

- Route đọc (danh sách hội thoại, chi tiết, dashboard, state): trả dữ liệu đã lưu kèm trạng thái, không ném lỗi.
- Route ghi (gửi tin, reaction, thu hồi, thao tác nhóm, kết bạn, bulk): chờ phiên đăng nhập lại xong rồi chạy bình thường. Việc chờ nằm ở một chỗ duy nhất — `ZaloPersonalConnectionManager.awaitConnectedRuntime` — nên mọi caller đều thừa hưởng.
- Mã `ZALO_RECONNECTING` không còn được ném ra nữa (hằng số giữ lại chỉ để client cũ vẫn nhận ra chuỗi). Nó cũng đã bị gỡ khỏi `OFFLINE_CODES` của bulk: một dòng gặp nick đang reconnect là *retryable*, không phải gửi thất bại.

| Trạng thái | `usable` | Hành vi |
|---|---|---|
| `connected` | `true` | Chạy ngay |
| `reconnecting` | `true` | Chờ relogin (tối đa `ZALO_RECONNECT_GRACE_MS` = 15s) rồi chạy |
| `connecting`, `waiting_for_qr_scan` | `false` | Chưa có phiên nào để dùng |
| `expired`, `error`, `auth_required`, `disconnected` | `false` | 503 — cần quét lại QR |

Payload nào có trạng thái nick cũng kèm `usable: boolean`: `GET /connection` (`ZaloPersonalConnectionResponse`), mỗi phần tử của `listAccounts` (`ZaloPersonalAccount`), `account` trong chi tiết hội thoại, và webhook `zalo.connection.updated`. Frontend nên lái "có gửi được không" theo `usable`, không theo `connected`, và **không** render `reconnecting` như một lỗi hay khóa ô soạn tin.

Trường hợp duy nhất còn fail: relogin không xong trong 15s. Lúc đó lỗi trả về phản ánh trạng thái thật bên dưới (`ZALO_SESSION_OFFLINE`/`ZALO_EXPIRED`), không phải "đang kết nối lại".

## 9. Lỗi

Global filter giữ envelope `{statusCode,path,timestamp,message,error?,reason?,details?}`; message validation có thể là string[]. Đọc HTTP status và error khi có, không match chuỗi tiếng Việt.

| HTTP | Ngữ nghĩa |
|---|---|
| 400 | DTO/filename/signature/format/dimensions/range sai hoặc lô vượt giới hạn nghiệp vụ |
| 401 | JWT thiếu/hết hạn |
| 404 | Không thuộc owner, preset/file/message không tồn tại/đã ẩn/thu hồi |
| 409 | requestId trùng đang xử lý/chưa rõ kết quả hoặc payload khác |
| 413 | Multipart vượt giới hạn file/tổng bytes khi đang stream |
| 422 | Provider không hỗ trợ thao tác (card trên connector khác, media forward) |
| 429 | Rate limit đã có |
| 502 | CDN lỗi/trả redirect/quá lớn/địa chỉ không an toàn |
| 503 | Offline (**không** tính `reconnecting` — xem mục 8), concurrency đầy, timeout/chưa xác nhận hoặc cấu hình tùy chọn thiếu/sai |

Timeout sau khi đã trả header download đóng stream; không thể thay response thành JSON. Mọi lỗi gửi chưa chắc chắn: poll action, không tự resend. Thành công của send API không phải receipt DELIVERED/SEEN.

## 10. Xác thực thay đổi

Tests chỉ dùng fake provider, HTTP Nest test harness và thư mục tạm. Không gọi API gửi tin thật, không restore session live. `zalo-messaging.integration.spec.ts` chỉ chạy khi có ZALO_TEST_DATABASE_URL chỉ tới DB độc lập có tên *_test; không fallback DATABASE_URL, không migrate/reset/truncate. Test ledger rollback transaction, schema phải được provision trước.

Chạy: `npm test -- --runInBand --testPathPattern=zalo`; `npx prisma validate`; `npx tsc --noEmit --incremental false`; `npm run build`. Build tạo dist trên máy, không rebuild image. Chưa có benchmark provider/DB production; concurrency và kích thước là giới hạn thiết kế, không phải số throughput đo được.
