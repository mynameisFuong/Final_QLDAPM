# AI handoff — Zalo cá nhân (Backend)

Cập nhật: 2026-10-09. Phạm vi: Backend `martech100_be` (NestJS + Prisma + MariaDB, zca-js 2.2.0).
Frontend chưa tích hợp các phần dưới đây. Tài liệu này không chứa credentials hay token.

## Quy ước chung

- Base path: `/api/v1/inbox/zalo`. Mọi route cần Bearer JWT; dữ liệu luôn lọc theo user sở hữu nick Zalo.
- `messageId` trong URL là **id nội bộ** của dòng tin nhắn (trường `messageId` trong lịch sử), không phải id của Zalo (trường `id`).
- `requestId`: UUID v4 do FE sinh, mỗi thao tác một giá trị. Gửi lại cùng `requestId`:
  - cùng nội dung, đã `SUCCESS` → trả lại kết quả cũ, không gửi lần hai;
  - đang `PENDING`/`UNCERTAIN`, hoặc khác nội dung → `409`. FE không tự gửi lại, hỏi `GET actions/:requestId`.
- Trạng thái tác vụ: `PENDING` → `SUCCESS` | `UNCERTAIN`. Không có `SUCCESS` nếu Zalo chưa trả message id.
- Giới hạn: 10 thao tác gửi/phút mỗi user (`429`); tra cứu sticker 30 lần chạm Zalo/phút mỗi user (`429`).
- Mã lỗi chung: `400` dữ liệu sai, `401` chưa đăng nhập, `404` không thuộc user, `409` trùng `requestId`, `429` quá nhanh, `502`/`503` Zalo từ chối, offline hoặc chưa xác nhận.

## Phase A (đã triển khai, đang chạy trên Docker)

| Chức năng | Route | Body | Ghi chú |
|---|---|---|---|
| Thu hồi | `POST messages/:messageId/recall` | `{ requestId, confirm: true, mode: "EVERYONE" \| "ONLY_ME" }` | `EVERYONE` chỉ cho tin của chính mình |
| Chuyển tiếp | `POST messages/:messageId/forward` | `{ requestId, confirm: true, destinationConversationId }` | Chỉ văn bản; nội dung khác trả `422 UNSUPPORTED_MEDIA_FORWARD`; đích phải cùng nick |
| Ghim / bỏ ghim | `POST` / `DELETE messages/:messageId/pin` | — | Ghim cục bộ trong CRM, không đồng bộ lên Zalo |
| Danh sách ghim | `GET conversations/:conversationId/pins?limit&cursor` | — | |
| Gửi nhiều tệp | `POST files` (multipart) | `files` (1–5), `conversationId`, `requestId`, `confirm=true` | 1 GB/tệp, 1 GB tổng (hạ bằng `ZALO_UPLOAD_MAX_FILE_BYTES`) |
| Trạng thái tác vụ | `GET actions/:requestId` | — | `{ requestId, status, result, updatedAt }` |
| Trả lời | `POST messages/:messageId/reply` | `{ requestId, message }` | |
| Cảm xúc | `POST messages/:messageId/reaction` | `{ icon, requestId? }` | |

## Phase B1 — Tin nhắn thoại

### Gửi

`POST conversations/:conversationId/voice` — multipart/form-data

| Field | Kiểu | Bắt buộc | Ghi chú |
|---|---|---|---|
| `file` | tệp âm thanh | có | Một tệp |
| `requestId` | UUID v4 | có | |
| `durationMs` | số nguyên 500–300000 | không | Chỉ dùng khi tệp không tự mang thời lượng (bản ghi fragmented của trình duyệt) |

Response `200`:

```json
{
  "sent": true,
  "messageId": "<id Zalo>",
  "conversationId": "<uuid>",
  "sourceAccountId": "<uuid>",
  "voice": {
    "url": "https://…",
    "contentType": "audio/aac",
    "fileSize": 12345,
    "durationMs": 4200,
    "durationSource": "MEASURED | CLIENT | UNKNOWN"
  }
}
```

Giới hạn và validation:

- Định dạng: `audio/aac` (ADTS `.aac`) và `audio/mp4` (`.m4a`); chấp nhận alias `audio/m4a`, `audio/x-m4a`, `audio/x-aac`, `audio/aacp`. Nội dung tệp được kiểm tra theo chữ ký, không tin MIME.
- **Không hỗ trợ `audio/webm`, `audio/ogg`, `audio/mpeg`** → `400 UNSUPPORTED_VOICE_FORMAT`. Backend không có bộ chuyển mã.
- Dung lượng ≤ 10 MB (`VOICE_TOO_LARGE`), thời lượng 0,5 giây – 5 phút (`VOICE_DURATION_INVALID`), thiếu tệp → `VOICE_REQUIRED`.
- Hai giới hạn 10 MB và 5 phút là giới hạn của hệ thống này; zca-js không công bố giới hạn của Zalo.

Cách hoạt động: zca-js `sendVoice` chỉ nhận URL, nên backend upload tệp lên Zalo (`uploadAttachment`) rồi gửi URL Zalo trả về. Gửi xong backend lưu ngay một dòng `chat.voice` và phát SSE `message:new` + `conversation:update`.

### Nhận / lịch sử

- Mỗi tin nhắn trong lịch sử có thêm trường `voice`: `null`, hoặc `{ url, contentType, fileSize, durationMs }` khi `messageType === "chat.voice"` và tin chưa bị thu hồi. Trường `attachment` cũ giữ nguyên.
- `durationMs` chỉ có với tin do hệ thống này gửi; tin nhận từ Zalo trả `null` — FE đọc thời lượng từ thẻ `<audio>`.
- `GET messages/:messageId/voice` → `{ messageId, conversationId, sourceAccountId, sentAt, voice }`. `404` nếu tin không thuộc user, đã ẩn, đã thu hồi, hoặc không phải tin thoại.
- `url` là link CDN của Zalo; backend không proxy luồng âm thanh.

## Phase B1 — Sticker / Emoji

| Route | Query / Body | Ghi chú |
|---|---|---|
| `GET stickers/suggestions` | `q` (2–40 ký tự), `limit` (1–20, mặc định 8), `accountId?` | Gợi ý khi gõ chữ. Trả `{ query, items: [{ id, cateId, type, text, previewUrl }], source: "ZALO_SUGGEST", minQueryLength, cacheTtlMs }` |
| `GET stickers/search` | `q`, `limit` (1–100, mặc định 50), `accountId?` | Kết quả đầy đủ (kèm `staticUrl`, `webpUrl`, `spriteUrl`…) |
| `GET stickers/categories/:cateId` | `accountId?` | Chi tiết một gói theo id |
| `GET stickers` | `q?`, `limit`, `accountId?` | Không có `q`: chỉ trả sticker đã gặp trong phiên (`source: "DISCOVERED_CACHE"`) |
| `GET stickers/categories` | `accountId?` | Chỉ các gói đã gặp trong phiên |
| `POST conversations/:conversationId/stickers` | `{ id, cateId, type, requestId? }` | Gửi sticker |

- Gửi sticker có `requestId` (khuyến nghị): idempotent, chỉ trả `sent: true` khi Zalo trả message id; response `{ sent, messageId, conversationId, sourceAccountId, mode, syncStatus: "LISTENER_PENDING" }`. Tin hiện trong hội thoại khi Zalo echo về (SSE `message:new`).
- Không có `requestId`: đường cũ, giữ tương thích; `sent` giờ là `false` nếu Zalo không trả message id.
- Kết quả tra cứu sticker cache 1 giờ theo nick + từ khoá; từ khoá lặp lại không chạm Zalo.
- Emoji: gửi như văn bản Unicode qua API gửi tin thường. Cảm xúc dùng API reaction ở Phase A.

## Capabilities

`GET capabilities` (route sẵn có) trả thêm khối `phaseB1`:

| Khoá | Trạng thái |
|---|---|
| `voiceSend` | hỗ trợ — kèm `maxBytes`, `maxDurationMs`, `allowedMimeTypes`, `transcoding: false` |
| `voiceReceive` | hỗ trợ |
| `stickerSend`, `stickerSearch`, `stickerSuggest`, `stickerCategoryDetailById`, `emojiText` | hỗ trợ |
| `stickerCategoryList`, `stickerFullCatalog`, `stickerRecent`, `stickerFavourites` | `UNSUPPORTED` — zca-js 2.2 không có API tương ứng |

FE nên đọc khối này thay vì hard-code.

## Việc FE cần tích hợp

1. Ghi âm bằng `MediaRecorder` với `audio/mp4` (kiểm tra `MediaRecorder.isTypeSupported('audio/mp4')`). Trình duyệt chỉ ghi được webm/ogg thì ẩn nút ghi âm hoặc báo không hỗ trợ.
2. Gửi kèm `durationMs` đo bằng đồng hồ của recorder.
3. Hiển thị tin thoại từ trường `voice`; khi `voice === null` mà `messageType === "chat.voice"` thì hiện nhãn "Tin nhắn thoại" không phát được.
4. Thanh gợi ý sticker: debounce ≥ 300 ms, gọi `stickers/suggestions` khi đủ 2 ký tự, xử lý `429`.
5. Bảng chọn sticker: dựa trên tìm kiếm; không có danh sách toàn bộ gói, gần đây hay yêu thích.
6. Gửi sticker/voice luôn kèm `requestId`; khi `409`/`503` thì hỏi `GET actions/:requestId` thay vì gửi lại.

## Chưa kiểm chứng trên Zalo thật

- Chưa gửi voice, sticker, chuyển tiếp hay thu hồi thật nào; mọi thứ mới qua unit test với mock zca-js.
- Rủi ro cần thử trước khi bật cho người dùng: (a) Zalo có phát được tệp `.m4a`/`.aac` upload theo đường `uploadAttachment` như một tin thoại hay không; (b) gửi GIF qua `POST files` có thể lỗi vì zca-js cần `width`/`height`.

## Vận hành

- Phase B1 không thêm migration.
- Docker: `docker compose up -d --build backend`. Container không có volume; phiên Zalo lưu mã hoá trong DB và tự mở lại khi khởi động. Container không tự chạy migration (`RUN_MIGRATIONS` mặc định tắt).
- Không chạy thêm Backend Windows trên cổng 4000.

## Xác minh triển khai Phase B1 — 2026-10-09

- Worktree tại thời điểm triển khai sạch; Phase B1 nằm trong commit `16d036c`.
- Phase B1 không có migration mới. `prisma migrate status`: 44/44 migration đã áp dụng, schema up to date.
- Targeted tests Voice/Sticker và phụ thuộc trực tiếp: 44/44 PASS. Toàn bộ Backend: 49 suites, 378/378 tests PASS. `npm run build`: PASS.
- Đã build và recreate riêng service `backend`; không recreate MariaDB, không đụng volume `martech100_mariadb_data`, `RUN_MIGRATIONS=false`.
- Sau restart: NestJS khởi động thành công; Zalo Personal `1 live, 0 unavailable`. Dữ liệu kiểm tra giữ nguyên phạm vi: 1 user, 2 tài khoản, 178 hội thoại, 1.629 tin nhắn, 81 bạn bè.
- Kiểm tra API chỉ đọc có JWT:
  - `GET capabilities`: 200 và có `phaseB1`.
  - `GET messages/:messageId/voice`: 200 với một tin thoại thật đã lưu, có URL phát hợp lệ.
  - `GET stickers?limit=1`: 200, nguồn `DISCOVERED_CACHE` (cache rỗng sau restart là bình thường).
  - `GET stickers/categories`: 200 (danh sách cache rỗng sau restart).
  - `GET stickers/suggestions?q=hello&limit=2`: 200, nguồn `ZALO_SUGGEST`, trả 2 kết quả từ phiên đang kết nối.
  - Số dòng `zalo_messages` và `zalo_inbox_actions` không đổi trong toàn bộ kiểm tra GET.
