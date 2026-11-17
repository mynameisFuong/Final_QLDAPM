# CRM đa kênh — API Backend

Base URL local: `http://localhost:4000/api/v1`. Tất cả API CRM cần JWT Bearer; Health/Readiness không cần JWT.

## Quyền và định danh

- Workspace được suy ra từ người đăng nhập: `org:<organizationId>` nếu là thành viên tổ chức, nếu chưa có tổ chức thì `user:<userId>`. Client không được gửi hoặc ghi đè scope.
- Khi user thuộc nhiều tổ chức, CRM mặc định dùng tổ chức tham gia sớm nhất (`joinedAt`, rồi `id` để thứ tự ổn định); không gộp quyền hoặc tài khoản của các tổ chức. Các API tổ chức vẫn hỗ trợ nhiều tổ chức; CRM chưa có cơ chế chọn workspace.
- Phân công/liên kết kiểm tra membership và quyền nguồn của người được giao trong đúng tổ chức của hồ sơ, thay vì so sánh tổ chức mặc định của hai người. Scope đọc của người được giao vẫn là tổ chức mặc định; phân công không tự đổi workspace hoặc cấp quyền nguồn mới.
- Admin tổ chức xem CRM trong tổ chức và các tài khoản Zalo của thành viên; quyền Facebook vẫn phải được duyệt với `canView`. Nhân viên chỉ xem hồ sơ được phân công cho mình, hoặc do mình tạo khi chưa phân công, đồng thời phải có quyền trên **mọi** tài khoản nguồn của hồ sơ. Phân công không cấp quyền tài khoản Zalo/Facebook mới.
- Khóa chống trùng: `(workspace, channel, sourceAccountId, externalUserId)`. Facebook PSID có scope theo Page, Zalo có scope theo tài khoản. Tên, số điện thoại, email không được dùng để tự gộp.
- Nhóm Zalo và hội thoại với chính tài khoản nguồn không được nhập thành khách hàng cá nhân. Thông tin không có trong cache trả null; không gọi provider để suy đoán thông tin.
- Hồ sơ nguồn không còn identity sau liên kết vẫn được giữ trong database để bảo toàn audit; không xuất hiện trong danh sách khách hàng hoạt động. Không có API xóa hồ sơ/tin nhắn.

## API cho Frontend

| Method | Đường dẫn | Công dụng |
|---|---|---|
| GET | `/crm/profiles` | `{items,total,page,limit}`; lọc `search`, `channel=FACEBOOK\|ZALO`, `tagId`, `assignedTo`; page >= 1, limit <= 100 |
| POST | `/crm/profiles` | Tạo hồ sơ thủ công: name bắt buộc; phone, email, avatarUrl tùy chọn |
| POST | `/crm/profiles/from-source` | Nhập một liên hệ có thật trong cache: `{channel,accountId,externalId}`; trả hồ sơ, kiểm tra quyền kể cả khi đã được nhập trước |
| POST | `/crm/profiles/sync` | Nhập cache theo lô, không gọi provider; xem bên dưới |
| GET | `/crm/profiles/stats` | Tổng khách hàng, chưa phân công, số hồ sơ và số identity theo kênh; một hồ sơ có thể thuộc cả hai kênh |
| GET | `/crm/profiles/assignees` | Nhân viên trong workspace; member chỉ nhận lựa chọn chính mình |
| GET / POST | `/crm/profiles/tags` | Danh sách tag workspace (tối đa 500) / tạo `{name,color?}` |
| GET | `/crm/profiles/:id` | Hồ sơ, identity, thông tin nguồn, tag CRM, tag nguồn và `lastInteractionAt` đọc từ cache nguồn hiện tại |
| PATCH | `/crm/profiles/:id` | `{version,name?,phone?,email?,avatarUrl?}`; phone/email/avatarUrl có thể null để xóa thông tin trên hồ sơ CRM |
| PATCH | `/crm/profiles/:id/assignment` | `{version,assignedTo:userId\|null}`; kiểm tra tổ chức và quyền nguồn của người được giao |
| PATCH | `/crm/profiles/:id/tags` | `{version,tags:[tagId...]}`; thay toàn bộ tập tag CRM, tối đa 50 |
| POST | `/crm/profiles/:id/notes` | `{content}`; ghi chú nội bộ, tối đa 10.000 ký tự |
| GET | `/crm/profiles/:id/notes` | Ghi chú phân trang, gồm ghi chú được nhập khi liên kết toàn bộ hồ sơ nguồn |
| GET | `/crm/profiles/:id/source-notes` | Ghi chú Facebook cũ, giới hạn theo Page và tổ chức người tạo; không sửa hoặc sao chép dữ liệu cũ |
| GET | `/crm/profiles/:id/activities` | Audit phân trang: actorId, action, thời gian, before/after |
| GET | `/crm/profiles/:id/interactions` | Lịch sử tin nhắn lưu trong DB, `limit<=100`, cursor; nguồn, tài khoản, hội thoại, providerMessageId, chiều gửi/nhận; Zalo có messageType và attachment |
| POST | `/crm/profiles/:id/link` | Chuyển một identity đã có sang hồ sơ đích: `{identityId,fromProfileId,version,fromVersion}` |
| POST | `/crm/profiles/:id/split` | Tách một identity khỏi hồ sơ có >=2 identity: `{identityId,version}`; tạo hồ sơ mới từ cache nguồn |

