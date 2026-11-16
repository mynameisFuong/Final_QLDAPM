# Chẩn đoán database test MARTECH 100 — 14/10/2026

Backend đang chạy source commit `689cc36c5adfae1c8830edadcee35878118b3d62`.
Database được kiểm tra: MariaDB 10.5.29, `127.0.0.1:3308`, schema
`martech100_zalo_e2e`, container `martech100-mariadb105`, volume
`martech100_mariadb_data`. Frontend ở `localhost:3000`, API ở
`localhost:4000/api/v1`. Không sử dụng database production.

**Chỉ chẩn đoán và chuẩn bị SQL. Chưa chạy bất kỳ SQL sửa schema/backfill nào,
chưa dừng/restart container trong lượt chẩn đoán này, chưa sửa migration ledger.**

## API và nguyên nhân đã xác nhận

| API GET | Bằng chứng trong log Backend ngày 14/10 | Cấu trúc thiếu |
| --- | --- | --- |
| `/api/v1/integrations/zalo-personal/friends?page=1&limit=20` | `HttpExceptionFilter` báo unhandled request; Prisma báo column does not exist | `zalo_conversations.peer_seen_message_id` |
| `/api/v1/inbox/zalo/conversations` | `HttpExceptionFilter` báo unhandled request; Prisma báo column does not exist | `zalo_messages.deleted_at` |
| `/api/v1/tiktok/marketing?days=365` | Cũng có lỗi thiếu cột trong log | `tiktok_accounts.connection_type` |

Log Zalo được ghi nhận lúc khoảng 14:18–14:19 giờ Việt Nam. Không cần lấy
token từ Frontend hay giả mạo đăng nhập để xác nhận lỗi đã xuất hiện.

Danh bạ gọi `ZaloCustomerIdentityResolver.batch` để kết hợp friend với hội
thoại và tag; truy vấn conversation lấy các scalar fields mới. Inbox dùng
`CONVERSATION_INCLUDE`, lọc message bằng `deletedAt`, lấy tag, mentions và
`seenBy`. Vì vậy chỉ thêm một cột đầu tiên được báo lỗi sẽ chưa sửa đủ các
truy vấn này. Prisma truy vấn cột/bảng chưa tồn tại dẫn đến HTTP 500; kiểm tra
SQL chỉ đọc trước đó xác nhận lỗi MariaDB 1054. Đây là lỗi schema không đồng
bộ, không phải bằng chứng lỗi CORS hay cổng Frontend.

## Toàn bộ cấu trúc thiếu

Prisma DMMF, metadata `information_schema` và `prisma migrate diff` chỉ đọc
đều xác nhận **16 cột và 3 bảng thiếu**:

| Bảng | Cột thiếu | Migration nguồn |
| --- | --- | --- |
| `zalo_conversations` | `peer_seen_message_id`, `peer_seen_at` | `20261008120000_add_zalo_peer_seen` |
| `zalo_messages` | `deleted_at` | `20261008201128_add_zalo_message_deleted_at` |
| `zalo_messages` | `mentions` | `20261013160000_zalo_message_mentions` |
| `zalo_tags` | `user_id` | `20261013120000_zalo_tags_per_user` |
| `tiktok_accounts` | `connection_type`, `public_username`, `public_channel_url` | `20261009090000_add_tiktok_public_channel_connection` |
| `tiktok_videos` | `content_type`, `image_urls` | `20261009095500_add_tiktok_content_type` |
| `tiktok_videos` | `source_type` | `20261009101500_add_tiktok_content_source` |
| `tiktok_videos` | `play_url` | `20261009103000_add_tiktok_video_play_url` |
| `tiktok_videos` | `music_url`, `music_title`, `music_author` | `20261009113000_add_tiktok_content_music` |
| `youtube_videos` | `dislike_count` | `20261007113000_youtube_video_dislike_count` |

| Bảng chưa tồn tại | Migration nguồn |
| --- | --- |
| `zalo_conversation_seen_by` | `20261008130000_add_zalo_group_seen_by` |
| `tiktok_crawler_credentials` | `20261013143000_add_tiktok_manual_crawler_token` |
| `youtube_channel_analytics_daily` | `20261007100000_youtube_analytics_daily` |

Các drift khác đã xác nhận:

- `zalo_tags.account_id` vẫn NOT NULL và FK xóa CASCADE theo nick. Source mới
  tạo tag chỉ với `user_id`, nên chỉ thêm `user_id` vẫn làm tạo tag thất bại.
  Unique `(user_id, name)` chưa tồn tại.
- Bốn cột TikTok `access_token`, `refresh_token`, `access_expires_at`,
  `refresh_expires_at` vẫn NOT NULL; source public crawl cần chúng nullable.
  Thiếu index TikTok mới theo loại kết nối và nguồn video.
