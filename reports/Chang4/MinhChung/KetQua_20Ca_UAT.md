# Bằng chứng 20 ca UAT · Martech100

Ngày 22/12/2026. SHA ứng dụng f0e477d42fc3544dd71390159c5680170d129bcf. Môi trường Local Docker · Chrome/API · MySQL 8.0.46. Bản Electron 45.6.1 chạy trên Windows. Dữ liệu tổng hợp; không có quyền xác nhận VPS hay OAuth thật.

AI trực tiếp thực hiện. Tổng kết: 13 Pass, 1 Fail, 6 Blocked, 0 Pending; 13/20 (65%). G5 NO-GO. Thành viên chưa xác nhận ca nào.

## Phân công rà soát

- TV1 [điền họ tên] · UAT-01, UAT-04, UAT-07, UAT-10, UAT-13, UAT-16, UAT-19.
- TV2 [điền họ tên] · UAT-02, UAT-05, UAT-08, UAT-11, UAT-14, UAT-17, UAT-20.
- TV3 [điền họ tên] · UAT-03, UAT-06, UAT-09, UAT-12, UAT-15, UAT-18.

## Môi trường và kiểm tra bổ sung

- Docker image sha256:5fdf786b40552da4c0eea58179ddda73ab263483859d778e4d6ff790c1600930; mysql  Ver 8.0.46 for Linux on x86_64 (MySQL Community Server - GPL); Node v22.22.2.
- Smoke tự động: readiness, login UI, login API, organizations/me trả HTTP 200. UAT-18 kiểm lại riêng.
- D-01: chạy cú pháp CREATE UNIQUE INDEX IF NOT EXISTS trên bảng tạm MySQL 8 trả mã 1064. Mẫu backup riêng schema organizations đọc được 1916 byte; chưa xác minh restore đầy đủ.
- D-04: bốn yêu cầu đọc preferences đồng thời tài khoản thử mới trả HTTP 200, 200, 500, 500. Dấu vết xung đột khóa tùy chọn được ghi nhận trong log nội bộ.
- UAT-20: chỉ đo khôi phục cùng image; danh sách cục bộ chưa có một image khác đã được xác nhận là bản tốt trước đó.
- Định danh bản vá test-only local: Git blob f6eab76c6b2b0f859f3e78a4b76598745f511ba3. Không thay đổi runtime.

## UAT-01 · Đăng nhập và nhận diện workspace

- Persona P1, WBS 3.1.2. SHA f0e477d42fc3. AI kiểm tra, TV1 [điền tên] chờ xác nhận.
- Chuẩn bị: Tài khoản demo hợp lệ, dữ liệu mẫu.
- Thao tác: Mở /login; điền thông tin; chuyển đến workspace; tải lại.
- Kỳ vọng: Phiên hợp lệ, nhìn thấy QLDAPM Demo và được giữ phiên khi tải lại.
- Kết quả **Pass**: Đăng nhập trên Chrome đến /platforms; tải lại giữ phiên. API tổ chức trả HTTP 200, có QLDAPM Demo.
- Mã: —. Bằng chứng: [UAT-01.png](UAT-01.png).

## UAT-02 · Từ chối đăng nhập sai

- Persona P1, WBS 3.1.2. SHA f0e477d42fc3. AI kiểm tra, TV2 [điền tên] chờ xác nhận.
- Chuẩn bị: Có tài khoản thử đang hoạt động.
- Thao tác: Dùng sai mật khẩu và thử mở workspace sau đó.
- Kỳ vọng: Thông báo lỗi sử dụng được; không tạo phiên và không hiển thị dữ liệu workspace.
- Kết quả **Pass**: Đăng nhập sai trả HTTP 401; thông báo lỗi=true; mở /platforms không có phiên, chuyển về /login=true.
- Mã: —. Bằng chứng: [UAT-02.png](UAT-02.png).

## UAT-03 · Cô lập dữ liệu tổ chức

