# Biên bản đối chiếu ngày 23/12/2026

Các tệp ở cấp trên ghi kết quả gốc ngày 22/12. Thư mục 2312 lưu bằng chứng bổ sung. Giờ trong log và mốc truy vấn đều theo UTC, cộng 7 giờ khi đối chiếu giờ Việt Nam.

* UAT-05 và 09. Người thực hiện báo đã quét QR Zalo và hoàn tất OAuth Facebook. Sau khi tải lại Zalo, người thực hiện xác nhận đúng nick và không lộ thông tin phiên. Hai lần đối chiếu dữ liệu QLDAPM Demo trước và sau khi cập nhật ứng dụng cho thấy kết nối còn hoạt động. Không xuất tên cá nhân hoặc mã truy cập. Người thực hiện chưa thấy nhánh hủy OAuth thật. Hủy trong hộp thoại ngắt kết nối là thao tác riêng.
* Facebook. Hai Page giả lập dùng chung và riêng trong DB tạm. Thử hủy hộp thoại, xác nhận ngắt một lần, tải lại, kiểm tra quyền còn lại của thành viên thứ hai. Kiểm tra thông báo từ chối bằng mã lỗi giả lập. Không ngắt Page thật và không thu hồi quyền tại Meta.
* UAT-10/12/14. Hai TikTok đều là PUBLIC_CRAWL. Chưa có YouTube. Giữ môi trường local theo yêu cầu. Kiểm thử Jest dùng mô phỏng. Không đưa kết quả kiểm thử dịch vụ vào số ca Pass của UAT.
* UAT-15. Ảnh UAT-15.png trong hồ sơ và bản tải về trùng nhau. Không có URL hay dữ liệu gốc. Chrome dùng hai hội thoại giả lập và nhấn thông báo B. omni-0 là trường hợp thiếu source. API đích không được gọi, màn hình hiện cảnh báo. Các ảnh còn lại lần lượt ghi HTTP 200, 403 và 404. Chưa thể quy nguyên nhân ca gốc cho source.
* UAT-17. 500 do máy chủ giả lập. Electron thật chuyển về web thử, đăng nhập, mở Nền tảng, kiểm tra mục Tổ chức đang quản lý QLDAPM Demo.
* UAT-20. Thời gian đo bằng đồng hồ đơn điệu từ lệnh dừng bản mới đến khi bốn kiểm tra đạt trên bản cũ. Hai image và BUILD_ID khác nhau, cùng cổng 3139 và cùng MySQL. Chỉ rollback ứng dụng. Bản cuối 603a9e1202ab, bản trước fcd819cef9da. Kiểm tra smoke gồm readiness, trang login, đăng nhập và tổ chức. Thời gian 8,09 giây của hồ sơ cũ chỉ đo khởi động lại.
* D-01. MySQL 8.0.46. oldsql.log tái hiện 1064. sql.log ghi đường nâng cấp từ 12 migration, kiểm tra lại số migration và một Page mẫu. clean.log ghi cài mới. Lệnh npm run prisma:deploy:mysql8 trong backend. Giữ nguyên migration gốc của MariaDB.
* D-02. frontend.log chỉ trích tên các mục lỗi và thống kê từ bộ test Node, không chứa dữ liệu đầu vào. Đối chiếu NhatKyTest để kiểm từng mục.

## Đối chiếu giao diện từ hai ảnh người thử cung cấp

**UAT-09 · Đạt.** Ảnh Zalo cá nhân hiển thị 1/100 nick và trạng thái “Đã kết nối”. Người thử xác nhận đúng tài khoản sau khi tải lại. Không thấy mã QR hoặc thông tin xác thực phiên trên ảnh. Kết luận chỉ áp dụng cho kết nối Zalo cá nhân qua QR.

**UAT-05 · Đã xác minh nhánh thành công.** Ảnh Facebook có thông báo xác thực thành công, một Page đã đồng bộ và quyền truy cập “Đã được duyệt”. Trên Chrome tại 127.0.0.1:3031, màn hình quản lý Facebook đang hiển thị cùng Page và hai nút “Ngắt kết nối Facebook”, “Kết nối lại Facebook”. Không thực hiện ngắt liên kết thật.

**Còn thiếu ở UAT-05.** Chưa quan sát việc chọn hủy tại màn hình cấp quyền Meta, thông báo trả về và số liên kết trước và sau lần hủy. Giữ trạng thái Blocked. Thao tác ngắt liên kết đã cấp không thay thế phép thử này.

Biên bản ghi nhận nội dung quan sát được. Ảnh gốc trong cuộc trao đổi có tên và mã tài khoản nên không đính kèm vào gói chia sẻ. Kết quả rà soát của ba thành viên vẫn để trống.