- Đã xác minh hoạt động đọc/tra cứu thật: nhận/phát metadata voice đã lưu, sticker suggestion/search nền tảng, cache và capabilities.
- Chưa gửi voice hoặc sticker thật theo yêu cầu an toàn; đường gửi vẫn cần một kiểm thử người dùng có chủ đích trước khi coi là xác nhận end-to-end với Zalo.
- zca-js 2.2.0 vẫn không hỗ trợ danh sách toàn bộ gói sticker, sticker gần đây hoặc yêu thích; các capability này trả `UNSUPPORTED`.

## Phase B2.1 — Global Zalo Search (source đã hoàn thành, chưa deploy Docker)

- API: `GET /api/v1/inbox/zalo/search` (Bearer JWT).
- Query:
  - `q`: bắt buộc, 2–100 ký tự.
  - `accountId?`: UUID tài khoản Zalo nguồn; bỏ trống để tìm trên mọi tài khoản thuộc user.
  - `types?`: danh sách phân cách bằng dấu phẩy trong `FRIEND,GROUP,MESSAGE,IMAGE,VIDEO,FILE`.
  - `from?`, `to?`: ISO-8601; áp dụng theo `updatedAt` cho bạn bè/nhóm và `sentAt` cho tin nhắn/media.
  - `senderId?`: Zalo uid người gửi (lấy từ `from.id` của tin nhắn hoặc danh sách thành viên nhóm). Chỉ áp dụng cho `MESSAGE/IMAGE/VIDEO/FILE`.
  - `conversationId?`: UUID hội thoại nội bộ để tìm trong một cuộc trò chuyện; không thuộc user trả 404.
  - Khi có `senderId` hoặc `conversationId`: `types` mặc định chỉ gồm 4 loại tin nhắn/media; truyền `FRIEND`/`GROUP` kèm hai bộ lọc này trả 400. Cursor gắn với cả hai bộ lọc. `filters` trong response echo lại `conversationId`, `senderId`.
  - Tìm trong một hội thoại với phân trang dày hơn vẫn có thể dùng `GET conversations/:conversationId/search` (`q`, `senderId`, `from`, `to`, `cursor`, `limit`).
  - `cursor?`: cursor opaque do API trả về; cursor bị ràng buộc với từ khóa và toàn bộ bộ lọc.
  - `limit?`: 1–50, mặc định 20.
- Response thống nhất: `source`, `query`, `filters`, `items`, `pagination`, `coverage`. Mỗi item có `resultType`, `resultId`, `title`, `subtitle`, `avatarUrl`, `sourceAccountId`, `sourceAccountName`, `conversationId`, `messageId`, `threadId`, `threadType`, `occurredAt`, `location`, `media`.
- `location` chứa `conversationId` + message id nội bộ để FE mở đúng tin gốc. Media giữ URL/thumbnail/tên file/MIME/kích thước nếu lịch sử đã lưu có dữ liệu.
- Chỉ tìm dữ liệu hợp lệ đã đồng bộ trong MariaDB; response luôn ghi `coverage.scope = "SYNCED_LOCAL_DATA_ONLY"` và `completeZaloHistory = false`. Không gọi Zalo.
- Phân quyền: mọi truy vấn đều lọc cả owner và danh sách account của owner; account không thuộc owner trả 404, không tiết lộ sự tồn tại.
- Hiệu năng: tái sử dụng index account/time hiện có, giới hạn page và overfetch; khi phạm vi tin nhắn/media của owner vượt 50.000 dòng, truy vấn không có `from`/`to` bị từ chối. Không cần Elasticsearch/Redis ở quy mô hiện tại.
- `GET /api/v1/inbox/zalo/capabilities` có thêm `phaseB2.globalSearch` với loại kết quả và giới hạn contract.
- Validation/test: Prisma validate PASS; targeted 11/11 PASS; ESLint, typecheck và build PASS. Smoke test read-only trên MariaDB thật PASS cho Unicode, friend/group/message và JSON media filter.
- Không có thay đổi Prisma schema hoặc migration. Docker hiện vẫn chạy Phase B1; cần build/recreate riêng service `backend` để kích hoạt API B2.1 sau khi duyệt triển khai.

## Phase B2.2 — Zalo Group Management (2026-10-09, source hoàn thành, chưa deploy Docker)

Base path: `/api/v1/inbox/zalo/groups`, Bearer JWT. `conversationId` là UUID nội bộ, không phải Zalo `groupId`; mọi truy vấn đều kiểm tra owner/source account.

| Method / endpoint | DTO / request | Hành vi |
|---|---|---|
| `GET /member-candidates` | `sourceAccountId` UUID v4, `q` 2–100 ký tự; `page` 1–1000 (default 1), `limit` 1–50 (default 20) | Tìm bạn bè trong cache account; `{source: "FRIEND_CACHE", sourceAccountId, items: [{friendId,userId,name,avatarUrl}], pagination: {page,limit,hasMore}}`. Dùng `userId` làm `memberIds`. |
| `POST /` | `CreateZaloGroupDto`: `sourceAccountId`, `name`, `memberIds`, `requestId`, `confirm` | Tạo nhóm trên account đã chọn. |
| `GET /:conversationId` | UUID hội thoại | Thông tin nhóm và danh sách thành viên có role; hỗ trợ cache khi offline. |
| `POST /:conversationId/members` | `ZaloGroupMembersDto` | Thêm thành viên; Zalo quyết định quyền mời thực tế. |
| `POST /:conversationId/members/remove` | `ZaloGroupMembersDto` | Xóa thành viên, yêu cầu OWNER/ADMIN; không cho xóa chủ nhóm. |
| `PATCH /:conversationId/name` | `RenameZaloGroupDto`: `name`, `requestId`, `confirm` | Đổi tên, yêu cầu OWNER/ADMIN. |
| `POST /:conversationId/avatar` | multipart `ZaloGroupAvatarDto`: `requestId`, `confirm="true"`, một `file` JPEG | Đổi avatar, yêu cầu OWNER/ADMIN. Giới hạn 5 MiB, tên `.jpg`/`.jpeg`, kích thước đọc từ bytes (1–10.000 px mỗi chiều), không nhận đường dẫn/dimensions từ client. |
| `POST /:conversationId/admins` | `ZaloGroupMembersDto` | Cấp quyền deputy/admin; chỉ OWNER. |
| `POST /:conversationId/admins/remove` | `ZaloGroupMembersDto` | Thu hồi deputy/admin; chỉ OWNER. Không chuyển quyền chủ nhóm. |

DTO mutations: `requestId` UUID v4 bắt buộc, `confirm: true` bắt buộc (JSON boolean; multipart dùng chuỗi `"true"`). `memberIds` gồm 1–50 chuỗi số Zalo ID, mỗi ID 1–32 chữ số, không trùng. `name` trim, 1–100 ký tự. Reject trường dư. Cấp/thu hồi admin chỉ nhận thành viên đã xác minh trong profile live, không nhận creator; profile chỉ có một phần danh sách thì không thể đổi quyền cho ID chưa xác minh.

Response mutation HTTP 200: `{confirmed: true, action, sourceAccountId, groupId, conversationId, succeededMemberIds, failedMemberIds, partial, syncStatus}`. `action`: `CREATE | ADD | REMOVE | RENAME | AVATAR | GRANT_ADMIN | REVOKE_ADMIN`. `partial=true` khi provider báo thành viên thất bại; không coi tất cả thành viên thành công. `syncStatus=SYNCED | METADATA_PENDING`; đã xác nhận thay đổi nhưng refresh metadata thất bại vẫn trả confirmed và invalidate cache. DB/cache/SSE chỉ cập nhật sau provider confirmation; SSE `conversation:update` chứa `conversationId`, `sourceAccountId`, `groupId`, `groupMetadata` hoặc null. Không sửa lịch sử tin nhắn.

GET info: `{conversationId, groupId, sourceAccountId, name, avatarUrl, description, members, creatorId, adminIds, permissions, totalMembers, completeness, status, syncedAt, errorCode}`. Role: `OWNER | ADMIN | MEMBER | UNKNOWN`; `permissions={role,canManage,source,verified}`. FE chỉ bật thao tác khi account online và quyền đã verified; quyền vẫn được kiểm tra bằng profile live ngay trước mutation. `canManage` là quyền rename/avatar/remove, không phải quyền cấp admin (chỉ OWNER). Danh sách có thể `PARTIAL`; `status=CACHED | STALE_CACHE | OFFLINE_CACHE | UNAVAILABLE`, TTL 6 giờ; offline không xác minh quyền.

`GET /api/v1/inbox/zalo/capabilities`: `phaseB2.groupManagement` có `supported=true`, `mode=NATIVE`, `create`, `addMembers`, `removeMembers`, `rename`, `avatar`, `info`, `memberCandidates`, `grantAdmin`, `revokeAdmin`, `adminRoleChangesRequireOwner=true`, `confirmationRequired=true`; giới hạn `maxMembersPerRequest=50`, `maxNameLength=100`, `avatarMaxBytes=5242880`, `avatarMimeTypes=["image/jpeg"]`, `concurrencyScope=SINGLE_BACKEND_PROCESS`. Khối `phaseB2.globalSearch` giữ nguyên.

Tương thích package đã cài và khóa `zca-js@2.2.0`: `createGroup({name,members})` trả `groupId`, `sucessMembers` (đúng chính tả SDK), `errorMembers`; `addUserToGroup/removeUserFromGroup(memberIds,groupId)` trả `errorMembers`; `changeGroupName(name,groupId)` trả `{status:number}`; `changeGroupAvatar({data,filename,metadata:{width,height,totalSize}},groupId)` trả chuỗi rỗng; `addGroupDeputy/removeGroupDeputy(memberIds,groupId)` trả chuỗi rỗng. Adapter tests mock đúng các signature/confirmation này; không gọi nhóm Zalo thật.

An toàn retry/concurrency: cùng owner + requestId + payload thành công trả response đã lưu, không gọi lại provider; đổi payload trả 409. DB unique key bảo vệ requestId đồng thời. Trong một process, mỗi account/group chỉ có một mutation; create khóa theo account. Timeout mutation 20 giây, profile lookup 5 giây; upstream đã gửi không thể cancel, khóa giữ đến khi work settle. Sau timeout, provider có thể hoàn thành và đồng bộ metadata muộn nhưng action vẫn UNCERTAIN; không tự gửi lại. Các request khác cùng nhóm trả 409. Rate limit chung của actions: 10 mutation/user/phút. Không đảm bảo khóa nhóm giữa nhiều replica/process hoặc qua restart; deployment hiện tại nên dùng một backend process.