- `organization_members` vẫn unique trên `user_id`; thiếu index `user_id`
  và composite unique `(org_id, user_id)` của tính năng nhiều tổ chức. Đây
  không phải nguyên nhân hai HTTP 500 Zalo hiện tại. Không sửa membership,
  role hay CRM scope trong bản SQL Zalo; tính năng thêm nhiều tổ chức vẫn
  cần phương án riêng. Quyền mặc định CRM vẫn là membership sớm nhất.

## Lịch sử migration và lý do không chạy toàn bộ migrate deploy

Repository có 66 migration. Database có 49 record: 47 lần thành công và
2 record rollback cũ, không có migration thất bại đang chưa xử lý. Có 19
migration trong repository chưa được ghi nhận thành công. `prisma migrate
status` exit 1 vì các migration còn pending; schema Prisma tự nó validate PASS.

Sau merge, image/Prisma Client đã cập nhật, còn database giữ cấu trúc cũ.
`RUN_MIGRATIONS=false` đúng yêu cầu bảo vệ dữ liệu, nên restart/rebuild không
tự đồng bộ database. Metadata xác nhận một số sửa chữa đã có thực tế dù
migration tương ứng chưa được ghi nhận; không suy ra schema chỉ từ ledger.

Các điểm chặn việc chạy nguyên chuỗi migration:

1. `20261006120000_repair_zalo_tags_engine` có DELETE các tag/link orphan và
   thêm FK đã tồn tại trên database này. Bảng tag/link thực tế đã InnoDB.
2. `20261012150000_repair_zalo_c1_state_myisam` CREATE lại receipts/send
   attempts và thêm FK preferences đã tồn tại. Có dữ liệu receipts/preferences;
   không chạy lại hoặc thay thế các bảng này.
3. `20261013120000_zalo_tags_per_user` xóa/gộp tag và link trùng, rồi DROP
   `account_id`. Không phù hợp yêu cầu giữ toàn bộ cột và dữ liệu hiện tại.
4. SHA-256 SQL `20261008160000_zalo_friends` khác checksum đã ghi nhận,
   kể cả khi thử chuẩn hóa CRLF thành LF. Cần đối chiếu bản SQL gốc trước khi
   hòa giải ledger, không sửa checksum trực tiếp hoặc đánh dấu applied hàng loạt.
5. Các migration tổ chức/role trung gian thay đổi dữ liệu quyền rồi bỏ cấu
   trúc cũ; không cần cho việc khôi phục hai API Zalo.

Prisma diff tự sinh còn DROP `zalo_tags.account_id`; output đó chỉ được đọc
để chẩn đoán, không lưu thành migration chạy tự động và không thực thi.

## Tác động dữ liệu đã kiểm tra

Đây là snapshot trong lúc Backend đang chạy; sync/cron có thể tiếp tục thêm
hoặc cập nhật dữ liệu. Phải lấy baseline mới khi dừng Backend để bảo trì.

| Bảng | Số dòng tại snapshot |
| --- | ---: |
| `zalo_conversations` | 193 |
| `zalo_messages` | 3315 |
| `zalo_friends` | 85 |
| `zalo_tags` | 2 |
| `zalo_friend_tags`, `zalo_conversation_tags` | 0 mỗi bảng |
| `zalo_message_receipts` | 2307 |
| `zalo_conversation_preferences` | 186 |
| `crm_profiles`, `crm_identities` | 118 mỗi bảng |
| `crm_activities` | 202 |
| `crm_tags`, `crm_profile_tags` | 0 mỗi bảng |

Kiểm tra chỉ đọc: không có tag thiếu account/user hợp lệ, không trùng tên
tag theo user, không có link tag khác chủ sở hữu. Các bảng Zalo được tác động
đều InnoDB; ID parent và charset/collation phù hợp FK của bảng seen-by mới.
Không đọc/xuất tên, nội dung tin nhắn, mật khẩu hoặc token vào báo cáo.

## SQL đã chuẩn bị để duyệt

- `20261014-zalo-preflight.sql`: metadata, counts và kiểm tra owner/duplicate,
  chỉ đọc. Có thể dùng lại trước thời điểm sửa đã được duyệt.
- `20261014-zalo-repair.review.sql`: ưu tiên sửa Zalo, thêm 5 cột và 1 bảng.
  Điền `zalo_tags.user_id` từ đúng `zalo_personal_connections.user_id`, giữ
  nguyên tag ID/tên/màu/account_id và mọi link. Đổi account_id thành nullable
  để phù hợp INSERT của source mới, thêm unique `(user_id,name)`. Thay riêng
  quy tắc FK account thành SET NULL để xóa nick trong tương lai không xóa tag
  dùng chung của user; không bỏ quan hệ FK. Giữ index account/name cũ.
