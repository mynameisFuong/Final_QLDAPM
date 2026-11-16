# TikTok Session Worker

Service này chạy Playwright với một persistent browser profile trên VPS, theo
dõi cookie `msToken` và cung cấp token cho backend Martech100 qua API nội bộ.

Worker không tự nhập username/password, không vượt CAPTCHA và không xoay token
để né lệnh chặn. Khi TikTok yêu cầu xác minh, worker chuyển sang `needs_login`
để người vận hành xử lý phiên hợp lệ.

## API

| Method | Path | Auth | Mục đích |
|---|---|---|---|
| GET | `/health` | Không | Trạng thái, không chứa token |
| GET | `/v1/session` | Bearer | Trả `msToken` khi phiên khỏe |
| POST | `/v1/refresh` | Bearer | Yêu cầu kiểm tra ngay |
| POST | `/v1/reject` | Bearer | Báo token lỗi và xin cookie mới, có cooldown |
| POST | `/v1/login` | Bearer | Mở trang đăng nhập/QR |
| GET | `/v1/screenshot` | Bearer | Lấy ảnh hiện tại để quét QR/xử lý xác minh |

## Chạy trên VPS

```bash
cd services/tiktok-session-worker
cp .env.example .env
openssl rand -hex 32
# Dán kết quả vào TIKTOK_SESSION_API_KEY trong .env
mkdir -p data/profile
docker compose up -d --build
docker compose ps
curl http://127.0.0.1:8787/health
```

Mặc định port chỉ bind vào loopback của VPS. Không mở port 8787 trực tiếp ra
Internet. Nếu backend nằm ở VPS khác, hãy kết nối qua WireGuard/Tailscale hoặc
reverse proxy HTTPS có firewall; API key vẫn bắt buộc.

## Khởi tạo hoặc đăng nhập lại

```bash
set -a
. ./.env
set +a

curl -X POST \
  -H "Authorization: Bearer $TIKTOK_SESSION_API_KEY" \
  http://127.0.0.1:8787/v1/login

sleep 5
curl \
  -H "Authorization: Bearer $TIKTOK_SESSION_API_KEY" \
  http://127.0.0.1:8787/v1/screenshot \
  --output session.png
```

Mở `session.png` trên máy quản trị và quét QR bằng tài khoản được phép. Gọi lại
`/v1/refresh`, sau đó kiểm tra `/health`. Profile được giữ trong `data/profile`
và không được commit hoặc sao chép tới nơi không an toàn.

## Kết nối backend

Nếu backend và worker chạy bằng `docker-compose.yml` ở thư mục gốc:

```env
TIKTOK_SESSION_WORKER_URL=http://tiktok-session-worker:8787
TIKTOK_SESSION_WORKER_API_KEY=<cùng API key của worker>
TIKTOK_SESSION_WORKER_TIMEOUT_MS=10000
TIKTOK_SESSION_WORKER_CACHE_TTL_MS=60000
```

Khởi động cả hai bằng:

```bash
docker compose --profile tiktok-session up -d --build
```

Nếu dùng proxy, worker và crawler backend phải đi qua cùng một sticky session:

```env
# Worker
TIKTOK_SESSION_PROXY=http://user:password@host:port

# Backend crawler
TIKTOK_PUBLIC_COMMENTS_PROXY=http://user:password@host:port
```

Không ghi API key, cookie hoặc proxy credential vào Git hay log.

## Kiểm tra

```bash
python -m unittest -v test_worker.py

curl -H "Authorization: Bearer $TIKTOK_SESSION_API_KEY" \
  http://127.0.0.1:8787/v1/session
```

Backend ưu tiên token từ worker, cache trong bộ nhớ một phút và tự fallback về
`TIKTOK_MS_TOKEN` nếu worker tạm thời không truy cập được. Khi crawler thất bại
với token động, backend gọi `/v1/reject`; worker chỉ xóa riêng cookie `msToken`,
giữ nguyên profile đăng nhập và giới hạn số lần làm mới bằng cooldown.
