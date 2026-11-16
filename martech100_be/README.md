# martech100_be

Backend cho ứng dụng Quản lý Fanpage / CRM Facebook, xây dựng bằng **NestJS + MySQL + Prisma**.

## Tính năng

- Xác thực chuẩn [NestJS Authentication](https://docs.nestjs.com/security/authentication): `passport-local` cho `POST /auth/login`, `passport-jwt` + guard toàn cục bảo vệ mọi route khác, `@Public()` để đánh dấu ngoại lệ.
- Chỉ số marketing cho từng Page lấy từ Graph API Insights: reach & impression, follower tăng thực tế, tổng tương tác & Engagement Rate, cảm xúc tiêu cực, bảng xếp hạng top bài viết, lượt view & giữ chân video, inbox mới, link click & CTR, chi phí quảng cáo (CPC, cost per message) — kèm cron tự đồng bộ.
- Quản lý người dùng (role `admin` / `member`) — tạo user mới chỉ qua `POST /api/v1/users` (admin) hoặc AdminJS, không có API đăng ký công khai.
- Liên kết tài khoản Facebook theo chuẩn OAuth 2.0 Authorization Code (redirect flow, có CSRF `state`) **và** flow nhận token có sẵn từ client-side SDK — cả hai cùng đổi Short-lived → Long-lived token và đồng bộ danh sách Page.
- Access token (user & Page) **mã hoá AES-256-GCM trước khi lưu DB**, không bao giờ trả plaintext qua API.
- Cron job hằng đêm quét token sắp hết hạn (< N ngày) và tự động gia hạn.
- Tự động đánh dấu token không hợp lệ khi Graph API trả lỗi `190`; nhận diện riêng lỗi rate-limit (`4`/`17`/`32`) trả về `429`.
- CRM cơ bản: khách hàng, hội thoại, ghi chú, gắn nhãn.
- Trang quản trị AdminJS (`/admin`) để đăng nhập và thêm/quản lý user.

## Yêu cầu môi trường

- Node.js **22.22.2** (xem `.nvmrc`)
- Một MySQL server đã có sẵn (không đóng gói kèm dự án)

### Chạy trực tiếp (local)

```bash
nvm use
cp .env.example .env   # sửa DATABASE_URL trỏ tới MySQL server của bạn
npm install
npm run prisma:generate
npm run prisma:migrate
npm run start:dev
```

### Chạy bằng Docker

Chỉ container hoá backend; MySQL dùng server có sẵn của bạn.

```bash
cp .env.example .env
# sửa DATABASE_URL trong .env — nếu MySQL chạy ngay trên máy host,
# dùng host.docker.internal thay vì localhost/127.0.0.1, ví dụ:
# DATABASE_URL="mysql://user:password@host.docker.internal:3306/martech100"
docker compose up -d --build
```

Khi container khởi động, `docker/entrypoint.sh` sẽ tự chạy `prisma migrate deploy` trước khi start server, nên schema luôn được đồng bộ với MySQL đã cấu hình trong `DATABASE_URL`.

### Chạy bằng PM2 (không dùng Docker)

Phù hợp khi deploy thẳng lên VPS đã có Node.js. Cấu hình nằm trong [ecosystem.config.js](ecosystem.config.js).

```bash
npm install -g pm2   # nếu server chưa có
nvm use
cp .env.example .env   # sửa DATABASE_URL, JWT_SECRET, ADMIN_COOKIE_SECRET, ...
npm install
npm run prisma:generate
npm run prisma:deploy   # áp migration lên MySQL, PM2 không tự chạy bước này
npm run build

npm run pm2:start        # pm2 start ecosystem.config.js
npm run pm2:logs         # xem log realtime
pm2 save                 # (tuỳ chọn) lưu process list để pm2 resurrect sau reboot
pm2 startup              # (tuỳ chọn) tạo service tự khởi động PM2 cùng OS
```

Từ lần sau, dùng thẳng script deploy — tự `npm ci`, generate client, migrate, build, rồi start (lần đầu) hoặc restart (nếu đã chạy). Script deploy đúng working tree hiện có, không tự `git pull` — bạn tự đưa code mới lên server bằng cách của mình (rsync, git, CI...) trước khi chạy:

```bash
npm run deploy                  # = bash scripts/deploy.sh
npm run deploy -- --no-migrate  # bỏ qua bước prisma migrate deploy
```

Script ở [scripts/deploy.sh](scripts/deploy.sh): kiểm tra `.env`/`pm2` tồn tại trước khi chạy, dùng `pm2 restart --update-env` nếu app đã chạy (nạp lại `.env` mới) hoặc `pm2 start` nếu chưa, và `pm2 save` để PM2 tự khởi động lại process này sau khi reboot server (cần chạy `pm2 startup` một lần để đăng ký service).

Lưu ý: `ecosystem.config.js` chạy `instances: 1` (fork mode) — không chạy nhiều instance vì app có cron job (`FbTokenCron`, chạy mỗi đêm) sẽ bị nhân bản nếu chạy cluster mode nhiều tiến trình. Biến môi trường được NestJS tự đọc từ file `.env` trong `cwd` (qua `@nestjs/config`), không cần khai báo lại từng biến trong `ecosystem.config.js`.

## Admin dashboard (AdminJS)

Truy cập `http://localhost:4000/admin` để đăng nhập và quản lý user (`GET/POST/PATCH` qua UI có sẵn, không cần viết form thủ công).

- Chỉ user có `role = admin` mới đăng nhập được — dùng chung `AuthService.validateUser()` với API JWT (`/api/v1/auth/login`), không phải một hệ auth song song.
- Sau khi đăng nhập, vào resource **User** → **Create new** để thêm user mới (`username`, `email`, `password`, `role`). Trường `password` chỉ hiện ở form tạo/sửa; khi lưu sẽ tự động băm bằng bcrypt vào cột `password_hash`, và `password_hash` không bao giờ trả về qua UI/API của AdminJS.
- Cần có sẵn ít nhất 1 user với `role = admin` trong DB để đăng nhập lần đầu. Có thể tạo bằng script nhanh:

  ```bash
  node -e "
  const { PrismaClient } = require('@prisma/client');
  const bcrypt = require('bcrypt');
  const prisma = new PrismaClient();
  (async () => {
    const passwordHash = await bcrypt.hash('CHANGE_ME', 10);
    await prisma.user.create({
      data: { username: 'admin', email: 'admin@yourdomain.com', passwordHash, role: 'admin' },
    });
    await prisma.\$disconnect();
  })();
  "
  ```

- Cấu hình: biến môi trường `ADMIN_COOKIE_SECRET` (bắt buộc, dùng ký session cookie của AdminJS) — xem `.env.example`.
- Cài đặt nằm trong [src/modules/admin/admin.setup.ts](src/modules/admin/admin.setup.ts), được gọi từ `main.ts` bằng `setupAdminJS(app)`. Dùng `adminjs` + `@adminjs/prisma` (tự sinh resource `User` trực tiếp từ Prisma schema) + `@adminjs/express` (dựng router có sẵn cơ chế login/session, không tự viết trang đăng nhập).
- Route `/admin` được mount như Express middleware thuần (`app.use`), nằm ngoài prefix `/api/v1` và ngoài các Guard JWT của phần API còn lại.

> Lưu ý kỹ thuật: `adminjs`, `@adminjs/prisma`, `@adminjs/express` chỉ phát hành dạng ESM, trong khi project build ra CommonJS — nên các package này được nạp bằng `import()` động (native ESM dynamic import) thay vì `import` tĩnh, để tránh lỗi `ERR_REQUIRE_ESM`.

## Facebook OAuth, Page approval and permissions (MySQL)

1. Authenticate in MARTECH, then call `POST /api/v1/facebook/oauth/start` with Bearer JWT. The response is `{ authorizationUrl }`; the frontend opens it without putting its JWT in the URL.
2. Generate 32 random bytes and store only SHA-256 of the state in the **existing** `facebook_oauth_states.state` column, bound to the user with a configurable TTL (default 600 seconds).
3. The callback is `@Public()`. It reads the hash and consumes an unexpired state with conditional `deleteMany`; only `count = 1` can continue. Invalid, expired and replayed states are rejected before calling Meta.
4. `FbGraphService` exchanges code for a short-lived then long-lived token, fetches the profile, and paginates managed Pages using cursors on a fixed Meta host.
5. A transaction upserts the connection, canonical Page resource and Page connection. Two accounts sharing a Page yield one resource and two connections. Unique/deadlock races retry the rolled-back transaction at most three times without repeating state consumption or Meta calls. OAuth never grants MARTECH permissions.
6. Main's `FacebookToken` and owner-specific `FacebookPage` remain as legacy projections for token status/refresh and CRM. The legacy token represents the user's most recently connected account, not Page approval.
7. Redirect only to the configured frontend URL with `connected=true` or a fixed error code (`facebook_oauth_failed`, `facebook_state_invalid`, `facebook_permission_denied`). Never include tokens, JWT, code, state or raw Meta errors.
8. The user selects available internal Page IDs and submits requests. Admin approval creates/upserts permissions; `/me/pages` returns only approved Pages.

The existing authenticated `GET /facebook/oauth/authorize` remains an alias returning `{ url, state }` through the same service. The former optional JSON callback is replaced by the safe frontend redirect contract. `FB_OAUTH_SUCCESS_REDIRECT` remains a configuration alias when the new result URI is absent. OAuth sessions started before this release stored raw states and must restart; no existing state data is rewritten.

### Models and migration

- Preserve main's `FacebookToken`, owner-specific `FacebookPage` and `FacebookOAuthState`, including CRM relations and table/column names.
- `FacebookConnection`: unique `(userId, facebookUserId)`, encrypted token, status and expiry.
- `FacebookPageResource`: the canonical logical FacebookPage, unique `facebookPageId`. A distinct Prisma model name preserves the existing owner-specific Page/CRM API, which cannot represent shared Pages.
- `FacebookPageConnection`: unique `(pageId, connectionId)`, encrypted Page token, status and optional expiry.
- `PageAccessRequest`: PENDING to APPROVED/REJECTED only, with reviewer and timestamps.
- `UserPagePermission`: unique `(userId, pageId)` and five Boolean permissions; default deny.

New migration: `20261001090000_facebook_page_permissions_mysql`. It creates only five missing tables and adds foreign keys to the new tables. Existing migrations `20260930082810_init` and `20260930141823_oauth_and_token_encryption` remain unchanged; there is no second OAuth state table.

Target **MySQL 8.0 / InnoDB**, with main's charset/collation, VARCHAR(36) UUID strings, inline ENUM and DATETIME(3). A STORED generated `pending_guard` is 1 for PENDING and NULL otherwise. Unique `(user_id, page_id, pending_guard)` permits multiple historical decisions but rejects concurrent pending duplicates even when both requests pass service validation. The service returns 409 for uniqueness/deadlock conflicts. Conditional approval/rejection and permission upsert share a transaction. See [MySQL generated columns](https://dev.mysql.com/doc/refman/8.0/en/create-table-generated-columns.html).

`pendingGuard @default(dbgenerated())` is maintained by MySQL and must never be assigned by application code. Prisma 5's schema does not fully express this generated expression: future migrations must preserve the reviewed `GENERATED ALWAYS ... STORED` SQL, not replace it with an ordinary nullable column. Do not use db push to recreate this constraint.

This migration has been created and reviewed **offline only**. Before release, test it on an isolated MySQL DEV database matching main, including concurrent Page upserts, pending requests, approve/reject races, and requesting again after rejection. Docker entrypoint and the existing deploy script still apply migrations automatically as on main; do not run them before a separate migration review/approval.

### Configuration and Meta setup

- Local frontend: `http://localhost:3030`; backend example: `PORT=4000`.
- `CORS_ALLOWED_ORIGINS=http://localhost:3030`: comma-separated explicit origins, no wildcard.
- `FB_REDIRECT_URI=http://localhost:4000/api/v1/facebook/oauth/callback`: Meta to backend; must exactly match the registered Meta callback URI.
- `FB_OAUTH_RESULT_REDIRECT_URI=http://localhost:3030/settings/facebook`: backend to frontend. HTTPS outside localhost; credentials, query strings and fragments are rejected.
- `FB_OAUTH_SCOPES=public_profile,pages_show_list,pages_read_engagement,pages_manage_posts,pages_messaging,pages_manage_metadata`; configure only the permissions required and actually granted by Meta. Messenger Inbox requires `pages_messaging`; subscribing a Page to the Messenger webhook uses `pages_manage_metadata`.
- `FB_OAUTH_STATE_TTL_SECONDS=600`.
- Keep main's `TOKEN_ENCRYPTION_KEY` (64 hexadecimal characters, 32 bytes). Do not replace the key when existing encrypted records must remain readable.
- `FB_LEGACY_TOKEN_FALLBACK_ENABLED=false`: disabled by default. Optional `FB_GRAPH_API_TOKEN` is available only to the compatibility resolver after Page authorization; the new OAuth resolver never uses it.

Configure Meta App ID/secret, callback, app mode/test users and granted scopes. App Review/Advanced Access may be required for users outside app roles and requested permissions. No approval is assumed. Inbox, posting, comment/message replies, analytics, notifications and frontend implementation are outside this task.

### Token security and authorization

Reuse main's single `TokenEncryptionService`: AES-256-GCM, random 12-byte IV, authentication tag, same hex key. New values use `v1:<iv-hex>:<tag-hex>:<ciphertext-hex>`; historical three-part encrypted values remain readable. Wrong keys, tampering, unknown versions, malformed encoding and plaintext fail closed. No data conversion is run.

Credentials are encrypted in connection tables and legacy projections. `FacebookTokenService` resolves credentials after centralized `PagePermissionService`; controllers never decrypt. Graph errors, redirects and API projections omit tokens/app secrets. The exception filter omits query strings and does not log raw exceptions that could contain secrets. Deployment proxies must likewise avoid logging OAuth query strings.

Foundation: **Authenticate -> Page Permission -> Token Resolve -> Meta API**. Actions `VIEW_PAGE`, `CREATE_POST`, `REPLY_COMMENT`, `REPLY_MESSAGE`, `VIEW_ANALYTICS` map to the five `can*` flags. Missing permission/false flag means deny. No new Meta action endpoint is introduced.

### Added endpoints

| Method | Endpoint (prefix `/api/v1`) | Auth | Purpose |
| --- | --- | --- | --- |
| POST | `/facebook/oauth/start` | JWT | Return authorizationUrl |
| GET | `/facebook/oauth/callback` | Public + one-time state | Connect and redirect |
| GET | `/facebook/available-pages` | JWT | Safe metadata for own connected Pages |
| POST | `/facebook/page-access/request` | JWT | Submit internal `pageIds` |
| GET | `/facebook/page-access/my-requests` | JWT | Own request history |
| GET | `/admin/page-access/requests` | JWT + admin | Filtered, paginated requests |
| POST | `/admin/page-access/:id/approve` | JWT + admin | Upsert permissions and reviewer |
| POST | `/admin/page-access/:id/reject` | JWT + admin | Reject PENDING request |
| GET | `/me/pages` | JWT | Approved Pages and permission flags |

## Chỉ số marketing (Page Insights)

Dữ liệu được kéo từ [Graph API `insights`](https://developers.facebook.com/docs/graph-api/reference/insights/)
và lưu vào DB theo **hai lớp**:

| Bảng | Vai trò |
| --- | --- |
| `page_insight_metrics` | Datapoint **thô** — 1 dòng / (page, tên metric, period, end_time). Thêm metric mới **không cần migration**. |
| `page_insight_daily` | Roll-up theo ngày: reach, impression, follower, tương tác, ER, tiêu cực, video, inbox, link click, CTR. |
| `page_post_insights` | Theo từng bài viết — nguồn của bảng xếp hạng Top bài viết. |
| `page_video_insights` | Theo từng video — lượt xem, thời gian xem, tỉ lệ giữ chân, đường drop-off. |
| `facebook_ad_accounts` / `page_ads_insights` | Chi phí quảng cáo theo ngày: spend, CPC, CPM, cost per message. |
| `insight_sync_logs` | Nhật ký từng lần đồng bộ: scope, trạng thái, số dòng ghi, metric bị bỏ qua. |

Mỗi bảng roll-up đều có cột `extras` (JSON) chứa những metric chưa có cột riêng,
nên không có số liệu nào bị mất.

### Không hardcode tên metric

Toàn bộ tên metric nằm trong **một** catalog khai báo:
[insight-metrics.catalog.ts](src/modules/insights/insight-metrics.catalog.ts).
Mỗi KPI khai báo một **chuỗi metric dự phòng** theo thứ tự ưu tiên, vì Meta
thường xuyên đổi tên / khai tử metric (`impressions` → `views` từ 15/11/2025, và
một loạt metric bị bỏ từ 15/06/2026). Khi Facebook trả lỗi "invalid metric",
`InsightsSyncService` **tự khoanh vùng** metric lỗi (chia đôi batch), ghi nhớ
trong 24h rồi dùng ứng viên tiếp theo — không mất cả batch, không cần sửa code.

Hai cách can thiệp mà không deploy lại:

```bash
# Đổi metric phía sau một KPI, hoặc tắt hẳn KPI đó
FB_INSIGHTS_METRIC_OVERRIDES='{"page.reach":{"sources":[{"metric":"page_views_unique"}]}}'
```

`GET /api/v1/insights/metrics` luôn trả catalog đang chạy (kèm danh sách metric
Facebook đang từ chối), nên frontend render dashboard từ backend thay vì giữ
bản sao danh sách metric.

### Script kiểm tra lại metric

Khi Meta khai tử/đổi tên metric, chạy script này để biết KPI nào còn sống:

```bash
# Dò toàn bộ catalog trên Page thật (chỉ đọc, không ghi DB, không sửa file)
npm run insights:refresh-metrics

# Chỉ dò 1 level, ghi báo cáo đầy đủ, giãn nhịp gọi API
npm run insights:refresh-metrics -- --level=post --delay=300 --json=report.json

# Trên server đã build (không cần ts-node)
npm run insights:refresh-metrics:prod
```

| Tuỳ chọn | Ý nghĩa |
| --- | --- |
| `--page=<id>` | Page để dò (id nội bộ hoặc Facebook page id). Mặc định: Page có nhiều số liệu nhất |
| `--level=<l>` | Chỉ dò `page` \| `post` \| `video` |
| `--delay=<ms>` | Nghỉ giữa các lần gọi Graph (mặc định 150) để tránh rate limit |
| `--json=<path>` | Ghi toàn bộ kết quả (probe + verdict + overrides) |
| `--out=<path>` | Chỉ ghi object overrides đề xuất |
| `--quiet` | Chỉ in tổng kết và cảnh báo |

Script phân loại mỗi tên metric thành **accepted / retired / undetermined**
(`undetermined` = chưa kết luận được, ví dụ Page không có video để dò — khác với
bị khai tử), rồi báo:

- KPI nào đã **hết ứng viên** → đang đọc ra 0, cần tìm metric thay thế;
- KPI nào đang phải **dùng ứng viên dự phòng**;
- một dòng `FB_INSIGHTS_METRIC_OVERRIDES` **sẵn để dán**, đưa metric còn sống
  lên đầu (metric cũ vẫn giữ lại phía sau để tự hồi phục nếu Meta bật lại).

Exit code `3` khi có KPI hết ứng viên, nên có thể đưa vào cron/CI để cảnh báo.
Lưu ý: metric được *accepted* nhưng trả về rỗng là chuyện của Page (Facebook
không phục vụ insights cho Page dưới ngưỡng ~100 follower), không phải lỗi catalog.

> **Nguyên tắc bắt buộc của chuỗi dự phòng:** mọi ứng viên trong cùng một chuỗi
> phải **đo cùng một đại lượng**. Được phép tụt xuống thước đo hẹp hơn / kém
> chính xác hơn của *cùng* thứ đó; **không** được tụt sang một thứ khác. Trước
> đây `impressions` có `page_views_total` (lượt xem **trang**) ở cuối chuỗi, nên
> Page nào không có impression bài viết thì bị báo lượt xem trang thành lượt
> hiển thị nội dung — sai mà vẫn trông hợp lý. Những metric như vậy giờ tách
> thành KPI riêng (`profileViews`, `engagedFollowers`).
>
> **Thực tế API v26.0 (dò trực tiếp ngày 01/10/2026, KHÔNG đọc tài liệu):**
> 44/95 tên còn được chấp nhận, 40 đã bị khai tử. Lưu ý tài liệu đang **sai**:
> nó vẫn liệt kê `page_impressions_paid_unique`, `page_posts_impressions_unique`…
> là còn dùng được, nhưng API trả `(#100) The value must be a valid insights
> metric` cho **tất cả** các metric đó, trên **cả 6** giá trị `period`.
>
> - Reach: metric unique duy nhất còn sống là **`page_total_media_view_unique`**
>   (người xem media duy nhất) — đã xác nhận trả về số thật, nên `reach` dùng
>   metric này. Hẹp hơn reach toàn Page nhưng vẫn là đếm người thật.
>   `reachOrganic` / `reachPaid` / `reachViral` không còn nguồn nào → bằng 0;
>   reach của quảng cáo lấy riêng từ Ads API (`page_ads_insights.reach`).
> - Impressions: chỉ còn `page_posts_impressions_organic` (chỉ tự nhiên).
> - **Toàn bộ** metric negative feedback đã bị bỏ ở cả page và post level.
> - "Giữ chân video" lấy từ `post_video_retention_graph` ở post level.
>
> `reachestimate` của Marketing API **không** dùng được để lấp chỗ trống: nó trả
> *quy mô đối tượng tiềm năng* cho một targeting spec (số người hoạt động hằng
> tháng khớp điều kiện nhắm chọn), không phải reach đã đạt được, không theo
> ngày và không theo bài viết.

### Reach: vì sao organic + paid + viral không cộng thành tổng

Reach là **số người duy nhất** thấy nội dung ít nhất một lần, nên ba thành phần
*về bản chất* đã không cộng lại thành tổng: một người vừa thấy bài tự nhiên vừa
thấy qua quảng cáo chỉ là **một** người trong tổng, nhưng lại xuất hiện ở **hai**
thành phần — cộng vào sẽ **lớn hơn** tổng. Đây là tính chất của số liệu unique,
không phải lỗi.

Ngoài ra, nặng hơn: Facebook đã **khai tử toàn bộ metric thành phần**
(`page_impressions_organic_unique`, `_paid_unique`, `_viral_unique` và các biến
thể `page_posts_impressions_*_unique` — đã dò xác nhận). Vì vậy hiện tại chúng
**không được đo**, đọc ra 0, trong khi tổng Reach lấy từ metric còn sống
`page_total_media_view_unique`.

Để frontend không cộng ba số 0 rồi so với một tổng khác 0,
`GET /insights/pages/:pageId/overview` trả thêm `reachBreakdown`:

```json
{
  "available": false,
  "additive": false,
  "total": 3,
  "totalMetric": "page_total_media_view_unique",
  "components": {
    "reachOrganic": { "value": 0, "measured": false },
    "reachPaid":    { "value": 0, "measured": false },
    "reachViral":   { "value": 0, "measured": false }
  },
  "paidReachFromAds": 0,
  "reason": "Facebook đã khai tử các metric thành phần ..."
}
```

- `measured: false` → **không có dữ liệu**, khác với "bằng 0". UI nên hiện "—".
- `additive: false` → đừng bao giờ vẽ tổng = organic + paid + viral.
- `paidReachFromAds` → reach trả phí **thật**, lấy từ Ads API
  (`page_ads_insights.reach`), là thành phần duy nhất còn lấy được.

### Page chưa liên kết

`/me/accounts` có thể liệt kê một Page mà **không** kèm `access_token` (vai trò
của user trên Page đó không cấp token, hoặc user token thiếu scope). Trước đây
code mã hoá thẳng giá trị rỗng đó và làm sập cả lượt kết nối. Giờ Page vẫn được
lưu với `link_status = 'NOT_LINKED'`, token để NULL, và:

- `GET /insights/pages` trả `isLinked: false` → UI hiện "chưa liên kết";
- mọi cron/sync **bỏ qua** Page đó (không có token thì không xác thực được);
- gọi sync thủ công cho Page đó trả lỗi nói rõ lý do.

### Cron đồng bộ

Tài liệu Graph API ghi: *"Most metrics will update once every 24 hours"*, riêng
metric có dấu `*` thì *"refreshed several times during the day"*
([v26.0 insights](https://developers.facebook.com/docs/graph-api/reference/v26.0/insights)).
Vì vậy có 3 job, tất cả đọc cron expression từ env:

| Job | Mặc định | Việc |
| --- | --- | --- |
| `insights-fresh` | `15 */3 * * *` | Quét 2 ngày gần nhất (metric cập nhật trong ngày + số liệu hôm nay) |
| `insights-daily` | `20 3 * * *` | Quét cả cửa sổ lookback: daily + inbox (7 ngày), post + video (30 ngày) |
| `insights-ads` | `50 4 * * *` | Chi phí quảng cáo (chỉ chạy khi `FB_INSIGHTS_ADS_ENABLED=true`) |

Lookback có chủ đích: Facebook **sửa lại** số liệu của những ngày gần đây, và cửa
sổ attribution của Ads kéo dài tới 28 ngày. Khoảng dài hơn 90 ngày được tự chia
nhỏ, vì *"Only 90 days of insights can be viewed at one time"*.

Xem toàn bộ biến cấu hình trong [.env.example](.env.example).

## Cấu trúc thư mục

```
src/
├── modules/
│   ├── auth/        # LocalStrategy/JwtStrategy, LocalAuthGuard/JwtAuthGuard (global), AuthService
│   ├── users/        # CRUD User
│   ├── fb-token/     # Legacy connect/status/refresh Facebook Token
│   ├── fb-graph/     # Wrapper gọi Graph API
│   ├── insights/     # Chỉ số marketing (Page Insights) + cron đồng bộ
│   └── crm/          # Khách hàng, hội thoại, ghi chú
├── common/
│   ├── crypto/        # TokenEncryptionService (AES-256-GCM)
│   └── ...           # Guards, Interceptors, Filters, Decorators
├── config/           # Configuration & env validation
└── prisma/           # PrismaService/PrismaModule
prisma/
└── schema.prisma
```

## API chính

| Method | Endpoint | Auth | Mô tả |
| --- | --- | --- | --- |
| POST | `/api/v1/auth/login` | `@Public()` + `LocalAuthGuard` | Đăng nhập bằng `email`/`password`, trả `{ access_token, user }` |
| GET | `/api/v1/users/me` | JWT (global guard) | Thông tin user hiện tại (`req.user` từ JWT payload) |
| POST | `/api/v1/users` | JWT + `role=admin` | Admin tạo user mới (`username`, `email`, `password`, `role`) |
| GET | `/api/v1/facebook/oauth/authorize` | JWT (global guard) | Sinh URL đăng nhập Facebook + `state` chống CSRF |
| GET | `/api/v1/facebook/oauth/callback` | `@Public()` | Facebook redirect về đây (`code`+`state`); hoàn tất liên kết |
| POST | `/api/v1/facebook/token` | JWT (global guard) | Kết nối bằng token có sẵn (client-side SDK), đổi sang long-lived, đồng bộ Pages |
| GET | `/api/v1/facebook/token/status` | JWT (global guard) | Kiểm tra tính hợp lệ token (`/debug_token`) |
| PUT | `/api/v1/facebook/token/refresh` | JWT (global guard) | Gia hạn/cập nhật token thủ công |
| GET | `/api/v1/crm/customers` | JWT (global guard) | Danh sách khách hàng (lọc theo `pageId`, `phone`, `tag`) |
| POST | `/api/v1/crm/customers/:id/notes` | JWT (global guard) | Thêm ghi chú |
| PATCH | `/api/v1/crm/customers/:id/tags` | JWT (global guard) | Gắn nhãn khách hàng |
| GET | `/api/v1/insights/pages` | JWT (global guard) | Danh sách Page có thể xem chỉ số + thời điểm đồng bộ gần nhất |
| GET | `/api/v1/insights/metrics` | JWT (global guard) | Catalog KPI đang hoạt động (key, nhãn, metric Graph phía sau, metric đang bị Facebook từ chối) |
| GET | `/api/v1/insights/pages/:pageId/overview` | JWT (global guard) | Tổng hợp toàn bộ KPI trong khoảng + so sánh với kỳ trước |
| GET | `/api/v1/insights/pages/:pageId/daily` | JWT (global guard) | Chuỗi số liệu theo từng ngày (để vẽ chart) |
| GET | `/api/v1/insights/pages/:pageId/top-posts` | JWT (global guard) | Bảng xếp hạng bài viết (`sortBy` = cột bất kỳ của bảng post) |
| GET | `/api/v1/insights/pages/:pageId/videos` | JWT (global guard) | Lượt view & giữ chân video |
| GET | `/api/v1/insights/pages/:pageId/negative-feedback` | JWT (global guard) | Cảm xúc tiêu cực (ẩn bài, report…) theo loại + bài tệ nhất |
| GET | `/api/v1/insights/pages/:pageId/ads` | JWT (global guard) | Chi phí: spend, CPC, CPM, cost per message |
| GET | `/api/v1/insights/pages/:pageId/raw-metrics` | JWT (global guard) | Datapoint thô theo tên metric Graph (cho metric chưa có KPI) |
| GET | `/api/v1/insights/pages/:pageId/sync-logs` | JWT (global guard) | Lịch sử các lần đồng bộ (nguồn của "cập nhật lúc…") |
| POST | `/api/v1/insights/pages/:pageId/sync` | JWT (global guard) | Đồng bộ ngay (body: `scopes`, `from`, `to`) |
| POST | `/api/v1/insights/ad-accounts/sync` | JWT (global guard) | Dò tài khoản quảng cáo của user (cần quyền `ads_read`) |

Mọi endpoint insights nhận `?from=YYYY-MM-DD&to=YYYY-MM-DD` (mặc định 28 ngày gần nhất),
và `:pageId` nhận **cả** id nội bộ lẫn Facebook page id.

Không còn `POST /api/v1/auth/register` — mọi route (trừ `/auth/login` và trang `/admin`) đều yêu cầu Bearer JWT theo mặc định nhờ `JwtAuthGuard` đăng ký làm `APP_GUARD` toàn cục trong [AuthModule](src/modules/auth/auth.module.ts); route nào cần công khai thì đánh dấu bằng `@Public()`.


## TikTok: đọc database, đồng bộ riêng

Module `src/modules/tiktok` dùng Prisma/MySQL cùng backend hiện có. Tài khoản
TikTok là kênh dùng chung cho các user đã đăng nhập, giống FacebookPage.
Các route được bảo vệ bởi JWT toàn cục; chỉ callback OAuth là public và callback
phải tiêu thụ một state đã băm, còn hạn, dùng một lần, gắn với user đã bắt đầu OAuth.

Migration `20261005100000_tiktok_persistence` thêm `tiktok_accounts`,
`tiktok_videos`, `tiktok_follower_snapshots` và `tiktok_oauth_states`.
Token dùng TokenEncryptionService/AES-256-GCM; API không trả token.
Counter dùng BIGINT để chứa lượt xem vượt giới hạn INT của MySQL.

| Endpoint | Nguồn / hành vi |
| --- | --- |
| `GET /api/v1/tiktok/accounts` | Đọc tài khoản và trạng thái đồng bộ từ DB |
| `GET /api/v1/tiktok/accounts/:openId` | Đọc hồ sơ đã lưu |
| `GET /api/v1/tiktok/accounts/:openId/videos?cursor=0` | Đọc DB, 20 video/trang; cursor là offset nội bộ |
| `GET /api/v1/tiktok/accounts/:openId/videos/:videoId/comments?cursor=0` | Đọc bình luận đã lưu, 50 dòng/trang; xác thực video thuộc tài khoản |
| `POST /api/v1/tiktok/accounts/:openId/videos/:videoId/comments/import` | Nhập/cập nhật tối đa 500 bình luận theo `commentId` cho đúng video |
| `POST /api/v1/tiktok/accounts/:openId/videos/:videoId/comments/sync-public` | Đọc tối đa số bình luận đã cấu hình bằng `davidteather/TikTok-Api`, rồi lưu vào DB |
| `GET /api/v1/tiktok/marketing?days=30` | Đọc DB; kỳ 7/30/90 ngày; không gọi TikTok |
| `POST /api/v1/tiktok/sync` | Đồng bộ tất cả; body `{ "openId": "..." }` để đồng bộ một tài khoản |
| `POST /api/v1/tiktok/oauth/start` | Sinh URL OAuth và lưu state |
| `GET /api/v1/tiktok/oauth/callback` | Đổi code, lưu token đã mã hóa, đồng bộ lần đầu |

Đặt TIKTOK_CLIENT_KEY, TIKTOK_CLIENT_SECRET và TIKTOK_REDIRECT_URI trong
`.env` backend. Redirect URI vẫn là HTTPS endpoint frontend đã đăng ký:
`https://<frontend-domain>/api/tiktok/oauth/callback`; frontend chuyển callback
về backend, nên không cần đăng ký lại URI trên TikTok nếu đang dùng URL đó.
Cron mặc định chạy mỗi 6 giờ, theo Asia/Ho_Chi_Minh. Sync lỗi giữ dữ liệu cũ,
ghi trạng thái/cảnh báo. Mỗi tài khoản được khóa trong tiến trình để các lượt
sync thủ công/cron không nhân đôi; tiếp tục triển khai một backend instance
như PM2 hiện có. Không xóa video chỉ vì video không xuất hiện trong một lượt
phân trang; giới hạn trang hay lỗi giữa chừng phải hiện cảnh báo dữ liệu chưa đầy đủ.
Số liệu video là tổng hiện tại của video đăng trong kỳ, không phải lượt xem phát sinh trong kỳ.

### Đọc bình luận TikTok công khai

Backend dùng worker Python `python/tiktok_comments.py` và thư viện mã nguồn mở
`TikTokApi==7.3.3` để đọc nội dung bình luận đang hiển thị công khai trên từng
video đã thuộc một kênh được liên kết trong Martech100. Worker không nhận access
token Login Kit và không thể đọc video riêng tư hoặc trả lời bình luận. Dữ liệu
được chuẩn hóa rồi upsert vào bảng `tiktok_comments`; phân quyền tổ chức vẫn được
kiểm tra ở NestJS trước khi worker được gọi.

Khi có `TIKTOK_MS_TOKEN`, worker ưu tiên TikTok public comment endpoint vì
`TikTokApi.video.comments()` có thể bị TikTok trả response rỗng; thư viện vẫn là
fallback để tạo session và đọc dữ liệu khi endpoint trực tiếp không khả dụng.

Chạy local lần đầu:

```bash
python3 -m venv .venv-tiktok
.venv-tiktok/bin/pip install -r python/requirements-tiktok.txt
.venv-tiktok/bin/python -m playwright install chromium
```

Sau đó đặt `TIKTOK_PUBLIC_COMMENTS_PYTHON=.venv-tiktok/bin/python` trong `.env`.
Docker production đã cài sẵn Python, Chromium và Playwright. `TIKTOK_MS_TOKEN`
là tùy chọn và nhạy cảm; nếu cần để TikTok trả dữ liệu ổn định hơn, chỉ lưu trong
secret store của backend, tuyệt đối không đưa vào frontend hoặc commit Git.

#### Tự động duy trì `msToken` trên VPS

`services/tiktok-session-worker` là Playwright worker độc lập dùng persistent
browser profile để theo dõi cookie `msToken`. Backend ưu tiên token lấy qua API
nội bộ của worker và cache ngắn hạn. Nếu worker tạm thời không sẵn sàng, backend
dùng token thủ công đã mã hóa trong database, sau đó mới fallback về
`TIKTOK_MS_TOKEN` trong môi trường. Quản trị viên cấu hình token thủ công tại
**TikTok → Tài khoản → Token crawl**; API chỉ trả trạng thái cùng sáu ký tự cuối,
không trả lại token đã lưu. Worker không tự nhập mật khẩu, không vượt CAPTCHA và
chuyển sang `needs_login` khi TikTok yêu cầu xác minh.

Các biến backend:

```env
TIKTOK_SESSION_WORKER_URL=http://tiktok-session-worker:8787
TIKTOK_SESSION_WORKER_API_KEY=<secret dùng chung với worker>
TIKTOK_SESSION_WORKER_TIMEOUT_MS=10000
TIKTOK_SESSION_WORKER_CACHE_TTL_MS=60000
```

Hướng dẫn triển khai, khởi tạo QR và bảo mật nằm tại
[`services/tiktok-session-worker/README.md`](services/tiktok-session-worker/README.md).
Khi chạy cùng backend, dùng
`docker compose --profile tiktok-session up -d --build`.

### Đăng video lên các kênh TikTok

Tính năng này dùng **Content Posting API → Direct Post** của ứng dụng hiện có
trên TikTok for Developers, không cần TikTok API for Business. Trong Developer
Portal, thêm sản phẩm Content Posting API, bật Direct Post và xin scope
`video.publish`. Sau khi TikTok cấp quyền, đặt `TIKTOK_POSTING_ENABLED=true`
trong backend `.env`, khởi động lại backend, rồi kết nối lại từng kênh để token
mới có scope `video.publish`. Các tài khoản chưa cấp quyền vẫn đọc báo cáo như
trước nhưng không thể chọn để đăng.

Trang **TikTok → Đăng video** nhận MP4 từ máy, cho chọn nhiều kênh, đọc thông tin
creator mới nhất và bắt người dùng chọn quyền riêng tư cùng các tùy chọn tương
tác cho từng kênh. Người dùng phải xem trước và xác nhận trước khi bắt đầu.
Backend tạo một `publish_id` cho từng kênh, truyền file theo phần 10 MB qua
`FILE_UPLOAD`, lưu tiến độ vào bảng `tiktok_publish_jobs`, rồi kiểm tra trạng
thái bằng `/v2/post/publish/status/fetch/`. Địa chỉ tải video có chữ ký được
mã hóa trong DB và xóa khi tải xong; frontend không nhận địa chỉ đó.

**Giới hạn TikTok:** ứng dụng chưa qua audit chỉ có thể đăng riêng tư và tài
khoản đăng có thể phải ở chế độ riêng tư. TikTok cũng giới hạn số lượt đăng.
Hướng dẫn của TikTok nói ứng dụng chỉ phục vụ nhóm nội bộ/quản lý tài khoản của
chính team không phải trường hợp sử dụng được chấp nhận khi xét duyệt Direct
Post; cần xác minh mục đích sản phẩm với TikTok trước khi triển khai công khai.
Không thể kiểm thử đăng thật khi ứng dụng chưa có `video.publish`.

Nguồn: [Direct Post](https://developers.tiktok.com/docs/en/content-posting-api-reference-direct-post),
[Media Transfer Guide](https://developers.tiktok.com/docs/en/content-posting-api-media-transfer-guide),
[Content Sharing Guidelines](https://developers.tiktok.com/docs/en/content-sharing-guidelines).

### Nội dung bình luận TikTok

Migration `20261006040000_tiktok_comments` thêm bảng `tiktok_comments` liên kết
từng bình luận với cả tài khoản và video. Sau khi chạy `npm run prisma:deploy`,
vào trang **TikTok → Xem video → Xem bình luận đã lưu** để xem và nhập CSV/XLSX.
Mỗi tệp tối đa 500 dòng; cần cột `comment_id,text`, có thể thêm `video_id`,
`username`, `display_name`, `create_time` (ISO hoặc Unix seconds), `likes`,
`replies`, `parent_comment_id`, `status`. Nếu có `video_id`, giao diện kiểm tra
nó khớp video đang xem. Định dạng ID thành text trong Excel để tránh mất chữ số.
Nhập lại cùng `comment_id` cập nhật bản ghi; không xóa các bình luận cũ chỉ vì
chúng vắng mặt trong tệp mới. Số `comment_count` TikTok báo về vẫn được giữ riêng,
không được thay bằng số dòng đã nhập.

Login Kit/Display API chỉ cấp `comment_count`, không cấp nội dung từng bình luận.
Đồng bộ nội dung tự động dùng **TikTok API for Business → TikTok Accounts →
Get Business Comment**, với OAuth riêng cho từng tài khoản. Tệp nhập thủ công
vẫn dùng được khi chưa có quyền này; token Login Kit không dùng thay Business token.

Để bật đồng bộ tự động, ứng dụng trong [TikTok API for Business Developer Portal](https://business-api.tiktok.com/portal/)
phải được duyệt quyền TikTok Accounts / Get Business Comment. Theo tài liệu
Accounts API, ứng dụng mới hoặc tăng scope TikTok Accounts cần nộp Accounts API
Access Application Form. Trong **My Apps → App Detail → Basic Information** lấy
App ID, Secret Key và **TikTok account holder authorization URL**. Đăng ký
**TikTok account holder redirect URL** là một HTTPS URL công khai, tĩnh, không
có port/query, kết thúc bằng `/`:

`https://<frontend-domain>/api/tiktok/business/oauth/callback/`

Thêm vào `.env` backend (không đặt Secret Key ở frontend hoặc commit lên Git):

```dotenv
TIKTOK_BUSINESS_APP_ID=<app-id>
TIKTOK_BUSINESS_SECRET=<secret-key>
TIKTOK_BUSINESS_AUTHORIZATION_URL=<authorization-url-trong-portal>
TIKTOK_BUSINESS_REDIRECT_URI=https://<frontend-domain>/api/tiktok/business/oauth/callback/
```

Chạy `npm run prisma:generate && npm run prisma:deploy`, khởi động lại backend
và frontend, rồi vào **TikTok → Xem video → Xem bình luận đã lưu → Cấp quyền
TikTok Business** cho từng tài khoản. Lần cấp quyền đầu lưu Business access/
refresh token mã hóa AES-256-GCM trong `tiktok_business_credentials`, tách hẳn
Login Kit token. Đăng nhập/ủy quyền đúng tài khoản đang chọn. Sau đó nút
**Đồng bộ bình luận** hoặc **Đồng bộ TikTok** sẽ lấy bình luận từ Business API,
phân trang 30 dòng/lần, lấy các phản hồi hỗ trợ bởi API, upsert theo ID và lưu
trạng thái lỗi/thiếu trang riêng. Cron 6 giờ cũng đồng bộ các tài khoản đã cấp
quyền Business. API Business có thể hạn chế phản hồi của bình luận bị ẩn; khi
không lấy đủ, trạng thái sẽ là `PARTIAL` thay vì báo thành công giả.

Các endpoint mới của backend (đều yêu cầu JWT, trừ callback có state một lần):

| Endpoint | Hành vi |
| --- | --- |
| `POST /api/v1/tiktok/business/oauth/start` | Body `{ "openId": "..." }`, sinh URL cấp quyền và lưu state |
| `GET /api/v1/tiktok/business/oauth/callback` | Đổi `auth_code`, lưu credential và đồng bộ lần đầu |
| `GET /api/v1/tiktok/accounts/:openId/comments/status` | Trạng thái cấp quyền và đồng bộ bình luận |
| `POST /api/v1/tiktok/accounts/:openId/comments/sync` | Đồng bộ bình luận cho tài khoản đã cấp quyền |

Nguồn: [Get comments on an owned video](https://business-api.tiktok.com/gateway/docs/index?doc_id=1760232109619202),
[Accounts API overview](https://business-api.tiktok.com/portal/docs/accounts-api-overview/v1.3),
[Business OAuth FAQ](https://business-api.tiktok.com/gateway/docs/index?doc_id=1766037914914818).

Chuyển tài khoản JSON local sau khi cấu hình MySQL và TOKEN_ENCRYPTION_KEY:

```bash
npm run prisma:generate
npm run prisma:deploy
npm run tiktok:import-local -- --frontend=../martech100_fe
```

Script đọc `.env.local` của frontend để giải mã token cũ, mã hóa lại bằng khóa
backend, nhập lịch sử follower, giữ nguyên file nguồn. Chạy lại không ghi đè
credential backend đã cập nhật. Không khởi động cron hoặc gọi TikTok khi import.
Sau import, đăng nhập frontend bằng user trong DB và nhấn **Đồng bộ TikTok**
để lưu video/chỉ số lần đầu; trước đó, báo cáo hiện trạng thái chưa đồng bộ.
Tăng trưởng follower chỉ có khi DB có snapshot thật ở đầu kỳ.

Kiểm tra:

```bash
npm run build
npm test -- --runInBand src/modules/tiktok src/scripts/import-tiktok-local.spec.ts
```
## Phân quyền theo tổ chức

Mỗi tổ chức có đúng một Superadmin và nhiều Admin. Admin chỉ thấy và thao tác
trên các tài khoản TikTok do chính mình kết nối; Superadmin chỉ xem dữ liệu của
các Admin thuộc cùng tổ chức và có thể lọc dashboard theo từng Admin.

Seed tổ chức MCI mẫu (idempotent):

```bash
npm run prisma:deploy
SEED_PASSWORD='your-dev-password' npm run db:seed-organization
```

Nếu không truyền `SEED_PASSWORD`, môi trường local dùng mật khẩu mẫu
`Mci@123456`. Seed tạo `admin` (Superadmin) và `mci_admin_01..03` (Admin).
