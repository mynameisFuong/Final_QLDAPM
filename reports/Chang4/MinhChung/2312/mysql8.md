# Kiểm tra và triển khai migration trên MySQL 8

Áp dụng với lược đồ do Prisma Migrate quản lý. Trong thư mục `martech100_be`, chạy `npm run prisma:deploy:mysql8` với `DATABASE_URL` của môi trường đích. Khi dùng Docker, chọn `RUN_MIGRATIONS=true` và `MIGRATION_DIALECT=mysql8`. Tệp `docker-compose.local-db.yml` đã chọn chế độ này. Nhánh khởi tạo demo bằng `db push` có đường chạy riêng.

Trình triển khai sao chép thư mục Prisma sang vùng tạm, thay 11 thao tác DDL có điều kiện trong bốn migration Facebook bằng kiểm tra `information_schema`, rồi gọi Prisma Migrate. Các tệp gốc được giữ nguyên cho MariaDB. Tiếp tục dùng cùng chế độ MySQL 8 cho các lần triển khai tiếp theo. Dấu kiểm của bốn tệp chuyển đổi khác lịch sử MariaDB. Đối chiếu lịch sử trước khi đổi chế độ trên cơ sở dữ liệu đã có.

## Kiểm tra trước và sau

1. Xác nhận tên DB, phiên bản và bản sao lưu đã thử phục hồi. Kiểm tra khóa trùng theo `facebook_pages.page_id`, quan hệ chủ sở hữu cũ và các điều kiện trong `prisma/repair/facebook_phase2_preflight.sql` trước khi áp dụng pha dọn dữ liệu. DDL MySQL có thể tự commit.
2. Nếu migration đã lỗi, đối chiếu từng câu đã chạy trong `_prisma_migrations` và lược đồ thực tế. Chỉ đánh dấu migration thất bại là đã hoàn tác sau khi xác minh không còn hiệu ứng dở dang. Trình triển khai không tự thay đổi trạng thái lỗi.
3. Chạy `node --test scripts/deploy-mysql8.test.cjs`, triển khai trên bản sao và so sánh số Page, liên kết và chỉ mục duy nhất trước và sau. Kiểm tra lần chạy tiếp theo không còn migration chờ. Chạy smoke với tài khoản thử.
4. Diễn tập ngày 23/12 dùng MySQL 8.0.46 cục bộ. DB sạch và DB dừng ở câu đầu của migration thứ 13 đều hoàn tất 91 migration. Việc quay về image ứng dụng cũ chỉ kiểm tra hai bản dùng cùng lược đồ. Khôi phục dữ liệu cần quy trình sao lưu riêng.