Lỗi: 400 DTO/file/đích không phải nhóm; 404 account/conversation không thuộc owner; 403 quyền nhóm; 409 đang xử lý/requestId đã dùng/UNCERTAIN; 422 connector không hỗ trợ; 429 rate limit; 503 offline (`ZALO_ACCOUNT_OFFLINE`) hoặc không xác minh được quyền/profile; adapter upstream không xác nhận trả 502 (`ZALO_GROUP_ACTION_FAILED`), lỗi quyền provider code 166 trả 403 (`ZALO_GROUP_PERMISSION_DENIED`). Khi 409/502/503, xem `GET /api/v1/inbox/zalo/actions/:requestId`, không retry mù. Action có thể chưa tồn tại nếu lỗi ở preflight. Không expose thông báo lỗi riêng của provider.

Validation: targeted 8 suites, 111/111 tests PASS (service/HTTP DTO/multipart/permission/SDK adapter/idempotency/concurrency/timeout và regression B2.1/B1); typecheck `tsc --noEmit --incremental false`, `prisma validate`, `npm run build` PASS. ESLint các file B2.2 và dependency trực tiếp PASS (0 errors/warnings). ESLint toàn Backend FAIL do 17.673 lỗi Prettier có sẵn ngoài phạm vi cùng 2 unused parameters tại `zalo-personal-throttler.guard.ts`; không auto-fix toàn dự án để giữ nguyên B2.1/phần khác.

Migration: không cần; B2.1/B2.2 không đổi Prisma schema/migration, tái sử dụng `ZaloInboxAction` và metadata conversation hiện có. Không chạy migration/reset DB/xóa session, không start Backend Windows cổng 4000, không rebuild Docker, không commit/push trong lượt này. Source B2.1 + B2.2 sẵn sàng build/recreate service backend chung ở một process khi người dùng yêu cầu; full-repo lint chưa xanh và chưa có kiểm thử mutation end-to-end trên Zalo thật. Docker đang chạy chưa được cập nhật trong lượt này.

## Triển khai B2.1 + B2.2 — 2026-10-09 23:27 (Asia/Saigon)

- Đã build source hiện tại, gồm các thay đổi B2.2 chưa commit, và recreate CHỈ `backend` bằng `docker compose up -d --no-deps --no-build --force-recreate backend`. Container `a440408c5c99` chạy image mới, publish cổng 4000; Nest khởi động thành công. Không khởi chạy Backend Windows, không commit/push, không sửa Frontend.
- Preflight Prisma: 44/44 migrations, schema up to date; không có pending. `RUN_MIGRATIONS=false` trước/sau; không chạy migration. `DATABASE_URL`, `TOKEN_ENCRYPTION_KEY`, `JWT_SECRET` khớp giữa `.env`, container cũ và cấu hình Compose mới; không ghi token/credentials vào log/tài liệu.
- MariaDB container `bd25849f16cb` giữ nguyên ID và thời điểm khởi động; volume `martech100_mariadb_data` giữ nguyên. Không recreate/restart MariaDB, không reset DB hoặc xóa session/volume.
- Backup cũ `D:\MCI\db-backups\martech100_phase_a_20261009_1642.sql` đã restore thành công vào 54 bảng trên MariaDB 10.5 tạm, `--network none`, không publish port, data trên tmpfs; container kiểm chứng đã xóa, không đụng volume thật.
- Backup mới trước triển khai: `D:\MCI\db-backups\martech100_pre_b22_20261009_2318.sql` (1.092.787 bytes), SHA256 `a2069bd10112d82317c7dc3776217792a7022124b4402553b4966cd5272dc142`. Đã restore riêng và đối chiếu 1 user, 2 account, 179 conversation, 1.699 message, 81 friend và 44 migration. Báo cáo đi kèm `.verify.json`. Backup SQL chứa dữ liệu và credential đã mã hóa; cần giữ an toàn khóa encryption trong cấu hình hiện có để khôi phục session, không chỉ SQL.
- Image cũ không còn trong Docker image store, nên đã lưu `dist` từ container cũ trước recreate và tạo image fallback `martech100_be-backend:pre-b22-20261009` trên cùng dependencies/schema hiện tại (B2.1/B2.2 không đổi dependencies/schema). Đây là fallback code, không phải bản sao image cũ theo digest. Khi rollback chỉ thay image backend, giữ nguyên environment/DB/volume và migrations=false.
- Đối chiếu mọi ID dữ liệu trước/sau: không mất dòng. Counts giữ nguyên user 1, account 2, conversation 179, message 1.699, friend 81, action 0. Reaction 166 → 167 do đồng bộ Zalo tự động; không gửi request reaction hoặc mutation nào trong smoke tests.
- Zalo: account đã CONNECTED trước triển khai tự restore CONNECTED sau restart; log `1 live, 0 unavailable`. Credential AES-GCM giải mã hợp lệ trước/sau và ciphertext hash không đổi. Account thứ hai vốn DISCONNECTED, không có credential, giữ nguyên; không tạo session/QR mới.
- GET smoke có JWT: capabilities, inbox accounts/conversations/messages, Zalo Personal accounts, voice đã lưu, sticker cache/categories đều 200; request không JWT trả 401. Kiểm tra xác thực JWT của user hiện có; không đăng nhập bằng password hoặc tạo user.
- B2.1: search Unicode `nhóm`, search GROUP theo tên nhóm thật đều 200, `coverage.scope=SYNCED_LOCAL_DATA_ONLY`. B2.2: GET group info/member roles và member-candidates đều 200; UUID lỗi trả 400. Capabilities có globalSearch và groupManagement, gồm grantAdmin/revokeAdmin. Không tạo nhóm/thêm-xóa thành viên/đổi tên-avatar-quyền nhóm thật.
- Regression mở rộng: 11 suites, 164/164 PASS, gồm Inbox Query/Sync, Actions Reaction/Reply, Voice/Sticker, B2.1/B2.2 và restore connector. Đường gửi Reaction/Reply/Voice/Sticker được kiểm tra bằng mocks; runtime smoke chỉ đọc dữ liệu để tránh gửi thật. Full-repo lint vẫn có lỗi baseline ngoài B2.2 như ghi ở trên.
- Kết luận: Docker PASS; Global Search PASS; Group Management PASS qua GET runtime và mutation mocks; phiên Zalo sử dụng CONNECTED. Có thể chuyển sang Phase C1; các mutation Zalo thật vẫn chưa được xác nhận end-to-end.

## Phase C1 — Thông báo và trạng thái tin nhắn (2026-10-10, source; CHƯA áp dụng migration/deploy)

### API / DTO cho FE

Base `/api/v1/inbox/zalo`, JWT; vẫn dùng owner của tài khoản Zalo cá nhân, không mở quyền chia sẻ tài khoản riêng cho nhân viên khác. Cấu hình có key `(employee userId, conversationId)`; account/tenant isolation đi qua conversation → source account → owner. Không nhận userId từ client.

| API | DTO / response |
|---|---|
| `GET conversations/:conversationId/preferences` | `{conversationId,sourceAccountId,mode:"LOCAL",muted,notificationsEnabled,muteUntil,pinned,pinnedAt,unread,markedUnread,unreadCount,readAt,updatedAt,unreadScope}` |
| `PATCH conversations/:conversationId/preferences` | `ZaloConversationPreferencesDto`: `muted?` boolean, `durationSeconds?` 60–31.536.000, `pinned?` boolean, `unread?` boolean, `syncToZalo?` boolean default false, `requestId?` UUID v4 bắt buộc khi syncToZalo=true. Phải có ít nhất một thao tác; duration chỉ hợp lệ cùng muted=true. Native chỉ một thao tác pin/mute mỗi request; native read không hỗ trợ trong C1. |
| `GET messages/:messageId/status` | UUID message nội bộ; `{messageId,status,seenBy,deliveredTo,source,receiptTimestampSource,groupReadScope,allMembersSeen,customerReadConfirmed}` |
| `POST messages` (route cũ) | Thêm `SendZaloMessageDto.requestId?` UUID v4 cho JSON/multipart. Khi có requestId: gửi text/file qua durable send attempt; response `{requestId,sourceAccountId,threadId,status,sent,messageId,errorCode,updatedAt}`. Không có requestId: giữ contract cũ `{sent,messageId}`. |
| `GET send-attempts/:requestId` | Trạng thái persisted của request gửi C1; không tự gọi lại Zalo. |

- Routes cũ `PATCH conversations/:id/pin`, `/mute`, `/unread`, `/read` tiếp tục dùng DTO cũ, nhưng mặc định LOCAL và lưu per employee. `GET .../settings` giữ `{conversationId,settings,capabilities}`; giữ keys pinned/muted/markedUnread/mute/alias, mute/alias native không được suy diễn từ local state (null). Dùng preferences cho muteUntil/thông báo LOCAL.
- List/detail hội thoại và các trang messages/context có thêm `preferences` và/hoặc message `delivery`, giữ các ID và trường cũ. Truy vấn preferences, unread counts và receipt trang tin nhắn được batch; pin LOCAL sắp xếp trên danh sách hiện tại. GET không tự mark-read.
- `capabilities.phaseC1`: preferences/employeeRead/sendStatus LOCAL; nativeMutePin và messageReceipts NATIVE khi connector có listener, UNSUPPORTED khi tắt connector. Legacy `features.pin/mute/unread` dùng LOCAL_ONLY để tương thích enum FE cũ. Native sync là opt-in, action idempotency theo requestId và kiểm tra provider confirmation. LOCAL dùng được offline; native offline trả 503, không update local; thiếu native connector trả 422.

### Thông báo, unread và realtime

- Mute không có duration = vô thời hạn, có duration lưu muteUntil; tự hết hạn khi đọc hoặc nhận sự kiện, không thêm cron/poll. Unmute xóa muteUntil. Muted hội thoại vẫn ingest/SSE để inbox không mất dữ liệu, nhưng không tạo Notifications INBOX_MESSAGE.
- Chỉ tin incoming live mới được lưu `inboxReceivedAt`; history/backfill, self-send và redelivery không cộng unread C1. Unread tính từ DB: live incoming còn tồn tại/chưa thu hồi/chưa hidden sau readAt, cộng baseline unread cũ được migration giữ lại. Manual `markedUnread=true` là cờ độc lập; không giả tạo một tin unread khi count=0. Read LOCAL xóa marker/baseline và mark notification tương ứng read; KHÔNG gọi sendSeenEvent/removeUnreadMark hoặc tạo customer receipt.
- Local read và insert live khóa row conversation trong transaction. Read watermark dùng max thời gian local/latest stored incoming; arrival sau read được timestamp tối thiểu readAt+1ms, tránh mất unread khi cùng mili giây. Tự gửi tin không xóa read watermark hay count per employee. Những count legacy không có dữ liệu read checkpoint trước C1 được giữ nguyên làm baseline, không tuyên bố có thể tái dựng chính xác lịch sử Zalo chưa lưu.
- NotificationsService có sẵn được tái sử dụng; chỉ notification cho một lần tạo live message, không spam khi duplicate. Notifications là best-effort theo kiến trúc hiện tại, không có transactional outbox; unread DB là nguồn xác thực, không dùng số notification làm số tin unread.
- Realtime giữ SSE hiện có (không tạo WebSocket/poll mới): conversation:update cho cấu hình và message:update khi receipt persisted; thêm message:status cho send attempt, key requestId + sourceAccountId + threadId, terminal event có updatedAt. Khi SSE reconnect, refetch GET hiện có để lấy trạng thái DB; stream không có durable event replay.