- Persona P1, WBS 3.1.2. SHA f0e477d42fc3. AI kiểm tra, TV3 [điền tên] chờ xác nhận.
- Chuẩn bị: Hai tổ chức A/B, tài khoản giới hạn ở A, hai bản ghi mẫu.
- Thao tác: Mở danh sách trong A; thử truy cập bản ghi B bằng điều hướng được cung cấp cho tài khoản B.
- Kỳ vọng: Không đọc/sửa bản ghi của B; giao diện hoặc API trả từ chối phù hợp và không lộ nội dung.
- Kết quả **Pass**: Danh sách A/B HTTP 200/200; đúng dữ liệu A/B=true/true; đọc hợp lệ B HTTP 200; đọc/sửa ngoài quyền HTTP 404/404; nội dung B ở A=false.
- Mã: —. Bằng chứng: Nhật ký tóm tắt tại mục này.

## UAT-04 · Điều hướng và trạng thái chưa kết nối

- Persona P1, WBS 3.1.1. SHA f0e477d42fc3. AI kiểm tra, TV1 [điền tên] chờ xác nhận.
- Chuẩn bị: Workspace mới chưa kết nối nền tảng.
- Thao tác: Mở lần lượt bốn nền tảng từ sidebar; quay về trang chính.
- Kỳ vọng: Mỗi màn hình hiện đúng tên và hướng dẫn kết nối/trạng thái rỗng, không hiển thị dữ liệu của tổ chức khác.
- Kết quả **Pass**: Mở bốn tuyến facebook=/workspace/facebook, zalo=/workspace/zalo, tiktok=/workspace/tiktok/reports, youtube=/workspace/youtube; trở về /platforms, có chỉ báo chưa kết nối=true; danh sách inbox HTTP 200, không chứa dữ liệu thử A/B=true.
- Mã: —. Bằng chứng: [UAT-04.png](UAT-04.png).

## UAT-05 · Liên kết Facebook Page thử

- Persona P1, WBS 3.2.1. SHA f0e477d42fc3. AI kiểm tra, TV2 [điền tên] chờ xác nhận.
- Chuẩn bị: Meta App và Page kiểm thử hợp lệ.
- Thao tác: Bắt đầu OAuth; cấp quyền; quay về workspace; mở danh sách Page.
- Kỳ vọng: Page thử được hiển thị đúng workspace; thao tác hủy cấp quyền có thông báo và không tạo bản ghi thành công.
- Kết quả **Blocked**: Mở giao diện local /workspace/facebook (HTTP 200); chưa có Meta App, quyền Page và callback test. Dừng trước cấp quyền bên ngoài; cần nhóm cung cấp điều kiện trên để chạy lại.
- Mã: EXT-05. Bằng chứng: [UAT-05.png](UAT-05.png).

## UAT-06 · Đọc hội thoại hợp nhất

- Persona P2, WBS 3.2.3. SHA f0e477d42fc3. AI kiểm tra, TV3 [điền tên] chờ xác nhận.
- Chuẩn bị: Tổ chức có hội thoại thử, một bản ghi chưa đọc.
- Thao tác: Mở Inbox, chọn hội thoại, tải lại danh sách.
- Kỳ vọng: Đúng hội thoại; số chưa đọc cập nhật và không bật lại sau tải lại.
- Kết quả **Pass**: Mở inbox và chọn hội thoại A (Chrome); reload; unread 1 → 0.
- Mã: —. Bằng chứng: [UAT-06.png](UAT-06.png).

## UAT-07 · Lưu ghi chú và nhãn CRM

- Persona P2, WBS 3.2.1. SHA f0e477d42fc3. AI kiểm tra, TV1 [điền tên] chờ xác nhận.
- Chuẩn bị: Khách hàng mẫu, quyền chỉnh sửa được cấp.
- Thao tác: Gắn nhãn và ghi chú; mở lại chi tiết qua đồng nghiệp cùng tổ chức.
- Kỳ vọng: Nhãn/ghi chú hiển thị đúng nội dung theo quyền; không tạo bản ghi trùng.
- Kết quả **Pass**: API ghi chú 201; gắn nhãn hai lần 200/200; phân công hồ sơ cho P2 HTTP 200; P2 đọc CRM/source-notes 200/200, thấy ghi chú=true, đúng một nhãn=true.
- Mã: —. Bằng chứng: Nhật ký tóm tắt tại mục này.