- `20261014-zalo-postflight.sql`: truy vấn kiểm tra sau sửa, chỉ đọc. Chưa
  chạy vì schema vẫn thiếu. So sánh các cột cũ/ID/link với backup; counts đơn
  thuần không chứng minh dữ liệu được giữ nguyên.
- `20261014-other-modules-repair.review.sql`: tùy chọn sau, thêm 11 cột và
  2 bảng TikTok/YouTube, nới nullable bốn trường token/expiry. Không cần chạy
  file này để sửa Zalo. Không thay đổi role, membership hoặc CRM rows.

Các file review nằm ngoài `prisma/migrations`, không được Prisma deploy tự
động thực thi. SQL cố ý dừng khi schema bắt đầu không đúng/đã chạy một phần,
không tự gộp/xóa duplicate. Dừng ở lỗi đầu tiên, tuyệt đối không dùng `--force`.

## Trình tự đề xuất sau khi được duyệt

1. Xác nhận đúng container/database local; ghi inventory container/volume.
   Dừng riêng Backend để listener/cron không ghi trong thời gian bảo trì.
2. Tạo backup toàn bộ database, gồm `_prisma_migrations`, schemas, dữ liệu,
   triggers/routines/events nếu có. Bảo vệ file backup vì chứa dữ liệu/token.
   Chọn dump nhất quán với engine thực tế; `--single-transaction` chỉ bảo đảm
   InnoDB, không thay thế read locks nếu có bảng ngoài InnoDB hoặc writer khác.
   Kiểm chứng backup bằng restore vào database/container cô lập mới, không
   ghi đè database đang dùng. Không chỉ dựa vào backup file tồn tại.
3. Chạy preflight mới, lưu baseline cũ; thử SQL và các API trên bản clone.
   Kiểm tra tag create/update theo user, ID/link giữ nguyên và quyền chéo user/
   tổ chức. Hiện chưa chạy rehearsal hay integration trên clone trong lượt này.
4. Chỉ sau khi backup/rehearsal PASS và có duyệt thực thi, chạy SQL Zalo trên
   database test, kiểm tra postflight và so sánh dữ liệu cũ với backup trước
   khi restart riêng Backend. Giữ `RUN_MIGRATIONS=false`.
5. Dùng phiên đăng nhập hợp lệ của Frontend để thử danh bạ, danh sách hội
   thoại, lịch sử tin nhắn và tag; kiểm tra log không còn thiếu cột/bảng.
   Health/readiness 200 không đủ chứng minh các API nghiệp vụ PASS.
6. Lập kế hoạch riêng hòa giải lịch sử migration bằng chứng từng migration.
   Không tự sửa ledger, chạy migrate deploy/dev/db push hay mark applied
   cả chuỗi. Schema chủ ý giữ account_id cũ sẽ còn khác Prisma datamodel.

## Rủi ro và trạng thái kiểm tra

- PASS: Prisma validate; kết nối DB; đối chiếu metadata và diff chỉ đọc;
  kiểm tra orphan/duplicate/owner tag trước sửa.
- PASS: đánh giá cả 4 biểu thức guard bằng SELECT chỉ đọc trên database
  hiện tại. Kiểm tra tĩnh SQL không có DELETE/TRUNCATE/REPLACE, DROP bảng/cột
  hoặc sửa ledger. Hai file repair bao phủ đúng 16 cột/3 bảng thiếu, không
  thêm cột/bảng ngoài danh sách. Đây không phải thử nghiệm thực thi DDL.
- CHƯA ĐỒNG BỘ: migration status có 19 pending, một checksum mismatch;
  database thiếu 3 bảng/16 cột và một số index/nullable constraints.
- FAIL hiện tại: hai API Zalo trong log; query cột Zalo mới báo SQL 1054.
- CHƯA CHẠY: SQL repair, rehearsal trên clone, postflight và API sau sửa.
  Không tuyên bố migration đã an toàn qua thử nghiệm thực thi.
- DDL MariaDB implicit commit, có metadata lock và có thể rebuild/copy bảng;
  ROLLBACK không hoàn tác toàn bộ file. Script đặt lock wait 5 giây; nếu lỗi
  giữa chừng phải kiểm tra lại trạng thái, không chạy lại mù quáng.
- Backfill owner là một UPDATE có chủ đích trên cột mới, chưa thực thi. Nếu
  dữ liệu thay đổi sinh duplicate/orphan trước lúc sửa, guard dừng để xử lý
  riêng; không tự sửa bằng xóa/gộp tag.