`version` lấy từ lần đọc mới nhất; conflict hoặc deadlock trả 409, cần tải lại trước khi thử thao tác CRM. Không retry thao tác gửi tin qua các API CRM.

`link` dùng transaction serializable, kiểm tra cả hồ sơ nguồn và đích. Khi chuyển identity cuối cùng của hồ sơ nguồn, tag được hợp nhất và ghi chú được nhập bằng bản ghi provenance mới (`NOTE_IMPORTED`, giữ originActivityId/originActorId/originCreatedAt), audit cũ không bị sửa. Chuyển một phần identity không sao chép ghi chú/tag. Khi `split`, ghi chú/tag hiện có vẫn ở hồ sơ ban đầu; không tự sao chép hoặc đoán ghi chú thuộc người nào. Giới hạn 50 identity/tag mỗi hồ sơ và 2.000 ghi chú đọc trong một thao tác liên kết; vượt giới hạn trả 400 và rollback.

Lịch sử dùng cursor `(sentAt, channel-prefixed internal message ID)` để không bỏ/trùng tin cùng timestamp. Tin Zalo đã thu hồi không trả nội dung/attachment; tin hiddenForSelf không được trả. Coverage là `STORED_HISTORY_ONLY`; không cam kết đầy đủ lịch sử provider. Dữ liệu media dùng cache/định dạng kênh gốc, không fetch URL từ CRM.

## Đồng bộ cache CRM

Body: `{dataset:"FACEBOOK"|"ZALO_FRIENDS"|"ZALO_CONVERSATIONS",limit:100,after?:sourceRowId}`.

Response: `{created,existing,nextCursor,source:"DATABASE_ONLY",providerCalled:false}`. Tiếp tục với `nextCursor` đến khi null. Thực hiện cả friends và conversations để bao gồm người đã nhắn nhưng chưa là bạn; identity trùng giữa hai dataset chỉ tạo một hồ sơ. Chạy lại từ đầu an toàn. Đồng bộ không đổi liên kết đã chọn, ghi chú, phân công hoặc thông tin CRM đã sửa; thông tin nguồn hiện tại hiển thị trong `identities[].source`.