## UAT-08 · Tách trạng thái đọc và quyền

- Persona P2, WBS 3.2.3. SHA f0e477d42fc3. AI kiểm tra, TV2 [điền tên] chờ xác nhận.
- Chuẩn bị: Hai vai trò, hai tổ chức, dữ liệu hội thoại tổng hợp.
- Thao tác: Đọc hội thoại ở A; đối chiếu ở tài khoản khác đúng quyền và tài khoản không thuộc A.
- Kỳ vọng: Chỉ phạm vi được cấp quyền thấy nội dung; trạng thái đọc tuân theo quy tắc inbox được xác nhận.
- Kết quả **Pass**: Quản lý đánh dấu đọc HTTP 200; thành viên A thấy gói A unread=0; tài khoản B HTTP 200, thấy dữ liệu A=false.
- Mã: —. Bằng chứng: Nhật ký tóm tắt tại mục này.

## UAT-09 · Kết nối Zalo có quyền

- Persona P1, WBS 3.2.2. SHA f0e477d42fc3. AI kiểm tra, TV3 [điền tên] chờ xác nhận.
- Chuẩn bị: Tài khoản Zalo thử, cấu hình callback/QR được cấp.
- Thao tác: Khởi tạo kết nối; hoàn tất bước xác nhận; mở lại trang tích hợp.
- Kỳ vọng: Trạng thái đúng tài khoản và workspace, thông tin phiên không hiển thị trong UI.
- Kết quả **Blocked**: Mở giao diện local /workspace/zalo/integrations (HTTP 200); chưa có phiên QR hoặc Zalo App và tài khoản thử có quyền. Dừng trước cấp quyền bên ngoài; cần nhóm cung cấp điều kiện trên để chạy lại.
- Mã: EXT-09. Bằng chứng: [UAT-09.png](UAT-09.png).

## UAT-10 · Đọc dữ liệu TikTok khi đồng bộ lỗi

- Persona P3, WBS 3.3.1. SHA f0e477d42fc3. AI kiểm tra, TV1 [điền tên] chờ xác nhận.
- Chuẩn bị: Fixture dữ liệu đã đồng bộ và kịch bản provider từ chối hợp lệ.
- Thao tác: Lưu số liệu đang có; kích hoạt lần đồng bộ bị từ chối; tải lại.
- Kỳ vọng: Thông báo đồng bộ thất bại, giữ dữ liệu cũ và không ghi nhận lần thành công mới.
- Kết quả **Blocked**: Ca phụ trên fixture không token: đọc video trước/sau HTTP 200/200; sync HTTP 400; bản ghi cũ còn ở cả hai phản hồi=true. Chưa có ca từ chối từ provider thật; cần tài khoản thử được cấp.
- Mã: EXT-10. Bằng chứng: Nhật ký tóm tắt tại mục này.

## UAT-11 · Lọc báo cáo và xuất Excel

- Persona P3, WBS 3.3.3. SHA f0e477d42fc3. AI kiểm tra, TV2 [điền tên] chờ xác nhận.
- Chuẩn bị: Fixture có hai tài khoản và dữ liệu ở/ngoài khoảng ngày.
- Thao tác: Chọn đúng tài khoản/kỳ; ghi tổng; xuất tệp và đối chiếu các bản ghi.
- Kỳ vọng: Cùng phạm vi lọc và tổng số; dữ liệu ngoài kỳ hoặc ngoài tài khoản không vào tệp.
- Kết quả **Pass**: P3 dùng vai trò admin được phép. Lọc kênh A, 23/11–22/12/2026; UI và XLSX có UAT A recent, 120 lượt xem=true; dữ liệu B/ngoài kỳ vắng trong XLSX=true.
- Mã: —. Bằng chứng: [UAT-11.png](UAT-11.png), [UAT-11-xuat-thu.xlsx](UAT-11-xuat-thu.xlsx).

## UAT-12 · Kết nối TikTok và đọc video

