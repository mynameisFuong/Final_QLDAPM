# Final QLDAPM · Martech100

Bản demo đồ án chạy Next.js và NestJS chung cổng 3030. Docker Compose tạo MySQL 8 riêng và lưu database, tệp tải lên trong hai volume. Dùng VPS Linux có Docker Compose v2, Git, OpenSSL và kết nối Internet khi build để tải thư viện và Google Fonts. Hosting chỉ phục vụ tệp tĩnh không chạy được backend này.

## Cài mới trên VPS

Trỏ DNS của tên miền về VPS. Thay `https://demo.example.com` bằng địa chỉ thật, không thêm dấu / ở cuối. Nếu chạy trên máy cá nhân, dùng `sh docker/demo-env.sh` không kèm tên miền và truy cập `http://localhost:3030`.

```sh
git clone https://github.com/mynameisFuong/Final_QLDAPM.git
cd Final_QLDAPM
sh docker/demo-env.sh https://demo.example.com
docker compose --env-file .env.demo -f compose.demo.yml up -d --build --wait
docker compose --env-file .env.demo -f compose.demo.yml exec -T app node tests/smoke-demo.mjs
```

Lệnh kiểm tra gọi API readiness, trang đăng nhập, API đăng nhập và workspace. Cả bốn phải trả HTTP 200. Có thể chạy cùng quy trình trên GitHub trong **Actions → Test demo with MySQL 8 → Run workflow**.

Ứng dụng chỉ mở trên `127.0.0.1:3030` của VPS. Đặt reverse proxy HTTPS phía trước. Ví dụ nếu Caddy chạy trực tiếp trên VPS, thêm vào Caddyfile rồi nạp lại cấu hình và mở cổng 80, 443 cho tên miền.

```caddyfile
demo.example.com {
    reverse_proxy 127.0.0.1:3030
}
```

Mở `https://demo.example.com/login`. Đăng nhập bằng **demo** với mật khẩu đọc trên terminal riêng bằng `grep '^DEMO_PASSWORD=' .env.demo`. Tài khoản quản lý workspace **QLDAPM Demo** và không có quyền quản trị toàn hệ thống. Không chia sẻ tệp chứa khóa, không commit tệp này và sao lưu riêng cùng database. Script từ chối ghi đè tệp đã có.

## Phạm vi và vận hành

- Dữ liệu ban đầu gồm tài khoản và workspace trống. Có thể đăng nhập mà không cần SMTP. Đăng ký mới và quên mật khẩu cần cấu hình SMTP trong môi trường container. Các kết nối mạng xã hội cần thông tin ứng dụng và callback hợp lệ từ từng nền tảng. Bản demo tắt trình duyệt thu thập bình luận TikTok để giảm kích thước image.
- Dùng riêng `compose.demo.yml` cho đồ án. Khi database `qldapm_demo` trống, script tạo bảng từ Prisma schema bằng `db push`. Khi đã có bảng, script bỏ qua bước này. Khi đã có người dùng, script giữ nguyên tài khoản và mật khẩu. Giữ `RUN_MIGRATIONS` tắt trên database demo được khởi tạo bằng `db push`. Khi cần đổi schema, sao lưu và thử đường nâng cấp trên bản sao.
- Nhóm migration Facebook từ `20261002150000_facebook_pages_shared_by_page_id` đến các bản sửa ngày 05/10 dùng metadata schema để chạy DDL có điều kiện trên MySQL 8. Nếu `page_id` bị trùng, việc tạo unique index sẽ dừng và giữ các bản ghi để đối soát. Với database đã chạy một phiên bản trước của các migration đó, kiểm lịch sử Prisma và checksum trên bản sao trước khi áp dụng bản sửa.
- Xem lỗi bằng `docker compose --env-file .env.demo -f compose.demo.yml logs --tail=100 app db`. Dừng bằng `docker compose --env-file .env.demo -f compose.demo.yml down` để giữ volume. Chạy lại lệnh `up` ở trên để khởi động.
- Mã nguồn gồm [backend](martech100_be/), [frontend](martech100_fe/) và [desktop](desktop/). Các hướng dẫn chạy riêng từng thành phần phục vụ phát triển.