Các API Facebook cũ giờ yêu cầu quyền Page: inbox/history/read/pin/refresh, sync và SSE. Gửi qua `/inbox/messages` cần `canView` và `canReplyMessage`; kiểm thử thao tác gửi chỉ dùng mock. Inbox hợp nhất truyền userId xuống bộ lọc quyền Facebook. CRM cũ giữ dạng response array, thêm page/limit (mặc định tối đa 100); sau lọc phân công có thể trả ít hơn limit, nên Frontend mới nên dùng `/crm/profiles` để có total chính xác.

## Nghiệm thu local 12/10/2026

- Migration `20261012090000_unified_crm` chỉ tạo 5 bảng CRM và index/FK giữa các bảng mới; không ALTER/DROP bảng nguồn. Database là MariaDB/MySQL, không phải PostgreSQL. Backup đã phục hồi và checksum khớp trước khi apply.
- Không có dữ liệu Facebook/tổ chức trong DB local: luồng hai kênh và nhiều tổ chức dùng fixture trên MariaDB phục hồi riêng, không phải Facebook thật. Dữ liệu Zalo thật được nhập thành 116 hồ sơ; repeat friends sync created=0/existing=81.
- API CRM đọc, validation, Health/Readiness và Zalo SSE được kiểm tra trên Docker thật. Không gửi tin, không tạo nhóm, không kết nối lại tài khoản đã ngắt; không thay đổi Frontend.
- Chưa có job CRM tự động, KPI/SLA nâng cao hoặc luồng chuyển metadata CRM từ workspace cá nhân sang tổ chức. Chuyển workspace phải được thiết kế/duyệt riêng; dữ liệu cá nhân không tự chuyển khi tham gia tổ chức.

## Automatic CRM cache reconciliation (2026-10-12)

- Active in the backend Docker process. Starts 5 seconds after bootstrap; a minute cron reconciles cached source rows. Facebook InboxEventsService conversation changes and Zalo message:new/message:update/conversation:update/sync:status/connection:update wake a debounced scan. New friend/customer cache rows without an inbox event are covered by the cron.
- No provider call or message-send retry. Restart scans from the beginning. An in-memory keyset cursor continues bounded pages (25 users/pass, 200 rows/dataset/user/pass). Large datasets require several passes; missing provider history cannot be reconstructed by CRM.
- Source identities remain uniquely scoped by workspace/channel/account/external ID; name/phone are never merge keys. Zalo background creation scans the actual owner's accounts, rather than all accounts visible to an org admin.
- Source name/avatar refresh uses a serializable transaction and fresh cache reads. UPDATED audit fields permanently protect manual overrides, including clearing an avatar. Tags, notes, assignment and explicit identity links are untouched. Multi-identity/MANUAL profiles retain their chosen central fields; current channel metadata remains available under identities[].source.
- lastInteractionAt is read from source cache/message maxima, not synthesized from sync time. No schema migration is required. AUTO_SYNCED records changed field names; SYNC_FAILED records a generic category and 3 attempts (deduplicated per owner/workspace for 10 minutes). If DB itself is unavailable, only a generic log can be recorded; the next cron retries reconciliation.
- Frontend can keep using existing profile APIs and inbox SSE, then refetch profiles. No dedicated CRM SSE/replay endpoint was introduced. Worker assumes one backend process; multi-replica scheduling needs distributed coordination.
- Verified: 97 related tests in 11 suites, including 15 isolated MariaDB transaction/ACL/cache-fixture tests. TypeScript, scoped lint and local/Docker build pass. Whole repository lint remains blocked by 16,631 existing errors (mostly CRLF/formatting, plus two unrelated unused parameters); no unrelated files reformatted.
- Live Docker: restart and repeated event-triggered/cron passes observed, 116 profiles/116 identities, zero duplicate identities or sync failures; authenticated CRM/history/health/readiness/Zalo APIs and real SSE work. No source metadata changed during observation (AUTO_SYNCED=0), so changed-name/avatar and new-contact projection are demonstrated by isolated fixtures, not reported as live provider verification. No real sends.