- Persona P3, WBS 3.3.1. SHA f0e477d42fc3. AI kiểm tra, TV3 [điền tên] chờ xác nhận.
- Chuẩn bị: TikTok App thử tương ứng URL callback; tài khoản có video.
- Thao tác: Hoàn tất OAuth, vào Videos, đổi bộ lọc thời gian.
- Kỳ vọng: Kết nối đúng workspace; danh sách từ số liệu được lưu và bộ lọc có hiệu lực.
- Kết quả **Blocked**: Mở giao diện local /workspace/tiktok/videos (HTTP 200); chưa có TikTok App, callback hợp lệ và tài khoản thử đã cấp quyền. Dừng trước cấp quyền bên ngoài; cần nhóm cung cấp điều kiện trên để chạy lại.
- Mã: EXT-12. Bằng chứng: [UAT-12.png](UAT-12.png).

## UAT-13 · Xem trước danh sách Zalo từ Excel

- Persona P2, WBS 3.2.2. SHA f0e477d42fc3. AI kiểm tra, TV1 [điền tên] chờ xác nhận.
- Chuẩn bị: Tệp mẫu có dòng hợp lệ, sai định dạng và trùng; workspace thử.
- Thao tác: Nạp tệp vào màn hình xem trước; kiểm tra số dòng; dừng trước thao tác gửi.
- Kỳ vọng: Phân biệt hợp lệ/lỗi/trùng; chưa ghi nhận hành động gửi khi chỉ xem trước.
- Kết quả **Pass**: P2 dùng tài khoản admin hệ thống thử (vai trò member bị chặn đúng theo source). Nạp XLSX 1 dòng đúng, 1 sai, 1 trùng; có phân loại trùng/hợp lệ=true; POST tạo chiến dịch=0.
- Mã: —. Bằng chứng: [UAT-13.png](UAT-13.png).

## UAT-14 · Đọc kênh và video YouTube

- Persona P3, WBS 3.3.2. SHA f0e477d42fc3. AI kiểm tra, TV2 [điền tên] chờ xác nhận.
- Chuẩn bị: Google OAuth test và kênh thử có video.
- Thao tác: Liên kết kênh; mở thư viện video; đổi tài khoản thử.
- Kỳ vọng: Hiện video đúng kênh; đổi tài khoản không lẫn dữ liệu, lỗi OAuth có hướng xử lý.
- Kết quả **Blocked**: Mở giao diện local /workspace/youtube/connections (HTTP 200); chưa có Google OAuth test, kênh thử và quyền phù hợp. Dừng trước cấp quyền bên ngoài; cần nhóm cung cấp điều kiện trên để chạy lại.
- Mã: EXT-14. Bằng chứng: [UAT-14.png](UAT-14.png).

## UAT-15 · Điều hướng từ thông báo

- Persona P2, WBS 3.3.4. SHA f0e477d42fc3. AI kiểm tra, TV3 [điền tên] chờ xác nhận.
- Chuẩn bị: Hai thông báo mẫu, có một đích không còn quyền.
- Thao tác: Mở thông báo hợp lệ; thử mở đích không còn quyền.
- Kỳ vọng: Đích hợp lệ được mở đúng và cập nhật trạng thái; đích bị giới hạn báo phù hợp.
- Kết quả **Fail**: Thông báo hợp lệ mở inbox A=true; đánh dấu đọc=true; không hiện nội dung B=true; có giải thích đích giới hạn=false.
- Mã: UAT-F15. Bằng chứng: [UAT-15.png](UAT-15.png).

## UAT-16 · Báo cáo khi không có dữ liệu

- Persona P3, WBS 3.3.3. SHA f0e477d42fc3. AI kiểm tra, TV1 [điền tên] chờ xác nhận.
- Chuẩn bị: Workspace thử không có chỉ số trong kỳ.
- Thao tác: Đổi kỳ sang khoảng trống; kiểm tra bảng và xuất báo cáo theo UI.
- Kỳ vọng: Trạng thái rỗng rõ ràng; không có số liệu cũ hoặc dữ liệu bịa khi đổi lọc.
- Kết quả **Pass**: Đặt khoảng 01–04/01/2025, đúng bộ lọc=true; UI rỗng=true; file xuất không còn bản ghi cũ=true.
- Mã: —. Bằng chứng: [UAT-16.png](UAT-16.png).

