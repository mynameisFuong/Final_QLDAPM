# Martech100 · Tái kiểm UAT-05 và UAT-10

**23/12/2026 · QLDAPM Demo · Chrome · 127.0.0.1:3031 · Build IjFRWSfgHaxjOF9guL_O3**

| Ca | Kết luận kỹ thuật | Giới hạn |
|---|---|---|
| UAT-10 | Đạt trên dữ liệu thật | Chỉ thử tài khoản TikTok phụ do người thử gỡ quyền. |
| UAT-05 | Đạt khi người dùng bỏ dở bằng nút Quay lại của Chrome | Meta không đưa ra nút Hủy trong phiên liên kết lại. Nhánh phản hồi từ chối của Meta mới được mô phỏng. |

**Đề xuất 19/20 ca đạt (95%)** theo cách tính thận trọng của hồ sơ trước, cộng UAT-10. Chưa tính UAT-05 vào số đạt vì kế hoạch tái kiểm yêu cầu hủy trực tiếp tại Meta. Kết quả tổng hợp kế thừa các đợt trước, chưa được ba thành viên xác nhận. G5 vẫn NO-GO. Không chạy lại desktop, không triển khai VPS.

## UAT-05 · Liên kết Facebook Page thử

TV2 rà soát nhánh hủy. Trước thử, tài khoản demo có một kết nối Facebook hoạt động và hệ thống local có một Page liên kết. Người thử đã thực hiện cấp quyền thành công trong đợt trước.

1. Sửa tên biến lặp trong cấu hình, bỏ địa chỉ VPS ghi đè khi khởi động và dùng callback ngrok trực tiếp về local. Lượt đầu Meta báo URL bị chặn. Sau khi người thử bổ sung URI và lưu, lượt mới mở được Facebook Login for Business.
2. Tài khoản từng liên kết có các bước chọn cài đặt, xem quyền Page và xem xét yêu cầu. Ở bước cuối Meta chỉ hiển thị Quay lại và Lưu. Không thay đổi lựa chọn, không bấm Lưu. Trước bản sửa, thoát qua lịch sử trình duyệt không có thông báo.
3. Sau bản sửa, từ Kết nối lại Facebook, mở Meta thật và dùng Quay lại của Chrome. Website hiện “Bạn đã quay lại khi chưa hoàn tất cấp quyền Facebook. Chọn kết nối lại nếu muốn tiếp tục.” Tải lại trang, thông báo biến mất và vẫn có một Page đã đồng bộ. Không có thông báo thành công mới.
4. Đối chiếu [trước](before.log), [sau thao tác](after-web.log) và [sau khởi động lại](final.log). Số kết nối của demo, số liên kết hoạt động, mốc tạo và cập nhật kết nối cùng số Page đều giữ nguyên.
5. Phép thử độc lập dùng [phản hồi từ chối mô phỏng](fb-direct.log) trong một luồng OAuth local mới. Backend chuyển về trang cài đặt bằng HTTP 302 với mã facebook_permission_denied. Khi thử mã này trên giao diện, Chrome hiện “Bạn đã hủy hoặc từ chối cấp quyền cho Facebook.” Đây không phải phản hồi do Meta phát sinh trong lượt Quay lại.

Để xác minh nhánh từ chối trực tiếp, dùng tài khoản thử có quyền truy cập ứng dụng nhưng chưa từng liên kết, nếu Meta cung cấp lựa chọn từ chối. Ghi nhận màn hình sau khi trả về website và kiểm tra số kết nối. Không cần ngắt Page đang sử dụng.

## UAT-10 · Đọc video sau khi TikTok từ chối đồng bộ

TV1 rà soát. Người thử gỡ quyền bên TikTok cho kênh phụ sau lần đồng bộ thành công. Đọc giờ trong nhật ký theo UTC, cộng 7 giờ để quy đổi sang giờ Việt Nam.

| Mốc | Sự kiện | Kết quả |
|---|---|---|
| 13:53:29 | Đồng bộ thành công gần nhất của kênh phụ | Lưu 1 video. Kênh chính có 3 video. |
| Trước sửa | [Yêu cầu đồng bộ bị chặn tại ứng dụng](tt-initial-403.log) | HTTP 403 do vai trò hệ thống là member. Chưa gọi TikTok. Không dùng làm bằng chứng từ chối của nhà cung cấp. |
| 14:11:00 | [Gọi đồng bộ riêng qua API web](tt-api.log) | TikTok trả 401 cho cả hồ sơ và danh sách video. Web trả 400 kèm thông báo lỗi. Đọc lại API, đúng kênh, trùng mã video và thời điểm thành công cũ. |
| 14:11:48 | Chrome → Thao tác kênh → Đồng bộ | [Hai phản hồi HTTP 401](provider.log) có mã access_token_invalid. Trang báo không thể cập nhật toàn bộ video và cho biết dữ liệu đã lưu vẫn được giữ nguyên. |
| Sau tải lại | Đọc thẻ kênh và chọn Xem video | Cảnh báo vẫn hiện trên kênh thử. Bộ lọc đúng kênh, còn 1 video. Mốc thành công giữ nguyên 13:53:29. Kênh chính giữ 3 video và trạng thái SUCCESS. |

Trạng thái FAILED là kết quả đồng bộ được kỳ vọng khi quyền đã bị gỡ. [Dữ liệu sau lần thử API](after10.log) và [kết quả cuối](final.log) khớp. Tài khoản thử cần được cấp quyền lại nếu muốn tiếp tục đồng bộ. Không tự cấp quyền lại trong đợt này.

## Kiểm tra hồi quy và bàn giao

- API kiểm tra quyền xem kênh và tư cách quản trị của đúng tổ chức trước khi cho phép admin tổ chức đồng bộ một kênh OAuth. Không mở quyền đồng bộ hàng loạt, ngắt kết nối hay thay đổi quyền của người dùng. Giao diện tải lại trạng thái khi đồng bộ lỗi.
- [58 kiểm thử tự động](tests.log) thuộc sáu bộ Facebook và TikTok đều đạt trong cấu hình callback trực tiếp. Không quy đổi số kiểm thử này thành số ca UAT.
- Tạm ghi thời điểm, loại API, trạng thái HTTP và mã lỗi TikTok để phân biệt lỗi mạng với từ chối thật. Đã gỡ phần ghi này, khởi động lại local và xác nhận hai kiểm tra HTTP 200. Không đưa mã cấp quyền, nội dung phản hồi OAuth hoặc dữ liệu đăng nhập vào gói.
- Các quan sát giao diện là biên bản thao tác Chrome, không kèm ảnh chụp. Hồ sơ này bổ sung cho đợt trước, không thay chữ ký hoặc sửa kết quả lịch sử trong Excel.
