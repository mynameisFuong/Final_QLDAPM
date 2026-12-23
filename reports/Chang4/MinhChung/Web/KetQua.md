# Martech100 · Tái kiểm OAuth và thư viện video

**23/12/2026 · Chrome · QLDAPM Demo · 127.0.0.1:3031 · G5 NO-GO**

**UAT-12 đạt. UAT-14 đạt các tiêu chí chức năng trên web với một kênh có video, một kênh trống và hai lỗi OAuth mô phỏng.** Kết quả đề xuất để nhóm rà soát là **18/20** nếu kế thừa 15 ca đạt trong bảng tái kiểm, cộng UAT-15 đã tái kiểm trên Chrome và hai ca ở trên. Đây là tổng hợp qua nhiều đợt. UAT-17 giữ kết quả lịch sử, nằm ngoài lần thử web này. Chưa có xác nhận của thành viên cho 20 ca. Chưa đạt ngưỡng 19/20.

## UAT-12 · TikTok

Người thử đã cấp OAuth. [Dữ liệu local](pair-after.log) ghi một tài khoản OAuth trong QLDAPM Demo đồng bộ thành công, có 3 video ở 3 ngày. Hai nguồn theo dõi công khai không được tính. Trên Chrome, chọn đúng tài khoản tại Thư viện video và đợi danh sách tải xong sau mỗi thao tác.

| Thao tác trên Chrome | Kết quả sau khi tải xong | Dữ liệu đối chiếu |
|---|---|---|
| Chọn tài khoản, toàn bộ thời gian | 3 video cùng kênh | 3 |
| Chọn 30 ngày | 1 video | 1 |
| Chọn 7 ngày | 0 video, hiện “Không có video phù hợp” | 0 |
| Xóa bộ lọc | 3 video, toàn bộ thời gian | 3 |

Có lúc bộ đếm còn hiện số cũ trong lúc tải. Sau khi tải xong, kết quả khớp [truy vấn theo giờ Việt Nam](web-final.log). [Phép thử API riêng](switch-pair.log) kiểm tra mã tài khoản và video, lọc ngày 30/11 còn 1 video, ngày 01/12 còn 0 và đặt lại được 3. API trả về nguồn database.

## UAT-14 · YouTube

Người thử đã cấp quyền Google cho hai kênh khác nhau. Kênh A ban đầu chưa đồng bộ. Sau khi gọi đồng bộ từ ứng dụng local, A đã có mốc đồng bộ với 0 video trả về. Kênh B có 6 video đã lưu. Số 0 của A chỉ phản ánh kết quả ứng dụng nhận được. [Trước đồng bộ](pair-before.log) · [Lần đồng bộ](pair.log) · [Sau đồng bộ](pair-after.log).

| Phép thử | Quan sát | Kết luận |
|---|---|---|
| Chrome, chọn B → A → B → A trong Thư viện video | 6 → 0 → 6 → 0. A hiện “Không có video nào khớp bộ lọc”. | Khi quay lại A, trang không giữ video từ B. |
| API local, chọn A → B → A → B | 0 → 6 → 0 → 6. Hai mã kênh khác nhau. Các mã video trả về đúng kênh và lặp lại đúng danh sách ban đầu. | [Đối chiếu API](switch-pair.log) khớp dữ liệu lưu. |
| Chrome, mô phỏng kết quả denied | “Bạn đã hủy hoặc từ chối cấp quyền YouTube trên Google. Chọn kết nối lại để cấp quyền cho kênh.” | Vẫn thấy hướng dẫn sau khi tải hai kênh. |
| Chrome, mô phỏng kết quả oauth_failed | “Kết nối YouTube chưa thành công. Hãy thử lại hoặc kiểm tra cấu hình OAuth.” | Hướng dẫn thử lại xuất hiện. [Kiểm tra sau thử](web-final.log) vẫn có hai kênh được cấp quyền. |

Hai lựa chọn có cùng tên hiển thị. Nên bổ sung @handle trong bộ lọc để phân biệt trước khi chọn. Chưa thử với hai danh sách cùng có video hoặc thao tác từ chối trực tiếp trên Google. Phép thử lỗi kiểm tra thông báo ở trang nhận kết quả. [Nhật ký chuyển hướng](final-routes.log) ghi riêng kết quả callback mô phỏng. Các quan sát Chrome trong hai bảng là ghi chép thao tác, không phải ảnh chụp.

## Các ca liên quan

| Ca | Trạng thái và bằng chứng |
|---|---|
| UAT-05 | Chờ hủy thật tại Meta. Đã liên kết Page. [Cảnh báo mô phỏng](FB-ui.png) chưa chứng minh nhánh hủy tại Meta không tạo kết nối mới. |
| UAT-10 | Chờ TikTok từ chối đồng bộ thực tế. Cần kiểm tra cảnh báo, video cũ và mốc đồng bộ thành công gần nhất. Hiện chỉ có [kiểm thử tự động](unit.log) cho nhánh lỗi. |
| UAT-09 | Giữ kết quả đạt của lần quét QR và xác nhận sau tải lại trước đó. |
| UAT-15 | Đợt web trước đã mở [đúng hội thoại](A.png), cảnh báo [mất quyền](B.png) và [thiếu nguồn](C.png). [Nhật ký](result.log) ghi thời điểm đọc. Không xác định được nguyên nhân của URL gốc. |
| UAT-20 | [Nhật ký đợt trước](rollback.log) ghi chuyển từ 603a9e1202ab về fcd819cef9da trong 4,31 giây đến khi kiểm tra xong. MySQL giữ nguyên. |

## Phạm vi

Chỉ kiểm tra website local và API của website. Không chạy desktop, thay đổi VPS, đăng nội dung, ngắt liên kết hoặc thu hồi quyền. Trang tổng quan cuối lần thử có 1 Zalo, 1 Facebook, 1 TikTok và 2 YouTube. Các tệp data.log và final-count.log thuộc lần kiểm tra trước khi có đủ hai kênh. Các ảnh A, B, C và FB-ui thuộc đợt thử riêng trên cổng 3147. Biên bản này bổ sung hồ sơ cũ và không thay chữ ký thành viên.
