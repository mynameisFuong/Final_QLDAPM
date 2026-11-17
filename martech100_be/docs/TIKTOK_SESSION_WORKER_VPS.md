# Triển khai TikTok Session Worker trên VPS

Tài liệu này dành cho VPS Ubuntu ARM/x86 chạy Docker. Worker chỉ duy trì phiên
TikTok được phép sử dụng và cấp `msToken` cho backend Martech100 qua kết nối nội
bộ. Không mở API token trực tiếp ra Internet.

## 1. Cấu hình VPS đề xuất

- Ubuntu 24.04 LTS.
- Tối thiểu 2 CPU và 4 GB RAM; 8–12 GB RAM phù hợp hơn cho Chromium.
- 40–50 GB ổ đĩa.
- Chỉ mở SSH và HTTPS cần thiết trong firewall/security list.
- Không mở public port 8787.

Oracle Always Free Ampere A1 phù hợp cho thử nghiệm dài hạn, nhưng quota phụ
thuộc home region và khả năng cấp máy. Giới hạn hiện hành phải kiểm tra tại tài
liệu Oracle trước khi tạo instance:

<https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm>

AWS Free Tier cho tài khoản mới sử dụng credit và thời hạn có thể thay đổi:

<https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ec2-free-tier-usage.html>

## 2. Cài Docker

Đăng nhập VPS bằng SSH và cài Docker Engine cùng Docker Compose plugin theo tài
liệu chính thức cho Ubuntu:

<https://docs.docker.com/engine/install/ubuntu/>

Kiểm tra:

```bash
docker --version
docker compose version
```

## 3. Chuẩn bị mã nguồn

```bash
git clone https://github.com/mcisolutionsdev/martech100_be.git
cd martech100_be
git checkout tiktok
cd services/tiktok-session-worker
cp .env.example .env
openssl rand -hex 32
```

Dán secret vừa tạo vào `TIKTOK_SESSION_API_KEY` trong `.env`. Không gửi secret
qua chat và không commit file `.env`.

## 4. Khởi động worker

```bash
mkdir -p data/profile
docker compose up -d --build
docker compose ps
docker compose logs --tail=100
curl http://127.0.0.1:8787/health
```

Image Playwright đã được pin phiên bản và có cả kiến trúc ARM64 lẫn AMD64.
Volume `data/profile` giữ phiên qua các lần restart hoặc cập nhật container.

## 5. Khởi tạo phiên bằng QR khi cần

Trên VPS:

```bash
set -a
. services/tiktok-session-worker/.env
set +a

curl -X POST \
  -H "Authorization: Bearer $TIKTOK_SESSION_API_KEY" \
  http://127.0.0.1:8787/v1/login

sleep 5
curl \
  -H "Authorization: Bearer $TIKTOK_SESSION_API_KEY" \
  http://127.0.0.1:8787/v1/screenshot \
  --output /tmp/tiktok-session.png
```

Tải ảnh về máy quản trị qua SCP:

```bash
scp ubuntu@VPS_IP:/tmp/tiktok-session.png ./tiktok-session.png
```

Mở ảnh và quét QR bằng ứng dụng TikTok. Sau đó:

```bash
curl -X POST \
  -H "Authorization: Bearer $TIKTOK_SESSION_API_KEY" \
  http://127.0.0.1:8787/v1/refresh
curl http://127.0.0.1:8787/health
```

`ready: true` cho biết worker đã có `msToken`. `authenticated` cho biết profile
có cookie đăng nhập; việc đọc dữ liệu công khai chỉ cần session khỏe, không bắt
buộc worker phải đăng nhập tài khoản cá nhân.

## 6. Chạy worker cùng backend

Thêm vào `.env` backend:

```env
TIKTOK_SESSION_WORKER_URL=http://tiktok-session-worker:8787
TIKTOK_SESSION_WORKER_API_KEY=<API key của worker>
TIKTOK_SESSION_WORKER_TIMEOUT_MS=10000
TIKTOK_SESSION_WORKER_CACHE_TTL_MS=60000
```

Khởi động backend và worker trong cùng Docker network:

```bash
docker compose --profile tiktok-session up -d --build
```

Profile `tiktok-session` là tùy chọn, nên lệnh `docker compose up` cũ vẫn chỉ
khởi động backend. Port 8787 được bind vào loopback để quản trị từ chính VPS;
backend gọi worker bằng service name trong Docker network.

Nếu hai service nằm ở hai VPS khác nhau, dùng private network/VPN hoặc HTTPS
reverse proxy giới hạn IP. Không đổi port worker thành `0.0.0.0:8787` rồi để
công khai.

## 7. Proxy

Không cấu hình proxy trước khi xác nhận IP VPS hoạt động bình thường. Nếu TikTok
chặn datacenter IP và doanh nghiệp có quyền sử dụng proxy, worker và backend
crawler phải dùng cùng một sticky proxy session:

```env
# worker
TIKTOK_SESSION_PROXY=http://user:password@host:port

# backend
TIKTOK_PUBLIC_COMMENTS_PROXY=http://user:password@host:port
```

Không đổi proxy liên tục trong cùng một browser profile.

## 8. Vận hành

- `/health`: kiểm tra `status`, `ready`, `checkedAt` và `expiresAt`.
- `healthy`: worker sẵn sàng.
- `refreshing`: đang xin lại cookie sau khi backend báo lỗi.
- `cooldown`: tạm dừng làm mới để tránh request lặp.
- `needs_login`: cần mở screenshot và xử lý QR/xác minh.
- `error`: kiểm tra container log.

Khi crawler thất bại với token động, backend tự gọi `/v1/reject`. Worker xóa
riêng cookie `msToken`, giữ browser profile và tải lại TikTok để nhận cookie mới.
Cooldown mặc định là 10 phút.

Sao lưu có mã hóa thư mục `data/profile` nếu cần khôi phục VPS. Đây là dữ liệu
nhạy cảm có khả năng đại diện cho phiên đăng nhập.
