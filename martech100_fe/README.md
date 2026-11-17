# Martech100 Social Hub

Frontend Next.js cho quản lý Facebook và TikTok. Dữ liệu tài khoản TikTok,
video, follower và báo cáo được lưu trong MySQL của `martech100_be`.
Danh sách Fanpage, bài viết và Inbox cũng đọc qua các dịch vụ database sẵn có của backend.

## Chạy dự án

Cấu hình `.env` của backend (DATABASE_URL, TOKEN_ENCRYPTION_KEY, JWT_SECRET
và các biến bắt buộc trong `.env.example`), rồi chạy:

```bash
cd ../martech100_be
npm ci
npm run prisma:generate
npm run prisma:deploy
npm run start:dev
```

Trong `.env.local` của frontend:

```env
BACKEND_API_URL=http://localhost:4000
BACKEND_API_PREFIX=api/v1
AUTH_SECRET=<chuoi-ngau-nhien-dai>
```

```bash
npm install
npm run dev
```

Đăng nhập bằng `username/password` của user trong database backend. JWT được
lưu trong cookie httpOnly; Next.js chuyển các yêu cầu dữ liệu sang backend.
Backend trả `access_token`, không phải contract mock cũ. Session chỉ được tạo
sau khi backend xác thực; không chấp nhận danh tính user gửi lên mà thiếu JWT hợp lệ.
Khi BACKEND_API_URL chưa được cấu hình, mock login local vẫn dùng ADMIN_USER /
ADMIN_PASSWORD. Danh sách TikTok, video, báo cáo, Fanpage, bài viết và Inbox
cần backend/database; các luồng này không gọi API nhà cung cấp để thay thế khi DB lỗi.

## TikTok và báo cáo

- `/tiktok-accounts`: hồ sơ đã lưu, trạng thái đồng bộ và OAuth kết nối thêm tài khoản.
- `/tiktok-accounts/:openId/videos`: video đã lưu, phân trang trong database.
- `/marketing-dashboard`: kỳ 7/30/90 ngày, bộ lọc TikTok, xếp hạng và CSV cùng kết quả lọc.
- `/channels`, `/channels/posts`, `/inbox`: dữ liệu Facebook đã đồng bộ của backend.

**Tải lại dữ liệu** chỉ đọc database. **Đồng bộ TikTok** gọi backend để cập nhật
hồ sơ, chỉ số, video và snapshot follower, rồi đọc lại số liệu đã lưu.
Backend còn có cron mỗi 6 giờ. Lỗi đồng bộ giữ dữ liệu cũ và hiện cảnh báo;
không coi việc thiếu dữ liệu là đã đồng bộ thành công.
Follower là số hiện tại theo tài khoản đã chọn; tăng trưởng cần snapshot thật
ở đầu kỳ. View/ER của báo cáo là tổng hiện tại của các video đăng trong kỳ.
Bộ lọc nội dung không áp dụng cho follower hoặc hội thoại Inbox.

## TikTok OAuth local

Trong TikTok Sandbox bật Login Kit / Display API với scope `user.info.basic`,
`user.info.profile`, `user.info.stats`, `video.list`.
Đặt TIKTOK_CLIENT_KEY, TIKTOK_CLIENT_SECRET và TIKTOK_REDIRECT_URI trong
`martech100_be/.env`. URI khớp URL HTTPS đã đăng ký:

```text
https://<tunnel-domain>/api/tiktok/oauth/callback
```

Frontend giữ TIKTOK_REDIRECT_URI để quay về cùng miền HTTPS sau callback.
Mở URL tunnel, đăng nhập, nhấn **Kết nối TikTok**. Backend lưu OAuth state
một lần trong DB, token mã hóa AES-256-GCM và tự thực hiện đồng bộ lần đầu.

## Chuyển dữ liệu JSON cũ

Giữ `.env.local` và `.data` hiện có để giải mã / chuyển lịch sử; không xóa khóa
cũ trước khi import. Sau khi chạy migration trên backend:

```bash
cd ../martech100_be
npm run tiktok:import-local -- --frontend=../martech100_fe
```

Script giữ file nguồn và không ghi đè token backend mới khi chạy lại.
Sau đó dùng **Đồng bộ TikTok** để lưu video vào DB lần đầu.
Không commit file môi trường, `.data` hoặc token thật lên Git.

## Kiểm tra bộ lọc

```bash
node --test tests/report-filters.test.mjs
npx tsc --noEmit
```