- Nullable trạng thái mới giữ toàn bộ lịch sử hiện có nhưng không tái tạo
  bằng chứng seen/delete/mentions quá khứ chưa được lưu. Không đoán hoặc đánh
  dấu xóa các tin nhắn cũ.
- FK account SET NULL là thay đổi hành vi khi xóa nick trong tương lai,
  nhằm giữ tag theo user đúng source mới; cần kiểm tra trên clone. Nếu quay
  về image cũ sau khi đã tạo tag mới không có account_id, image cũ không bảo
  đảm tương thích. Kế hoạch rollback phải dùng backup và tránh ghi đè dữ liệu
  mới phát sinh, chỉ thực hiện sau duyệt riêng.

Không commit, push, deploy, reset, db push, migration apply/resolve, xóa bảng,
cột, dữ liệu hoặc volume trong lượt này.

Chỉ tạo 5 file tài liệu/SQL trong `docs/database`; chưa stage. Không sửa code
ứng dụng, Prisma schema, migration gốc hoặc cấu hình Docker. Lỗi HTTP 500
chưa được khắc phục trên database đang dùng vì đang chờ duyệt phương án.

## Cập nhật sau thử nghiệm bản sao ngày 14/10/2026

Phần trên ghi nhận phiên chẩn đoán ban đầu. Sau khi được phép thử trên bản
sao, backup đã restore thành công vào MariaDB riêng; vòng thử hoàn chỉnh
PASS tại `martech100-zalo-verify-20261014-v2`, `127.0.0.1:3313`.

Vòng đầu phát hiện lỗi MariaDB 1005 do dùng lại tên FK trong cùng ALTER.
SQL review đã đổi tên FK mới thành `zalo_tags_legacy_account_id_fkey`.
Bản SQL sửa đã được thử lại từ đầu trên một bản sao mới từ cùng backup,
không reset/xóa volume cũ. Prisma validate, metadata/index/FK, service đọc
Zalo và 13 kiểm tra hành vi/HTTP harness đều PASS. SHA-256 mọi cột cũ của
cả 65 bảng và số bản ghi đều giữ nguyên, kể cả sau rollback các fixture.

Hai HTTP handler thật trong harness trả 200; auth context được cung cấp
trong harness, chưa phải kiểm thử Frontend/JWT end-to-end. Dữ liệu CRM cũ
được giữ và đọc đủ 118 hồ sơ. Không chạy SQL sửa TikTok/YouTube, migration
tổ chức hoặc thay đổi ledger. Database gốc/cổng 3308 chưa được sửa.

Chi tiết, baseline/hash và kết quả có trong các file ngoài Git:
`D:\MCI\backups\martech100_be\zalo-clone-rehearsal-2026-10-14T07-53-47-460Z.json`
và báo cáo `.md` cùng tên. Chờ người dùng đồng ý trước khi áp dụng vào gốc;
cần backup/baseline và preflight mới vì gốc vẫn hoạt động trong lúc thử.

## Cập nhật sau khi được phép sửa database test ngày 14/10/2026

Người dùng đã xác nhận áp dụng đúng phạm vi thử nghiệm lên database test
`martech100_zalo_e2e`, cổng 3308. Schema cả 65 bảng và ba guard đều khớp
trạng thái rehearsal. Đã dừng riêng Backend, lấy backup mới ngoài Git rồi
áp dụng đúng SQL đã PASS trên bản sao; không chạy migration pending.

Kết quả PASS: mọi cột cũ và số dòng của 65 bảng giữ nguyên theo hash trước
khi Backend chạy lại; 5 cột/1 bảng Zalo cùng index/FK/tag owner đúng. Restart
riêng Backend với RUN_MIGRATIONS=false. Các API thật dùng JWT tại cổng 4000
cho Danh bạ, Inbox, tag, chi tiết và lịch sử đều 200. Đồng bộ nick CONNECTED
trả 200, failures=0, thêm 30 message trong lần gọi kiểm tra. Không còn lỗi
thiếu cột/bảng Zalo trong log lần start mới.

Database/volume không bị restart hoặc thay thế. Dữ liệu tăng/cập nhật bình
thường khi listener/sync chạy lại; hash không đổi đã đối chiếu trước thời
điểm đó. 11 cột/2 bảng TikTok/YouTube và hòa giải migration ledger vẫn ngoài
phạm vi, chưa sửa. Báo cáo đầy đủ ngoài Git:
`D:\MCI\backups\martech100_be\original-zalo-apply-2026-10-14T08-13-07-339Z.md`
và JSON cùng tên. Không commit, push, deploy production hoặc reset/xóa volume.