### Trạng thái gửi / receipt thật

- Tracked text/file send: SENDING được lưu trước provider call; SENT chỉ khi có messageId thật; account offline hoặc provider rejection có code số = FAILED; timeout/network/không có confirmation = UNCERTAIN, không giả thất bại nếu có thể đã gửi. Duplicate requestId cùng payload trả state đã lưu, khác payload 409; DB unique chống gửi trùng đồng thời. Timeout 20 giây không cancel được upstream; late confirmation cập nhật SENT. Startup chuyển attempt SENDING bị gián đoạn thành UNCERTAIN/PROCESS_RESTARTED, không tự gửi lại. Cơ chế recovery giả định một backend process như Docker hiện tại.
- Text/file có requestId mới có durable send-attempt/SENDING/FAILED ở API C1. Reply/forward/voice/sticker tiếp tục có action status của phase trước; receipt trang message áp dụng cho mọi loại message đã lưu. Chưa hợp nhất các action đó vào bảng send attempt C1; FE giữ flow GET actions/:requestId cho các action này.
- Đã kiểm tra trực tiếp package cài `zca-js@2.2.0`: listener `seen_messages` và `delivered_messages` có USER/GROUP. USER seen dùng idTo, realMsgId nếu có, fallback msgId; delivered dùng deliveredUids/seenUids. GROUP dùng groupId/msgId và danh sách uid. Chỉ match đúng provider message ID, source account, thread và threadType; không đánh dấu toàn bộ tin trước một watermark, không fallback match body/time/client ID khi chưa rõ.
- Own uid được loại khỏi recipient arrays, giữ các peer còn lại trong mixed group event; không dùng numeric `seen` để đoán người đọc. Message outgoing trả SENT → DELIVERED → SEEN theo receipt thực tế; incoming trả RECEIVED, không diễn giải là khách đã đọc tin gửi. GROUP chỉ ghi seenBy/deliveredTo đã quan sát; `allMembersSeen=null`, không suy đoán cả nhóm.
- Receipt table tồn tại độc lập với message: receipt đến trước echo được giữ, GET nối lại khi message xuất hiện. Unique hash theo account/thread/type/message/recipient/kind chống duplicate; seen không downgrade khi delivered đến muộn. Receipt timestamps là thời điểm backend quan sát (LOCAL_OBSERVATION), không phải thời điểm người nhận đọc do SDK không cung cấp đầy đủ.
- Adapter chỉ nhận events từ runtime hiện hành; không nhận callback phiên cũ sau reconnect. DB receipt write retry tối đa 3 lần khi lỗi tạm thời (không poll Zalo). Receipt đã lưu tồn tại sau restart; sự kiện chưa persist khi crash/DB lỗi hoặc trong lúc offline có thể bị mất vì SDK không có bảo đảm replay lịch sử receipts. Trạng thái chưa được xác nhận giữ SENT/không có seenBy, không tự suy đoán khách đã xem. Tham khảo giới hạn được người dùng thư viện báo cáo: [zca-js issue #288](https://github.com/RFS-ADRENO/zca-js/issues/288); kiểm chứng chính là types/source của package 2.2.0 đã cài và mocks, chưa gửi tin thật.

### Migration / kiểm chứng / giới hạn triển khai

- Migration cần phê duyệt: `prisma/migrations/20261010010000_zalo_c1_state/migration.sql`. Thêm 3 bảng `zalo_conversation_preferences`, `zalo_message_receipts`, `zalo_message_send_attempts`; thêm inbox_received_at + index vào zalo_messages; seed preferences bằng owner/account/conversation hiện có, giữ pin/unread baseline. Không đổi credentials, không xóa session/data. Không FK đến users MyISAM; authorization được enforce ở service.
- Đã đối chiếu DDL với `prisma migrate diff` giữa schema HEAD và C1, chỉ dùng datamodel/file, không kết nối DB/shadow DB. Prisma Client generate chỉ thay generated client local. CHƯA áp dụng migration, không dùng migrate dev/reset/deploy, không rebuild Docker hoặc start Backend Windows.
- Khi được duyệt để triển khai C1+C2: backup trước; dừng riêng Backend trong lúc apply/seed để tránh old worker tiếp tục tăng unread baseline, giữ MariaDB/volume; apply migration được duyệt rồi chạy image mới. Không deploy source C1 lên DB thiếu migration. Docker hiện vẫn chạy B2 đã deploy.
- Validation cuối: targeted C1 + B1/B2 và dependency trực tiếp, 14 suites, 196/196 tests PASS. Typecheck, Prisma validate, build và ESLint các file C1 PASS. Không test mutation Zalo thật, không sửa FE, không commit/push.

## Zalo message status hardening — 2026-10-12

- Preflight: local MariaDB 10.5 at 127.0.0.1:3308/martech100_zalo_e2e; `prisma migrate status` 45/45 up to date. C1 tables exist; C2 needs no separate migration. No schema changes in this update.
- SDK inspected: installed zca-js 2.2.0 `models/SeenMessage`, `models/DeliveredMessage`, `apis/listen` commands 502/522. USER receipt uses `realMsgId`; ambiguous peers/client-only IDs are ignored. GROUP uses explicit deliveredUids/seenUids; never infer all members have seen.
- Send HTTP acceptance is not SENT. POST `/api/v1/inbox/zalo/messages` with requestId persists SENDING, then SENT only with a valid provider message ID. Offline/explicit provider rejection -> FAILED; timeout/network/unknown response -> UNCERTAIN. Never automatically resend an interrupted or uncertain attempt. The legacy no-requestId contract remains supported, without durable attempt tracking.
- If provider acceptance succeeds but local message persistence fails, retain SENT + provider ID with `errorCode=LOCAL_PERSISTENCE_FAILED`. A failure publishing to DB is not reclassified as provider rejection. Full DB unavailability can still leave an attempt UNCERTAIN; no guaranteed exactly-once behavior across crash between provider response and DB persistence.
- GET `messages/:localMessageId/status`: providerMessageId, sourceAccountId, threadType, SENT/DELIVERED/SEEN (incoming: RECEIVED), seenBy, deliveredTo, seenAt/deliveredAt. Timestamp source is LOCAL_OBSERVATION, not provider read time.
- SSE `/api/v1/inbox/zalo/stream` `message:status` has `statusType=SEND_ATTEMPT` (requestId, provider messageId, status, updatedAt) or `statusType=DELIVERY` (local messageId, providerMessageId, conversationId, status, seenBy/deliveredTo). Legacy `message:update` remains and now contains delivery. Receipt writes use a unique account/event key; projection retains SEEN even if DELIVERED arrives later. Receipt-before-message remains durable and is included when message:new causes a GET refresh.
- FE: add proxies for `send-attempts/:requestId` and `messages/:messageId/status`; subscribe to message:status; separate requestId from local/provider message IDs. Never downgrade SEEN to DELIVERED/SENT, or confirmed SENT to SENDING. On SSE reconnect fetch authoritative GET state because SSE/SDK receipts have no durable replay guarantee. Group status is observed members only; missing receipt means unknown, not unread/not delivered. RECEIVED is local inbox ingestion, not the customer's receipt of our outgoing send.
- No live send, reaction, group mutation or fake receipt was performed for verification. Provider SEEN support is source/type verified and mock tested; live DB has DELIVERED observations, not evidence every outgoing message has receipts.
- Verification/deployment: 8 targeted suites, 112 tests PASS; TypeScript and build PASS; ESLint receipt/state/helper files PASS. Rebuilt/recreated only local backend, migration stays 45/45. Startup successful, 1 live Zalo session, no P2021. GET capabilities/accounts/friends/inbox/message-status PASS; unknown send-attempt correctly returns 404. The 2 stored USER DELIVERED receipts do not match any stored provider/client message ID; retained as observations and never attached by guess. No live SEEN or send-attempt end-to-end claim. Hash comparison after deploy preserves all 2,042 existing message rows (IDs/body/attachment/sentAt), 2 account credentials, 81 friend IDs and 186 conversation IDs. Old compiled dist saved in TEMP/martech100-pre-status-20261012/dist for rollback; no schema/data reset or fake records.

## Bounded Zalo synchronization recovery — 2026-10-12

- Preflight local MariaDB: 45/45 migrations, no pending. No migration/schema change required. AUTH_REQUIRED is a runtime/SSE state, public accounts expose `auth_required`; legacy DB EXPIRED with encryptedCredential stores terminal auth failure. QR challenge expiry without credential remains `expired`. Terminal expired credentials are excluded from automatic boot/cron restore; QR is required. Unknown network failures are ERROR, not auth failures.
- One connector recovery policy per connectionId, at most 5 attempts, exponential 2/4/8/16/32-second backoff + up to 1s jitter, shared by boot, cron, status polls and close/error handlers. Attempts reset after 60 seconds of stable connected runtime; after exhaustion manual reconnect or process restart starts a new network recovery budget. Known auth failure stops permanently until QR. SDK retryOnClose=false avoids stacked loops. Login timeout/profile timeout 20s each; uncancellable late login results cannot resurrect a cancelled runtime. Only one credential login request may be in flight in this process; another nick keeps its independent live listener. All lifecycle persistence transitions are serialized per connectionId.
- Backfill automatically scheduled 5s after CONNECTED, coalesced and serialized across accounts with 60s/account cooldown. Reuses current-inbox preload and existing account-wide timeline ingestion from head (not the old deep-history cursor), bounded to 3 pages each USER/GROUP and the existing 30-day window. Does not overwrite the deep-history watermarks or claim complete history; no provider mutation/sending. History websocket requests are serialized per connectionId to avoid cross-consumption of account-wide old_messages events. Manual sync calls coalesce per account and have a 60s cooldown (429).
- Live incoming work queues preserve per-account arrival order and retry only DB ingestion up to 4 times (500/1000/2000ms delays), max 2,000 queued events per process. Unique (conversationId,zaloMessageId) remains the durable dedupe authority. Duplicate records repair an older summary without incrementing unread or replacing an equal-time recall preview. Existing latest-message timestamp guards and receipt union prevent message-preview/receipt regression. Old runtime message/undo/reaction/receipt callbacks are ignored after replacement, including asynchronous sticker enrichment callbacks. No auto-retry of sends; basic text/file sends have 10/min/session limiter and preflight rate rejection is FAILED/ZALO_RATE_LIMITED.
- SSE additions: `connection:update` with sourceAccountId, connectionId, uppercase status, updatedAt; `sync:status` with sourceAccountId, job status, messagesSynced, coverage=PROVIDER_AVAILABLE_HISTORY_ONLY, completeHistory=false. Existing message/conversation events retained; DB remains authoritative and FE must refetch on SSE reconnect. Capabilities.synchronization documents the contract. Frontend unchanged.
- Security: recovery/ingest failures log fixed categories, never raw provider error/stack or credentials; SDK logging stays disabled. Runtime scope and in-memory retry/ingest/SSE queues are SINGLE_BACKEND_PROCESS. They are not a durable message broker. A process crash, exhausted DB retry, queue overflow, or outage beyond the provider history window can still lose an unreplayable event. No promise of exactly-once transport, full receipts/history replay or multi-replica coordination.
- Tests: 30 Zalo suites / 408 tests PASS; TypeScript, build and lint relevant source PASS. Mock coverage: concurrent nicks, network failures, auth rejection, bounded retry/poll coalescing, late login timeout/cancellation, stale listeners, duplicate messages, older previews, bounded head backfill/empty history, per-account ingest ordering/retry and backfill cancellation.
- Local deployment: rebuilt/recreated only backend; startup restore 1 live / 0 unavailable. Real GET accounts/friends/inbox/capabilities 200; real SSE message:new/conversation:update/reaction/ping observed. Post-restart DB contains one new stored historical outgoing message older than boot and four naturally received self echoes; no test send was performed. All 2,062 pre-deploy message IDs remain, account credential hashes and 81 friend IDs remain; conversation count increased 186 -> 187 and messages 2062 -> 2067. Two existing sticker attachments were enriched with provider metadata by reused ingestion code (hash changed; no deleted rows). The smoke stream did not capture sync:status; live event payload verification for sync:status uses mocks. Current DB still 45/45 migrations. Old compiled dist saved under TEMP/martech100-pre-recovery-20261012/dist for rollback. No network failure/auth expiry or second live nick was induced on real accounts.
## Docker health/readiness and disconnected account diagnosis — 2026-10-12

- Docker's reconnect, backfill, manager and message-state JS checksums match local compiled source. Added HealthModule: public GET /api/v1/health returns {status:ok}; GET /api/v1/health/ready probes SELECT 1 with 3s wait bound, coalesces outstanding probes and returns generic 503 on failure. Responses expose no accounts, credentials or provider details. Readiness checks the API/database, not whether every Zalo account is logged in. Existing global JWT guard requires @Public(); endpoint HTTP tests now include that real guard.
- Compose healthcheck polls readiness every 30s (5s timeout, 60s startup grace, 3 retries). Docker health status does not automatically restart unhealthy containers; restart policy remains unless-stopped.
- The DISCONNECTED row has no credential, connectionId, externalUserId, connectedAt, lastSeenAt, friends or conversations; unchanged since 2026-10-09. There is no Zalo disconnect audit. It resembles an unlinked/unfinished account record, not an identifiable expired or network-disrupted session. The actor/cause cannot be established conclusively. It is not eligible for automatic recovery and was left untouched. Linking a second real nick requires a manual QR flow. Only one live session currently exists; independent two-account/stale-listener behavior is verified with mocks, not two real accounts.
- Validation: 58 unique tests across 6 relevant suites passed (including two independent mock nicks); the final 4 endpoint tests passed with the global JWT guard. TypeScript, relevant lint, local build and Docker build passed. Source Zalo logic remains unchanged in this task. Backend image ac24c474195873e6353be52166339a2dbeb73a31297b6c70a6b8f49555bdaaec is running/healthy with one node dist/main process, restart count 0. API accounts/friends/conversations/capabilities and public probes return 200; real SSE reports sync:status COMPLETED with completeHistory=false after restart. No real message was sent.
- Pre-update image saved at TEMP/martech100-pre-health-20261012.tar (147833856 bytes, SHA256 ca50921804e76e23cee97738e01810fc961d717489cde3830912573749fb5665) and tag martech100-backend:pre-health-20261012. Only backend recreated; RUN_MIGRATIONS=false, no schema/database/session deletion, no Frontend edits. Final baseline preservation check: all 2116 messages, account credential hashes, 81 friends and 187 conversations unchanged. The valid connected session recovered automatically; the disconnected row stayed disconnected.
## Unified CRM projection — 2026-10-12

- See docs/CRM_MULTICHANNEL_API.md for Frontend contracts, role/source ACLs, transaction versions and known limits. CRM source tables and Zalo sync/listener/status implementation remain unchanged; checksums of the four deployed Zalo JS files match pre-CRM fingerprints. No Frontend change, send, group operation or reconnect of the disconnected row was performed.
- Migration 20261012090000_unified_crm adds only crm_profiles, crm_identities, crm_tags, crm_profile_tags and crm_activities with indexes/FKs between new tables. Local MariaDB now 46/46 migrations. Full online InnoDB backup D:/MCI/db-backups/martech100_crm_20261012/backup.sql (1666969 bytes, SHA256 923095b185729f435e0a12c895024ae1d629508cfacb3478a1c41ab4473b3278) restored into a separate tmpfs MariaDB and its re-dump hash matched exactly before migration and SQL integration tests. Temporary verification container was removed after validation; live database container was not recreated.
- Profiles are scoped by current organization membership or private owner workspace. Members require assignment/creation ownership and access to every linked source; admins have member Zalo read access but still need explicit Facebook Page canView grants. Writes recheck membership/source permissions inside serializable transactions. Scoped source identity unique index prevents repeat imports/concurrent orphan creation. Link/split uses optimistic versions and leaves source messages intact. Final identity move copies notes with immutable origin provenance and unions tags; partial moves/splits do not guess note/tag attribution. Original audit rows stay stored.
- Legacy CRM customer/tag routes are now Page-authorized; imported customer assignment cannot be bypassed via legacy note/tag routes. Legacy array pagination is bounded and filtered; new /crm/profiles provides exact total. Facebook inbox/history/pin/read/refresh and unified inbox enforce Page access; Facebook SSE checks each event and fails closed while continuing after a transient DB error. Explicit Facebook sync rejects inaccessible Pages and never falls through to sync-all on an empty permission list. Facebook send adds canReplyMessage authorization only; provider send was not exercised live.
- Validation: 57 tests in 7 suites PASS, including 12 service integration cases on restored MariaDB with synthetic Facebook/organization/provider-cache fixtures and mocked send operations, 4 DTO validation cases, existing unified inbox/Zalo recovery/message-state/health tests. TypeScript, relevant lint, local build, Docker build and git diff --check passed. No real Facebook dataset or organizations exist in the local live DB, so those paths are not reported as verified against real Facebook.
- Deployed final Docker image cacefce9ac584208f78ecdb397bb1f4aa05ff04a304106ab1450882861ea43ac, one node dist/main process, running/healthy/restart=0. Pre-CRM image stored in TEMP/martech100-pre-crm-20261012.tar and tag martech100-backend:pre-crm-20261012 for code-only rollback; never revert/drop live CRM tables or restore an old DB merely to roll back code.
- Real database import: 81 friends plus 35 additional USER contacts = 116 CRM profiles. Groups/self conversation excluded; repeat friends import created=0/existing=81, repeat USER conversation import created=0/existing=92. Real read API/history/statistics/notes/audit/tag/assignee routes return 200, unauthenticated CRM 401 and invalid limit 400. Health/readiness 200; real Zalo SSE message:new/conversation:update/ping observed on the first deployment and ping on the final deployment. Accounts remain one CONNECTED/one DISCONNECTED.
- All 2270 baseline messages and their hashes, credential hashes, 81 friend IDs and 188 conversation IDs remain unchanged after migration and deployment. Live traffic grew the message count to 2273, with no agent test send. Preservation baseline saved alongside backup as preservation-before.json. CRM sync reads cache only/on demand; source metadata and lastInteractionAt are batched/current on reads, manually edited CRM fields are retained. Automatic CRM scheduling, advanced SLA/KPI and consented personal-to-organization metadata transfer remain separate follow-ups; personal profiles are not silently moved on joining an organization.

## Automatic CRM reconciliation ? 2026-10-12

- CrmSyncService subscribes existing inbox events and runs bootstrap/minute bounded cache reconciliation with a single-process mutex, keyset cursors, 3 bounded retries and sanitized SYNC_FAILED audit records. Restart resumes safely by rescanning; no provider send or schema change. ProfilesService.automaticSync reuses existing import transaction/identity uniqueness, then refreshes unprotected name/avatar in a serializable fresh-source transaction. User UPDATED audit fields protect manual overrides. Multi-identity/manual profile central fields, tags, notes and assignment are retained. Last interaction remains a batched source-derived timestamp.
- Facebook migration spec: no reproducible TypeScript error with full tsc; found and corrected one Prettier formatting violation only. 97 related tests / 11 suites PASS, including 15 isolated restored-MariaDB cases. Scoped lint, tsc, Nest/Docker build PASS. Full repository lint still fails 16631 existing violations (16629 fixable formatting/CRLF; 2 unused parameters outside scope).
- Deployed Docker image 203b5af2c02b490f7f0c24b8bb731a09ea9c20fe7d91bfec8849f930a03dbf1b; pre-update image tag martech100-backend:pre-auto-crm-20261012 retained. Only backend recreated. Health/readiness/API/SSE healthy; one node dist/main, account states remain CONNECTED/DISCONNECTED, migration 46/46. Boot/periodic/event-triggered worker logs observed; 116 profiles/identities, duplicate identity count 0, sync failures 0. AUTO_SYNCED=0 because observed source fields already match; real creation/rename was not forced. Baseline 2396 message content hashes, both credential hashes, 81 friends and 188 conversations preserved; normal incoming traffic grew to 2404 messages/189 conversations. No send/FrontEnd/database reset or session deletion.
- Limitations: no real Facebook data, second real Zalo session or new-contact/name change proven live; those use isolated fixtures. Provider missing history cannot be recovered by cache projection. No dedicated CRM SSE replay, no distributed scheduler/multi-replica support. Failed sync records cannot be persisted during DB outage, but generic logs and subsequent reconciliation remain. Temporary isolated DB container removed after tests, live DB untouched.

## Employee performance - 2026-10-12

- Contract and limits: docs/EMPLOYEE_PERFORMANCE_API.md. Reuses CrmModule/CrmAccessService; no duplicate analytics module. GET /crm/employee-performance/employees, /ranking, /summary with day/week/month/custom dates, channel/employee filters and DB pagination. Members own metrics only, admins current member totals with current source grants. Current workload and new CRM profile counts use present assignment; immutable action events retain actual JWT actor across reassignment. Resolutions are explicit new audit actions, not inferred from replies/read/unread or assignment. Summary distinct-conversation totals avoid duplicate work by several employees; response means are weighted.
- Existing messages did not identify a human employee vs bot; no historical author backfill. Optional origin HUMAN/BOT/UNKNOWN on existing Facebook/Zalo messages endpoints, default UNKNOWN. Post-confirmation hooks record only genuine provider IDs found in source DB; event-key dedup preserves first author/scope/origin. C1 request hash includes explicit origin. BOT/UNKNOWN excluded from human metrics. First response is only first in stored history, not guaranteed first-ever provider contact. Replies use earliest incoming in a turn after preceding outgoing. Empty averages/ranks null. Caller-declared origin requires clients to classify reliably; no Frontend change made.
- Limits: voice/sticker/forward/multi-file/external sends and second Facebook caption send are not yet attributable via this hook. Recording DB failures log a generic message and never fail/retry provider send; no durable attribution outbox yet. Original organization/current-source scope remains required. Large production data still needs profiling beyond local 5000-message/500-profile indexed SQL test. No live send or resolution write was performed.
- Migration 20261012110000_employee_performance creates one InnoDB employee_performance_events table only, without source/user FKs or old table alterations. Online backup D:/MCI/db-backups/martech100_performance_20261012/backup.sql, 2289711 bytes, SHA256 71bfe73570e88d886f77efe873528704660a1d9000b62cf0389b7b96c71265a2; restored/re-dump identical and migration tested in isolated tmpfs MariaDB before live migrate deploy. Live now 47/47. Verification container removed after tests; live DB untouched except additive migration.
- Validation: 141 unique tests / 14 suites PASS, including 22 isolated SQL CRM/performance cases, 7 performance contract/recorder and 4 mock API send cases, plus existing Zalo state/sync/recovery/receipt/health tests. Last rank-null change reran 33 relevant cases successfully. Full tsc, scoped eslint, Nest/Docker builds PASS; existing unrelated repository lint issues retained.
- Docker image/container .Image sha256:3c7654eebce8f065472df6d079f12c59b41895e0c668920889ec3eecb479dad0, code config 2ba006cf356e7a1d8932e2d4564a29f5e5ba0c5005088c81596bf9ab5483ff9f; healthy/restarts=0, one node dist/main. Rollback code tag martech100-backend:pre-performance-20261012; never drop new table or restore old DB merely to roll back code. Real employees/ranking/summary ALL/FACEBOOK/ZALO HTTP200; auth401, invalid date/pagination400, foreign employee403. Live snapshot 116 assigned profiles, 116 CRM-created profiles this month (backfill imports, not acquisition), 32 waiting conversations; zero observed action events, averages/ranks null. Health/readiness/Zalo APIs200, SSE sync:status COMPLETED completeHistory=false. States remain 1 CONNECTED/1 DISCONNECTED; CRM startup pass observed.
- Preservation check: all baseline CRM profile assignment/contact fields, identities, tags, note/audit rows and all 2427 message content hashes, 2 credential hashes, 81 friends and 189 conversations unchanged. No Frontend/source sync/provider business logic altered, no messages sent or fake metric events in live data.

## Cập nhật — bộ lọc tìm kiếm và trạng thái ghim trên tin nhắn

- Mỗi tin nhắn trong `GET conversations/:id`, `.../messages` và `.../messages/:messageId/context` có thêm `pinned: boolean` và `pinnedAt: string | null` (ghim cục bộ của chính user). FE dùng để hiện huy hiệu ghim mà không phải gọi `GET conversations/:id/pins`; sau `POST/DELETE messages/:id/pin`, SSE `message:update` mang `pinned` mới.
- Global search thêm `senderId`, `conversationId` (xem mục B2.1).
- Unit test dùng bản dịch `en` thật qua `src/test-setup/i18n.ts` (jest `setupFiles`).

## Bulk messaging — chiến dịch độc lập và hủy an toàn

- Mỗi `POST /api/v1/inbox/zalo/bulk/import` với `requestId` mới tạo một chiến dịch mới, kể cả khi trùng SĐT và nội dung với chiến dịch đã gửi hoặc đã hủy. Chống gửi trùng chỉ còn trong phạm vi một chiến dịch: `requestId` lặp lại trả lại đúng chiến dịch cũ (`deduplicated: true`), mỗi SĐT / Zalo ID chỉ xuất hiện một lần trong chiến dịch.
- FE phải sinh `requestId` mới cho mỗi lần tạo chiến dịch.
- `POST :id/cancel` đặt `CANCELLING` và chốt ngay thành `CANCELLED` khi không có worker đang giữ lease; nếu worker đang gửi dở thì worker hoàn tất thao tác hiện tại rồi chốt, không gửi tin mới. Tin chưa gửi thành `SKIPPED`, khách chưa xử lý thành `CANCELLED`, kết quả đã có (`SENT`, `UNKNOWN`...) được giữ nguyên.
- Sự kiện `CANCELLED` mang thống kê `recipients` và `messages` theo trạng thái; toàn bộ kết quả xem qua `:id/recipients`, `:id/export`. Chiến dịch đã hủy không thể `start`/`resume` (409).
- Migration `20261021120000_zalo_bulk_independent_campaigns` gỡ unique index `zalo_bulk_campaign_content_key`; cần `prisma migrate deploy` và `prisma generate`.

## Bulk messaging — pipeline, backoff và trạng thái thực

- Hai đồng hồ trong mỗi chiến dịch: `nextActionAt` (nhịp gửi, đúng `intervalMs` tính từ lúc phát tin) và `nextLookupAt` (nhịp tìm SĐT, 6,5 giây, dưới hạn mức 10 lần/phút của Zalo). Worker tra cứu trước tối đa 3 khách kế tiếp trong lúc chờ nhịp gửi, nên thời gian chạy ≈ số tin × `intervalMs` thay vì (số tin + số khách) × `intervalMs`. Gửi vẫn tuần tự theo thứ tự dòng và thứ tự cột tin nhắn; mỗi lượt giữ lease chỉ làm một thao tác Zalo. Tick quét 250 ms.
- Nhịp gửi được neo theo đồng hồ của DB tại thời điểm phát tin, không theo đồng hồ app.
- Lỗi tạm thời (Zalo 429/giới hạn tốc độ, hạn mức nội bộ, tài khoản offline/đang kết nối lại, lỗi mạng khi tra cứu): chiến dịch giữ `RUNNING`, tin quay về `PENDING`, chờ lùi theo cấp 30 s → 60 s → 120 s → 240 s → 480 s → 600 s (`backoffLevel` 1–6), phát sự kiện SSE `BACKOFF { code, level, retryAt }`. Gửi thành công hoặc tra cứu thành công đặt `backoffLevel = 0`. Vượt cấp 6 thì chiến dịch `PAUSED` với `pauseReason` là mã lỗi thật; `POST :id/resume` chạy lại đúng tin đang chờ, không gửi trùng.
- Không bao giờ gửi lại tin đang `SENDING` hoặc `UNKNOWN`: sau khi mất kết nối giữa chừng, tin được đánh dấu `UNKNOWN`, khách `UNKNOWN_ERROR`, chiến dịch `PAUSED` với `SEND_OUTCOME_UNKNOWN`. Lỗi kiểu captcha/spam/khóa tạm thời vẫn dừng chiến dịch ngay (`PROVIDER_PROTECTION`).
- Summary và danh sách chiến dịch có thêm `backoffLevel`, `lastErrorCode`; summary có thêm `nextLookupAt`. Trạng thái từng tin: `PENDING → SENDING → SENT | REJECTED | UNKNOWN | SKIPPED`; `SENT` chỉ ghi khi Zalo trả mã tin nhắn.
- Hủy/tạm dừng có hiệu lực ngay với mọi tin chưa vào trạng thái `SENDING`; tin đang bay được hoàn tất và ghi nhận, phần còn lại thành `SKIPPED`.
- Migration `20261021140000_zalo_bulk_pipeline` thêm `next_lookup_at`, `backoff_level`, `last_error_code`.
- Chạy kiểm thử tích hợp: tạo MariaDB tạm (ví dụ `docker run -d --name martech100-bulk-test-db -p 127.0.0.1:3319:3306 -e MARIADB_ROOT_PASSWORD=bulktest -e MARIADB_DATABASE=martech100_bulk_test --tmpfs /var/lib/mysql mariadb:10.5`), `DATABASE_URL=mysql://root:bulktest@127.0.0.1:3319/martech100_bulk_test npx prisma migrate deploy`, rồi `ZALO_BULK_TEST_DATABASE_URL=<cùng URL> npx jest src/modules/zalo-bulk`.

## Bulk messaging — phân loại kết quả tra cứu và gửi

Dữ liệu thực tế từ chiến dịch thử: một số điện thoại luôn trả mã Zalo `212` ngay lập tức (6 lần trong 10 giờ), trong khi các số khác tra cứu bình thường. Trước đây lỗi này bị coi là lỗi tạm thời của cả chiến dịch nên chặn khách đầu hàng đợi nhiều giờ rồi tạm dừng. Nay mỗi lỗi được xử lý ở đúng phạm vi:

| Kết quả khách (`status`) | Điều kiện | Xử lý |
|---|---|---|
| `SUCCESS` | Mọi tin đã được Zalo trả mã tin nhắn | — |
| `NOT_FOUND` | Zalo trả mã 216 / không có tài khoản | Kết thúc khách, chuyển khách kế tiếp |
| `SEARCH_RESTRICTED` | Mã 212 hoặc thông báo Zalo nói người dùng không cho phép tìm kiếm | Kết thúc ngay, không thử lại, không tạm dừng chiến dịch |
| `CANNOT_MESSAGE` | Gửi bị từ chối do người nhận chặn tin nhắn người lạ (mã 123) | Tin `REJECTED`, các tin sau `SKIPPED`, chuyển khách kế tiếp |
| `CONNECTION_ERROR` | Lỗi mạng hoặc quá thời gian khi tra cứu (`ECONNRESET`, `ETIMEDOUT`, `fetch failed`, 10 giây) | Thử lại tối đa 3 lần (chờ 7 s, 15 s), sau đó kết thúc khách |
| `UNKNOWN_ERROR` | Mã lỗi Zalo khác | Thử lại tối đa 3 lần rồi kết thúc khách; lỗi khi gửi thì tin `UNKNOWN`, chiến dịch tạm dừng, không bao giờ gửi lại |

- Lỗi toàn tài khoản vẫn xử lý ở cấp chiến dịch: Zalo 429, hạn mức nội bộ, tài khoản offline → backoff 30 s … 600 s rồi tạm dừng; captcha/spam/401/403 → tạm dừng ngay.
- Timeout từng bước: kiểm tra kết nối 5 s, tra cứu 10 s, gửi 30 s.
- Cột mới trong `zalo_bulk_recipients`: `error_detail` (thông báo của Zalo, đã gỡ số dài và cắt 255 ký tự, chỉ lấy từ lỗi API của Zalo), `lookup_attempts`; trong `zalo_bulk_messages`: `error_detail`. API danh sách khách trả thêm `errorDetail`, `lookupAttempts`; mỗi tin trả `errorDetail`.
- SSE: `RECIPIENT_RESULT` và `MESSAGE_RESULT` mang `errorCode`, `providerCode`, `errorDetail`; sự kiện mới `LOOKUP_RETRY { recipientId, rowNumber, attempt, maxAttempts, errorCode, providerCode, errorDetail, retryAt }`; `LOOKUP_STARTED` mang `attempt`.
- File xuất Excel: nhãn tiếng Việt cho trạng thái mới và cột cuối `Chi tiết lỗi`.
- Migration `20261022100000_zalo_bulk_failure_detail`.

## Bulk messaging — tối ưu tốc độ gửi

- **Tra cứu có cache:** bảng `zalo_bulk_lookup_cache` theo (nick Zalo, SĐT) lưu kết quả `RESOLVED` (7 ngày), `NOT_FOUND` (12 giờ), `SEARCH_RESTRICTED` (24 giờ). Chiến dịch sau gặp lại số đã tra không gọi Zalo, không tốn hạn mức tra cứu 6,5 giây; sự kiện `RECIPIENT_RESOLVED` mang `cached: true`. Lỗi kết nối/không xác định không được cache.
- **Nhịp gửi:** tin kế tiếp cho cùng một khách cách `max(2,5 s, 25% intervalMs)`; chuyển sang khách mới cách đủ `intervalMs`. Toàn tài khoản không quá 8 tin/phút (cửa sổ trượt 60 s, tính trên mọi chiến dịch của nick), thấp hơn hạn mức nội bộ 10/phút của connector để chừa chỗ cho tin nhắn thủ công. Chạm trần thì lùi `nextActionAt` đến khi cửa sổ trống, không gửi sớm.
- **Không chờ vô ích:** worker được đánh thức đúng thời điểm đến hạn (timer theo `nextActionAt`/`nextLookupAt`) và ngay khi `start`/`resume`/`cancel`; vòng quét an toàn còn 1 giây. Nhịp gửi vẫn neo theo thời điểm phát tin theo đồng hồ DB nên không rút ngắn khoảng cách thực.
- **SSE đẩy ngay:** mỗi commit của worker/lệnh điều khiển báo cho luồng SSE qua `ZaloBulkSignals`; luồng truy vấn lại sau tối đa 25 ms thay vì chờ chu kỳ 2 s (chu kỳ 2 s vẫn là dự phòng cho nhiều tiến trình).
- **Ít truy vấn hơn mỗi lượt:** chiếm lease không dùng transaction, đọc song song, khôi phục `SENDING` chỉ chạy khi chiếm lại lease hết hạn, không đếm/đọc lại tin vừa cập nhật.
- Migration `20261023100000_zalo_bulk_lookup_cache` (bảng cache và index `attempted_at`) phải được áp dụng trước khi chạy bản mới.

## Bulk messaging — lỗi theo khách không bao giờ dừng chiến dịch

Quy tắc: lỗi của một khách chỉ kết thúc khách đó rồi chuyển khách kế tiếp. Chiến dịch chỉ `PAUSED` khi lỗi ảnh hưởng toàn tài khoản hoặc hệ thống (`PROVIDER_AUTH_OR_RESTRICTION` 401/403, `PROVIDER_PROTECTION` captcha/spam/khóa, hết cấp backoff của 429/offline/hạn mức nội bộ, `OWNER_NO_LONGER_ADMIN`, `INTERNAL_WORKER_ERROR`, `INBOX_PERSISTENCE_FAILED`, `REPEATED_PROVIDER_ERRORS`).

| Trạng thái khách | Bằng chứng | Ghi chú |
|---|---|---|
| `SELF_SEND` | Zalo ID tra cứu được bằng đúng `externalUserId` của nick đang gửi | `errorCode = SELF_SEND`, không gửi tin. Không có `externalUserId` thì không kết luận. Kiểm tra lại ngay trước khi gửi cho khách đã tra cứu từ trước |
| `UNVERIFIED` | Zalo trả ID không hợp lệ, lỗi lạ khi tra cứu sau 3 lần thử, xung đột loại hội thoại | Lưu mã Zalo và nội dung lỗi trong `errorCode`, `providerCode`, `errorDetail` |
| `SEARCH_RESTRICTED`, `NOT_FOUND`, `CANNOT_MESSAGE`, `CONNECTION_ERROR` | Như mục phân loại trước | Không thử lại thêm |
| `UNKNOWN_ERROR` | Lỗi lạ sau khi đã phát tin hoặc tin đang gửi bị gián đoạn | Tin ở trạng thái `UNKNOWN`, không bao giờ gửi lại |
| `SKIPPED` với `DUPLICATE_ZALO_USER` | Hai số cùng một Zalo ID trong một chiến dịch | Chỉ khách đầu tiên được gửi |

- Bộ ngắt an toàn: 5 khách liên tiếp kết thúc bằng `UNKNOWN_ERROR`, `CONNECTION_ERROR` hoặc `UNVERIFIED` (`failureStreak`) thì chiến dịch tạm dừng với `REPEATED_PROVIDER_ERRORS`. Bộ đếm về 0 khi một tin gửi thành công hoặc khi Zalo trả phán quyết rõ ràng khi gửi (ví dụ chặn người lạ); tra cứu thành công không đặt lại bộ đếm.
- Tiếp tục chiến dịch (`POST :id/resume`): trước khi chạy lại, hệ thống kết thúc những khách đã có lý do lỗi vĩnh viễn (hạn chế tìm kiếm, không tìm thấy, chặn người lạ, trùng tài khoản, ID không hợp lệ, trùng ID, đã hết số lần thử tra cứu) và những khách đã có tin bị từ chối hoặc không rõ kết quả; sự kiện `RECIPIENT_RESULT` kèm `settledOnResume: true`. Khách còn lượt thử tra cứu vẫn được thử tiếp. Bộ đếm lỗi và backoff được đặt lại.
- Phục hồi sau gián đoạn không còn tạm dừng chiến dịch: tin đang gửi bị gián đoạn thành `UNKNOWN`, khách `UNKNOWN_ERROR`, chiến dịch chạy tiếp khách khác.
- Summary có thêm `failureStreak`. Migration `20261024100000_zalo_bulk_failure_streak`.

## Bulk messaging — nguyên nhân import/nút Gửi lỗi trên VPS và cách khắc phục

Đối chiếu bằng cách chạy bản build production trong Docker (cùng Node 22.22.2, `NODE_ENV=production`, Nginx mặc định ở phía trước, giới hạn 1 CPU / 768 MB, Excel mẫu `Test.xlsx` và file 5.000 khách × 6 tin):

- Môi trường khỏe: `Test.xlsx` tạo bản nháp trong ~0,5 giây (0,57 giây của luồng Excel là khởi động worker thread); 5.000 × 6 tin ~4,4–5,6 giây, trong đó đọc Excel 1,6 giây, ghi DB 1,9 giây. Không có công đoạn nào tự treo, kể cả khi bị giới hạn CPU/RAM.
- Nguyên nhân gây lỗi chỉ xảy ra khi môi trường lệch:
  1. `ZALO_BULK_WORKER_ENABLED` mặc định `false` ở `docker-compose.yml`/`.env.example`: API trả `workerEnabled=false`, nút Gửi của FE (`canSend` đòi `workerEnabled`) bị khóa dù bản nháp đã tạo. Nay mặc định `true`; chỉ tắt khi đặt `false`.
  2. Container không tự chạy migration (`RUN_MIGRATIONS` mặc định `false`). DB thiếu cột mới thì import trả 500 `column next_lookup_at does not exist`, danh sách khách trả 500 (FE giữ `resultsError` nên không bật Gửi); nếu worker bật thì container thoát mã 1 ngay khi khởi động và bị restart liên tục (Nginx trả 502/treo). Nay backend luôn khởi động, ghi log hướng dẫn, mọi endpoint Bulk trả 503 `BULK_SCHEMA_OUTDATED` kèm lệnh cần chạy, và tự kiểm tra lại mỗi 30 giây nên chạy `prisma migrate deploy` xong không cần khởi động lại.
  3. Nginx mặc định `client_max_body_size 1m`: workbook lớn hơn 1 MB bị trả 413 dạng HTML. Cần đặt tối thiểu `client_max_body_size 6m;` cho location của API.
- Kiểm tra nhanh trên VPS (chỉ đọc, tùy chọn tạo một bản nháp, không gửi tin): `./scripts/diagnose-bulk-import.sh --help`.
- Import, xem trước và danh sách kết quả không phụ thuộc worker gửi Zalo; `workerEnabled` chỉ phản ánh worker có thể gửi (đã bật và schema đủ).

## Bulk messaging — gửi bằng nhiều nick cùng lúc (lane)

- **Mô hình:** mỗi (chiến dịch, nick) là một `ZaloBulkLane` (bảng `zalo_bulk_lanes`) có lease, nhịp gửi (`nextActionAt`, `nextLookupAt`), backoff, `failureStreak`, trạng thái và `activeAccountId` (unique, giữ chỗ nick) riêng. `ZaloBulkCampaign` chỉ còn cấu hình và trạng thái tổng hợp do `refreshCampaign` (`zalo-bulk-lanes.ts`) tính từ các lane; `campaign.accountId` là nick đầu tiên. Người nhận có `laneId`.
- **API:** `POST /import` nhận `accountIds` (lặp field, mảng JSON hoặc chuỗi phẩy; tối đa 50) hoặc `accountId` cũ. SĐT duy nhất được chia vòng tròn theo thứ tự `accountIds` (lệch tối đa 1 khách). Mỗi khách chỉ thuộc một lane nên nhận Tin 1…N từ đúng một nick. `GET /:id` thêm `accountIds` và `lanes[]` (trạng thái, `pauseReason`, `counts`, `progress` từng nick). Export thêm cột "Nick gửi". Sự kiện SSE mang `laneId`/`accountId`; thêm `LANE_RUNNING`, `LANE_PAUSED`, `LANE_COMPLETED`.
- **An toàn:** giới hạn tính theo từng nick (8 tin/60 s trên mọi chiến dịch của nick, nhịp trong cùng khách, 6,5 s giữa các lần tra cứu, backoff 30 → 600 s, bộ ngắt 5 khách lỗi). Lỗi toàn tài khoản (đăng nhập, bảo vệ/captcha, offline, rate-limit) chỉ tạm dừng lane của nick đó, các lane khác chạy tiếp. **Không bao giờ** chuyển khách sang nick khác. Trùng trong cùng chiến dịch bị chặn bởi unique `(campaignId, phone)` và `(campaignId, targetUserId)` xuyên lane; chiến dịch mới được gửi lại. Một nick chỉ có một chiến dịch hoạt động (409 nếu bận). Start/pause/resume/cancel áp dụng cho toàn chiến dịch; resume chỉ chạy lại các lane đang tạm dừng.
- **Import:** hàng SĐT sai (`INVALID_PHONE`) hoặc trùng (`DUPLICATE_PHONE`, giữ hàng đầu) không còn làm hỏng cả file mà được bỏ qua và báo trong `skipped {count, duplicates, invalid, rows[≤200]}` (ở response và sự kiện `IMPORTED`); chỉ lỗi 400 khi không còn khách hợp lệ. Ô Excel định dạng từng phần (rich text) được đọc thành văn bản thuần.
- **Hiệu năng:** worker xử lý tối đa `BULK_MAX_CONCURRENT_LANES` (16) lane song song; `ZaloBulkSignals` + dirty-campaign flush giảm truy vấn tổng hợp, đối soát 5 giây. Nên đặt `connection_limit` của Prisma ≥ số lane + 8 (ví dụ 30).
- **Migration:** `20261025100000_zalo_bulk_lanes` (mở rộng, không mất dữ liệu: mỗi chiến dịch cũ thành một lane có id = id chiến dịch). Đã áp dụng vào DB local `martech100_zalo_e2e` (xem mục ảnh bên dưới); chưa deploy lên VPS. Khi DB thiếu migration, các endpoint Bulk trả 503 `BULK_SCHEMA_OUTDATED`.
- **Kiểm thử:** `zalo-bulk.integration.spec.ts` (lane-aware, MariaDB `_test`), `zalo-bulk.http.spec.ts`, `zalo-bulk-workbook.spec.ts`, `zalo-bulk-schema.spec.ts`; chỉ dùng adapter mock, không gửi tin thật. Với `Copy of Test.xlsx` thật: 509 hàng → 466 khách hợp lệ (38 trùng, 5 SĐT sai bị bỏ qua), chia 156/155/155 cho 3 nick, 1864 tin gửi đủ thứ tự, không trùng.

## Bulk messaging — gửi chữ và ảnh từ file Excel

- **Nhận diện:** parser (`zalo-bulk-workbook.service.ts` + `zalo-bulk-images.ts`) đọc cả ô chữ lẫn ô ảnh của `Tin nhắn 1…N`, giữ đúng thứ tự cột, bỏ ô trống. Hỗ trợ 3 nguồn ảnh: Picture in Cell của Excel (`vm` → `xl/metadata.xml` → `xl/richData` → `xl/media`), công thức `DISPIMG` của WPS (`xl/cellimages.xml`) và ảnh neo ô trong `xl/drawings` (ánh xạ theo ô chứa góc trên-trái; nhiều ảnh cùng ô xếp trái→phải, trên→dưới; chữ trong ô gửi trước ảnh). XML đọc bằng `saxes` (đã là phụ thuộc của exceljs, nay khai báo trực tiếp `saxes@5.0.1`).
- **Hợp lệ:** chỉ JPEG/PNG/GIF/WebP (kiểm chữ ký + kích thước), mỗi ảnh ≤ 5 MB, tối đa 5.000 ảnh khác nhau; ảnh hỏng/không hỗ trợ/quá 5 MB **không làm hỏng cả file**: chỉ tin ảnh đó bị bỏ, các tin còn lại của khách được đánh lại thứ tự và vẫn gửi, khách hết tin thì thành `SKIPPED`/`NO_MESSAGE_CONTENT`. Response và sự kiện `IMPORTED` có `imageWarnings [{rowNumber, cell, sourceColumn, reason}]` (200 mục đầu; `UNSUPPORTED_IMAGE`, `IMAGE_TOO_LARGE`, `TOO_MANY_IMAGES`). Ảnh ở cột SĐT, hàng tiêu đề, cột ngoài `messageOrder` hoặc ở hàng bị bỏ qua (SĐT sai/trùng) không lưu, chỉ đếm vào `images.ignored`. Response import có `images {unique, references, ignored, failed}`.
- **Lưu trữ:** bảng `zalo_bulk_assets` lưu mỗi ảnh một lần theo `(user_id, sha256)`, chèn theo lô ≤ 4 MB; `zalo_bulk_messages` có thêm `kind` (`TEXT`|`IMAGE`, mặc định `TEXT`) và `asset_id`. Truy vấn danh sách/kết quả không đọc dữ liệu ảnh. Worker giữ cache LRU 24 MB (`ZaloBulkAssetStore`). Fingerprint chữ thuần giữ nguyên như cũ; ảnh đóng góp SHA-256.
- **Gửi:** worker gọi `adapter.sendImage` (đi qua `ZaloInboxSyncService.sendMessage` với attachment, tức đường gửi ảnh sẵn có và hạn mức 10 lượt/phút của connector); vẫn dùng checkpoint `SENDING`, lease/fence, nhịp theo nick, cửa sổ 8 tin/60 s (ảnh tính 1 tin), timeout 60 s. Kết quả không chắc chắn là `UNKNOWN`, không bao giờ upload lại; lỗi ảnh của một khách chỉ kết thúc khách đó. Ảnh mất bản lưu trữ không bao giờ gửi: tin đó thành `SKIPPED` (`IMAGE_ASSET_MISSING`, sự kiện `MESSAGE_RESULT` status `SKIPPED`), không gọi Zalo và khách vẫn nhận các tin còn lại.
- **Báo cáo:** sự kiện `MESSAGE_SENDING/SENT/RESULT` có `kind`; summary có `imageCounts` và `progress.sentImages` (cả toàn chiến dịch lẫn từng lane); export có nhãn `[Ảnh] image-<sha12>.<ext>` cùng trạng thái và mã tin Zalo; `GET /:id/assets/:assetId` trả ảnh cho FE xem trước (chỉ chủ chiến dịch, header `nosniff`, CSP sandbox).
- **Migration:** `20261027100000_zalo_bulk_images` (mở rộng, không mất dữ liệu; tin cũ mặc định `TEXT`). Cần `max_allowed_packet` ≥ 16 MB (mặc định) và Nginx `client_max_body_size 6m`.
- **DB local (2026-10-23):** sao lưu trước ở `D:\MCI\db-backups\martech100_zalo_e2e-before-bulk-images-20261023T152701.sql` (+ `.sha256`). Lịch sử `_prisma_migrations` của DB này không đều (13 migration cũ không có bản ghi, 2 bản ghi dở của Facebook) nên **không dùng `prisma migrate deploy`**; đã chạy từng `migration.sql` theo thứ tự rồi `prisma migrate resolve --applied`: `20261019120000_add_webhook_apps`, `20261023100000_zalo_bulk_lookup_cache`, `20261024100000_zalo_bulk_failure_streak`, `20261025100000_zalo_bulk_lanes`, `20261026100000_webhook_apps_org_scope`, `20261027100000_zalo_bulk_images`. Hai migration webhook của main được áp dụng cùng vì bản build hiện tại gộp module webhook. Đã thử trước trên bản khôi phục từ file sao lưu: 15 chiến dịch → 15 lane, 0 recipient mồ côi, 106 tin đều `TEXT`.
- **Hạn chế còn lại ở FE:** `excel-plan.ts` (`contentProblem`/`describePlanProblem`) vẫn chặn cả file khi có ảnh không hỗ trợ hoặc quá 5 MB, trái với BE (BE chỉ cảnh báo và bỏ ảnh đó). FE cần đếm cảnh báo thay vì chặn, và đọc `images.failed` + `imageWarnings` từ kết quả import.
- **Kiểm thử:** `zalo-bulk-images.spec.ts` (Picture in Cell, WPS, ảnh neo ô, ảnh bỏ qua, ảnh giả, fingerprint), `zalo-bulk.adapter.spec.ts` (gửi ảnh), `zalo-bulk.integration.spec.ts` (lưu một lần, đa nick, đúng thứ tự, lỗi một khách, ảnh mất, khôi phục sau crash, endpoint ảnh), `zalo-bulk.http.spec.ts`; fixture XLSX ở `src/test-setup/zalo-bulk-xlsx.ts`. Tất cả dùng adapter giả, không gửi tin thật. Với `zalo.xlsx` thật: 5 khách, 2 ảnh dùng chung (48.782 B và 94.878 B), 20 tin (10 ảnh) gửi đủ thứ tự từ 3 nick, ảnh lưu 2 bản.

## Bulk messaging — nhiều chiến dịch mỗi nick, hẹn giờ và hàng đợi

- **Mô hình:** một nick có thể có nhiều chiến dịch (tối đa 100 chiến dịch chưa xong mỗi admin). Mỗi lane (một nick của một chiến dịch) có trạng thái mới `SCHEDULED` và `scheduled_at` (UTC). Chiến dịch tổng hợp: `RUNNING` nếu còn lane chạy, `SCHEDULED` nếu chỉ còn lane chờ, `PAUSED` nếu có lane tạm dừng và không lane nào chạy.
- **API:** `POST /import` nhận thêm `scheduledAt` (field thứ 7, `IMPORT_TEXT_FIELDS = 7`); `POST /:id/schedule {scheduledAt}` đặt/sửa lịch (idempotent); `POST /:id/unschedule` hủy lịch về `DRAFT`; `start` = gửi ngay (ghi đè lịch); `pause`/`resume`/`cancel` dùng được cho chiến dịch `SCHEDULED`; `GET /queue` liệt kê theo nick chiến dịch đang chạy và hàng chờ; `GET /:id/source` tải lại file Excel gốc.
- **Múi giờ:** `scheduledAt` không có offset được hiểu là `Asia/Ho_Chi_Minh` (UTC+7), có `Z`/offset thì quy đổi; DB lưu UTC (cần múi giờ DB/kết nối là UTC); phản hồi có `scheduledAt` (UTC), `scheduledAtLocal` (`...+07:00`), `timezone`. Phải ở tương lai ≥ 1 giây và ≤ 366 ngày, sai thì 400 `BULK_INVALID_SCHEDULE`.
- **Scheduler:** `ZaloBulkScheduler` (`zalo-bulk-schedule.ts`) chạy trong tick 1 giây của worker, đọc giờ DB, mỗi nick tối đa một lane đến hạn mỗi lượt (sắp theo `scheduledAt`, `createdAt`, `position`), bỏ qua nick đang bận hoặc không `CONNECTED`. Kích hoạt là `UPDATE` có điều kiện + khóa unique `active_account_id`, nên nhiều tiến trình/retry chỉ kích hoạt đúng một lần và không bao giờ có hai chiến dịch cùng chạy trên một nick. Lỡ giờ (BE tắt, nick offline/bận) vẫn chạy muộn, `LANE_RUNNING` ghi `delayMs`. Sau khi kích hoạt dùng nguyên đường gửi cũ (chữ, ảnh, checkpoint, lease, nhịp 8 tin/60 s, backoff, lỗi từng khách).
- **Hàng đợi:** các nick khác nhau chạy song song; cùng nick chạy tuần tự. `start` khi nick bận không còn trả 409 mà xếp hàng (`LANE_QUEUED`, `scheduledAt = now`). Summary lane có `scheduledAt` và `queue {position, blockedBy {campaignId, name}}` (không cache khi còn lane chờ).
- **Tạm dừng chiến dịch đã hẹn:** lane thành `PAUSED` với `pauseReason = SCHEDULE_PAUSED`, không giữ nick; `resume` đưa về `SCHEDULED` đúng giờ cũ (đã quá giờ thì chạy ngay khi nick rảnh).
- **Lưu trữ:** file Excel gốc ở `zalo_bulk_sources`, ảnh ở `zalo_bulk_assets`, khách/tin/lane/lịch ở các bảng bulk; không phụ thuộc trình duyệt.
- **Migration:** `20261028100000_zalo_bulk_schedule` (mở rộng, không mất dữ liệu). **Chưa áp dụng vào DB local `martech100_zalo_e2e`** và chưa deploy; BE đang chạy là bản build trước đó. Khi áp dụng dùng cách thủ công của DB này (từng `migration.sql` rồi `prisma migrate resolve --applied`), không dùng `migrate deploy` vì lịch sử `_prisma_migrations` không đều.
- **Kiểm thử:** `zalo-bulk-schedule.spec.ts` (múi giờ), `zalo-bulk.schedule.integration.spec.ts` (đồng hồ giả lập: hẹn giờ, sửa/hủy lịch, tạm dừng/tiếp tục, hàng đợi cùng nick, song song khác nick, đua nhiều scheduler, khôi phục sau restart, nick offline, lưu Excel), `zalo-bulk.http.spec.ts`; toàn bộ dùng adapter giả, không gửi tin thật.
- **FE cần bổ sung:** kiểu `CampaignStatus` thêm `SCHEDULED`; thêm màn hẹn giờ/sửa lịch/hủy lịch, hiển thị `scheduledAtLocal`, `queue` của lane và trang hàng đợi theo nick.