## UAT-17 · Electron kết nối lại máy chủ

- Persona P4, WBS 3.3.5. SHA f0e477d42fc3. AI kiểm tra, TV2 [điền tên] chờ xác nhận.
- Chuẩn bị: Bản desktop test, hai địa chỉ hợp lệ/không sẵn sàng.
- Thao tác: Chọn máy chủ không khả dụng; quan sát; chuyển sang máy chủ test đang hoạt động.
- Kỳ vọng: Thông báo kết nối lại có thao tác khôi phục; máy chủ hợp lệ mở đúng workspace Web.
- Kết quả **Pass**: Electron thật: máy chủ giả lập HTTP 500 hiện màn hình offline và nút thử lại. Chuyển về http://localhost:3030, màn hình đăng nhập Martech100 thật hiển thị. HTTP 500 là fixture lỗi cục bộ.
- Mã: —. Bằng chứng: [UAT-17-offline.png](UAT-17-offline.png), [UAT-17-demo.png](UAT-17-demo.png).

## UAT-18 · Kiểm tra demo MySQL 8

- Persona P4, WBS 4.2.1. SHA f0e477d42fc3. AI kiểm tra, TV3 [điền tên] chờ xác nhận.
- Chuẩn bị: Compose cô lập sẵn sàng, tài khoản demo được tạo.
- Thao tác: Chạy smoke-demo.mjs trong container; xác nhận workspace hiện trong phản hồi.
- Kỳ vọng: Bốn yêu cầu HTTP 200, có access token và QLDAPM Demo.
- Kết quả **Pass**: Sau smoke tự động, AI kiểm lại readiness HTTP 200, /login 200, phiên hợp lệ, workspace 200 có QLDAPM Demo trên Docker/MySQL.
- Mã: —. Bằng chứng: Nhật ký tóm tắt tại mục này.

## UAT-19 · Kiểm soát dữ liệu và nhật ký demo

- Persona P4, WBS 4.1.2. SHA f0e477d42fc3. AI kiểm tra, TV1 [điền tên] chờ xác nhận.
- Chuẩn bị: Tài khoản UAT, log đã lọc thông tin nhạy cảm.
- Thao tác: Chạy luồng lỗi theo kịch bản thử an toàn; kiểm log và tệp bằng chứng trước khi lưu.
- Kỳ vọng: Có mã lỗi đọc được và đủ dấu vết; tệp bằng chứng không chứa token hoặc danh tính thật.
- Kết quả **Pass**: Luồng thử lỗi: đăng nhập sai HTTP 401, không phiên HTTP 401, trường bí mật trong phản hồi=false. Đã kiểm 525 dòng log local trong khoảng chạy; không thấy mật khẩu demo, chuỗi thử hoặc header Bearer dạng thô trong mẫu. Có log xung đột tùy chọn D-04 để truy vết.
- Mã: —. Bằng chứng: Nhật ký tóm tắt tại mục này.

## UAT-20 · Diễn tập rollback ứng dụng

- Persona P4, WBS 4.2.2. SHA f0e477d42fc3. AI kiểm tra, TV2 [điền tên] chờ xác nhận.
- Chuẩn bị: Staging, image tốt trước đó và DB tương thích đã kiểm tra.
- Thao tác: Ghi thời điểm; chuyển về image tốt; chạy readiness, login, workspace; ghi thời lượng.
- Kỳ vọng: Hoàn thành mục tiêu 8 phút, tối đa 10 phút; smoke đạt và kết quả đo được đính kèm.
- Kết quả **Blocked**: Đo dừng/khởi động lại cùng image; đã quan sát gián đoạn và giữ MySQL chạy liên tục: 8,09 giây tới khi smoke 4/4 HTTP 200. Đây là khôi phục cùng phiên bản. Chưa có digest release trước để diễn tập rollback khác phiên bản; cần bộ release cũ và bằng chứng schema tương thích.
- Mã: ENV-UAT-20. Bằng chứng: Nhật ký tóm tắt tại mục này.
