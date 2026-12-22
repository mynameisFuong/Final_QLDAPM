---
title: Hướng dẫn sử dụng hệ thống Martech100
version: 2.0
date: 2026-12-21
theme: Light Mode
framework: Diátaxis (Tutorial + How-to Guides + Reference)
---

# Hướng dẫn sử dụng hệ thống Martech100

## PHẦN I — Bắt đầu nhanh (Tutorial)

## Chương 1: Giới thiệu & Làm quen giao diện [Tutorial]

**Martech100** là nền tảng quản trị truyền thông và chăm sóc khách hàng đa kênh hợp nhất. Thay vì mở nhiều trình duyệt và ứng dụng rời rạc, đội ngũ Marketing và CSKH có thể theo dõi báo cáo, quản lý nội dung và phản hồi tin nhắn từ **Facebook**, **Zalo**, **TikTok** và **YouTube** trên cùng một hệ thống duy nhất.

### 1.1. Các đối tượng sử dụng chính

| Nhóm người dùng | Nhu cầu sử dụng trọng tâm | Phân hệ thường dùng |
| :--- | :--- | :--- |
| **Nhân viên CSKH** | Tiếp nhận, lọc và trả lời nhanh tin nhắn khách hàng theo thời gian thực | `All Channels → Hộp thư hợp nhất`, `Facebook → Tin nhắn`, `Zalo → Tin nhắn` |
| **Nhân viên Marketing / Content** | Soạn bài, đăng đa kênh, quản lý kho video và theo dõi hiệu suất nội dung | `All Channels → Bài viết đa kênh`, `Facebook → Bài viết`, `TikTok`, `YouTube` |
| **Quản trị viên (Admin)** | Kết nối kênh, quản lý tổ chức, cấp quyền tài khoản, cấu hình Webhook & chiến dịch gửi hàng loạt | `Kết nối kênh`, `Cài đặt → Tổ chức`, `Quản lý người dùng`, `App` |

### 1.2. Đăng nhập vào hệ thống

1. Mở trình duyệt (khuyến nghị Google Chrome hoặc Microsoft Edge bản mới) và truy cập địa chỉ hệ thống Martech100 do quản trị viên cung cấp (môi trường cục bộ: `http://127.0.0.1:3031/login`).
2. Nhập **Tên đăng nhập** và **Mật khẩu** vào biểu mẫu bên phải màn hình. Nhấn biểu tượng con mắt để kiểm tra lại mật khẩu nếu cần.
3. Tích chọn **Ghi nhớ đăng nhập** nếu bạn dùng máy tính cá nhân để giữ phiên đăng nhập ổn định.
4. Nhấn nút **Đăng nhập →** để vào Trung tâm điều khiển nền tảng.

![Hình 1 — Màn hình đăng nhập Martech100 (chế độ Sáng)](images/01-login.png)

> **Lưu ý:** Nếu quên mật khẩu, nhấn liên kết **Quên mật khẩu?** ở ngay trên nút Đăng nhập hoặc liên hệ quản trị viên tổ chức. Người dùng chưa có tài khoản có thể nhấn **Đăng ký ngay** (tùy cấu hình cho phép của hệ thống).

### 1.3. Tổng quan Trung tâm nền tảng (Platform Hub)

Sau khi đăng nhập thành công, hệ thống đưa bạn đến **Trung tâm nền tảng** (`/platforms`). Đây là màn hình điều phối trung tâm của Martech100 với không gian 3D tương tác thể hiện trạng thái của từng kênh marketing.

![Hình 2 — Trung tâm nền tảng 3D (Platform Hub) và thanh điều hướng Control Center](images/02-platforms-hub.png)

Giao diện gồm **3 khu vực chính**:

- **Thanh điều hướng bên trái (Control Center Sidebar):** Gồm các nhóm **ĐIỀU HÀNH** (`Nền tảng`, `Kết nối kênh`, `Thông báo`, `App`), nhóm **HỆ THỐNG** (`Cài đặt`, cùng `Quản lý người dùng` nếu bạn là Quản trị viên), nút chuyển **Giao diện tối/sáng** và thẻ tài khoản ở chân trang để mở `/account` hoặc **Đăng xuất**.
- **Không gian 3D ở giữa:** Hiển thị thẻ nổi cho từng nền tảng (**Facebook**, **Zalo**, **TikTok**, **YouTube**, **Website** đang đánh dấu *Sắp ra mắt*) và thẻ nổi bật **All Channels** phía dưới. Nhấn trực tiếp vào thẻ nền tảng để đi vào Workspace tương ứng.
- **Cột thông tin bên phải:** Tóm tắt nhanh **Tổng quan hệ thống** (`Tổng kênh kết nối`, `Tổng bài viết`, `Tổng tin nhắn`, `Tổng bình luận`) và danh sách **Hoạt động gần đây** (nhấn **Xem tất cả →** để mở trang Thông báo).

> **Mẹo:** Martech100 sử dụng cấu trúc **menu xổ dọc (accordion)** giống cây thư mục. Mục nào có mũi tên nhỏ bên phải đều có các mục con trực thuộc; hãy nhấn vào mục cha để mở hoặc thu gọn.

### 1.4. Quy tắc điều hướng & quay về nhanh

- **Quay về Trang chủ / Control Center:** Ở bất kỳ Workspace nào, chỉ cần nhấn vào **logo Martech100** ở góc trên bên trái sidebar để quay về màn hình `/platforms`. Hệ thống không còn nút *"Về Control Center"* riêng biệt để giao diện gọn gàng hơn.
- **Chuyển nhanh giữa các kênh:** Nhấn vào thẻ chuyển kênh (`Facebook Workspace`, `Zalo Workspace`, `All Channels`…) ngay dưới logo Martech100 ở đầu sidebar để nhảy thẳng sang Workspace của nền tảng khác.
- **Thu gọn sidebar:** Nhấn nút `«` cạnh logo Martech100 khi cần mở rộng không gian xem báo cáo hoặc bảng dữ liệu trên màn hình laptop (1280px – 1440px).
- **Tìm kiếm toàn cục:** Nhấn ô tìm kiếm trên header hoặc tổ hợp phím **`Ctrl + K`** (`Cmd + K` trên macOS) để tìm nhanh trang, bài viết, fanpage hoặc video.

---

## Chương 2: Thiết lập kết nối kênh ban đầu [How-to]

Trước khi xem số liệu hoặc nhận tin nhắn trong các Workspace, bạn cần liên kết ít nhất một tài khoản mạng xã hội. Tất cả thao tác kết nối được gom về một đầu mối duy nhất là mục **Kết nối kênh** ở sidebar Control Center.

### 2.1. Tổng quan trang Kết nối kênh

1. Tại sidebar Control Center, nhấn **Kết nối kênh** để mở danh sách con (`Tổng quan kết nối`, `Zalo`, `Facebook`, `TikTok`, `YouTube`).
2. Chọn **Tổng quan kết nối** (`/platforms/connections?platform=all`) để xem sức khỏe toàn bộ tài khoản đã liên kết.
3. Sử dụng **4 thẻ KPI** ở trên cùng (`Tổng kết nối`, `Đang hoạt động`, `Cần xử lý`, `Theo dõi & khác`) để phát hiện sớm kênh bị hết hạn token hoặc lỗi đồng bộ.
4. Dùng thanh lọc theo biểu tượng nền tảng, ô **`Tìm tài khoản...`** và nút **Tải lại** để tra cứu nhanh khi tổ chức có nhiều kênh.

![Hình 3 — Trang Tổng quan kết nối kênh với bộ lọc biểu tượng nền tảng và 4 thẻ thiết lập nhanh](images/03-connections-overview.png)

> **Lưu ý:** Nếu hệ thống hiển thị cảnh báo màu vàng như *“Chưa tải được kết nối từ TikTok”*, điều đó thường do tài khoản hiện tại chưa được cấp quyền truy cập API của nền tảng đó hoặc dịch vụ kết nối tạm thời chưa cấu hình. Các kênh còn lại vẫn hoạt động bình thường.

### 2.2. Kết nối tài khoản Zalo

1. Trên sidebar, chọn **Kết nối kênh → Zalo** (hoặc nhấn thẻ **Thiết lập Zalo** trên trang Tổng quan kết nối).
2. Màn hình quản lý Zalo hiển thị thanh điều hướng nhanh gồm nút quay lại, nhãn *Đang quản lý Zalo* và 4 nút biểu tượng chuyển kênh gọn ở góc phải (`Zalo`, `Facebook`, `TikTok`, `YouTube`).
3. Chọn phương thức kết nối phù hợp: **Đăng nhập bằng mã QR (nick cá nhân)** để đồng bộ hội thoại và danh bạ CSKH, hoặc **Zalo OA / OAuth** nếu tổ chức dùng Official Account.
4. Nhấn nút tạo phiên kết nối, mở ứng dụng Zalo trên điện thoại quét mã QR (hoặc xác nhận OAuth), chờ hệ thống báo trạng thái **Đang hoạt động**.

![Hình 4 — Giao diện quản lý và thiết lập kết nối Zalo](images/04-connections-zalo.png)

> **Quản trị viên:** Trên môi trường nội bộ/demo khi biến `ZALO_PERSONAL_CONNECTOR_ENABLED=false`, tính năng tạo phiên quét QR nick cá nhân sẽ tạm tắt và hệ thống hiển thị hướng dẫn tương ứng.

### 2.3. Kết nối tài khoản Facebook & Fanpage

1. Mở **Kết nối kênh → Facebook** (`/platforms/connections?platform=facebook&manage=facebook`).
2. Nhấn nút kết nối Facebook OAuth để chuyển sang màn hình cấp quyền của Meta.
3. Chọn các **Fanpage** mà bạn muốn Martech100 quản lý và giữ nguyên các quyền đọc bài viết, bình luận và tin nhắn.
4. Sau khi quay lại Martech100, kiểm tra danh sách Fanpage đã xuất hiện trong bảng kết nối; nếu cần cấp lại token cho từng trang, truy cập `Facebook Workspace → Fanpage → Token Fanpage`.

![Hình 5 — Giao diện quản lý và thiết lập kết nối Facebook](images/05-connections-facebook.png)

### 2.4. Kết nối tài khoản TikTok

1. Mở **Kết nối kênh → TikTok** (`/platforms/connections?platform=tiktok&manage=tiktok`).
2. Chọn phương thức tích hợp phù hợp với mục tiêu công việc:
   - **TikTok OAuth:** Dành cho kênh chính chủ muốn đồng bộ số liệu chuyên sâu và đăng video trực tiếp.
   - **msToken / Theo dõi kênh công khai:** Dành cho nhu cầu theo dõi chỉ số hiển thị công khai và đối chiếu đối thủ.
3. Nhấn xác nhận kết nối và kiểm tra trạng thái quyền truy cập.

![Hình 6 — Giao diện quản lý và thiết lập kết nối TikTok](images/06-connections-tiktok.png)

### 2.5. Kết nối kênh YouTube

1. Mở **Kết nối kênh → YouTube** (`/platforms/connections?platform=youtube&manage=youtube`).
2. Chọn **Kết nối Google OAuth** để cấp quyền lấy số liệu YouTube Analytics (giờ xem, lượt thích/không thích, đăng ký tăng ròng) và tải video lên kênh.
3. Ngoài ra, bạn có thể thêm kênh theo dạng **Theo dõi kênh công khai** để so sánh tăng trưởng cơ bản.
4. Nếu cần xem hướng dẫn từng bước tạo và cấu hình Google Cloud OAuth, mở `YouTube Workspace → Hướng dẫn kết nối` (xem **Chương 7.4**).

![Hình 7 — Giao diện quản lý và thiết lập kết nối YouTube](images/07-connections-youtube.png)

---

## PHẦN II — Hướng dẫn sử dụng theo phân hệ (How-to Guides)

## Chương 3: Không gian làm việc All Channels (Đa kênh) [How-to]

**All Channels** (`/omnichannel`) là nơi tổng hợp tin nhắn, nội dung và báo cáo từ tất cả các nền tảng đã kết nối, giúp bạn không phải nhảy qua lại giữa từng Workspace riêng lẻ. Menu sidebar gồm 3 mục chính: **Hộp thư hợp nhất**, **Bài viết đa kênh** (có 2 mục con: *Quản lý nội dung*, *Đăng đa kênh*) và **Báo cáo đa kênh**.

### 3.1. Xử lý tin nhắn tại Hộp thư hợp nhất

1. Từ Trung tâm nền tảng, nhấn thẻ **All Channels** (hoặc chuyển kênh sang `All Channels Workspace`).
2. Tại **Hộp thư hợp nhất** (`/omnichannel`), quan sát **3 chỉ số nhanh** ở góc phải header: `Hội thoại`, `Chưa đọc`, `Chờ phản hồi`.
3. Ở cột danh sách bên trái, dùng ô **`Tìm khách hàng, Fanpage, nick Zalo`**, nút lọc nâng cao hoặc chọn nguồn kênh (**`Tất cả`**, **`Facebook`**, **`Zalo`**).
4. Lọc theo trạng thái hội thoại bằng các tab: **`Tất cả`**, **`Chưa đọc`**, **`Chưa trả lời`**, **`Quan trọng`**.
5. Nhấn vào một hội thoại bất kỳ để mở khung chat ở bên phải — giao diện được thiết kế quen thuộc như Zalo/Messenger để đội ngũ CSKH thao tác tự nhiên ngay từ lần đầu.

![Hình 8 — Giao diện Hộp thư đa kênh hợp nhất Facebook & Zalo](images/08-omnichannel-inbox.png)

> **Mẹo:** Khi số lượng hội thoại chưa có dữ liệu, nhấn thẳng vào **Kết nối kênh** ở control center để liên kết Fanpage hoặc tài khoản Zalo đầu tiên; tin nhắn mới sẽ tự động đổ về màn hình này.

### 3.2. Quản lý nội dung đa kênh

1. Trên sidebar `All Channels`, mở **Bài viết đa kênh → Quản lý nội dung** (`/omnichannel/posts`).
2. Màn hình tập trung toàn bộ các bài viết, video và bản nháp đang quản lý trên nhiều nền tảng tại một bảng điều khiển thống nhất.
3. Sử dụng bộ lọc nền tảng và ô tìm kiếm để kiểm tra lịch sử đăng, trạng thái phát hành (đã đăng, lỗi, nháp) và xem nhanh liên kết bài gốc.

![Hình 9 — Màn hình quản lý danh sách Bài viết đa kênh](images/09-omnichannel-posts.png)

### 3.3. Soạn và đăng bài đồng loạt đa kênh

1. Từ sidebar `All Channels`, chọn **Bài viết đa kênh → Đăng đa kênh** (`/omnichannel/posts?tab=compose`).
2. Chọn các kênh đích muốn xuất bản (Facebook Fanpage, TikTok, YouTube…).
3. Nhập nội dung bài viết, tiêu đề (nếu đăng video), hashtag và đính kèm tệp hình ảnh/video.
4. Kiểm tra phần xem trước hiển thị tương thích với từng nền tảng trước khi nhấn nút đăng bài hoặc lưu nháp.

![Hình 10 — Trình soạn thảo Đăng đa kênh trên All Channels](images/10-omnichannel-compose.png)

> **Lưu ý:** Mỗi nền tảng có giới hạn ký tự và định dạng tệp riêng (ví dụ TikTok/YouTube ưu tiên video MP4, Facebook hỗ trợ cả ảnh/link/văn bản). Hệ thống sẽ thông báo nếu tệp đính kèm chưa đạt yêu cầu của một kênh đã chọn.

### 3.4. Xem và xuất Báo cáo đa kênh

1. Chọn **Báo cáo đa kênh** (`/omnichannel/reports`) trên sidebar `All Channels`.
2. Chọn phạm vi kênh bằng thanh nút **`Tất cả nền tảng`**, **`Facebook`**, **`Zalo`**, **`TikTok`**, **`YouTube`** và chọn khoảng thời gian (**`7 ngày`**, **`28 ngày`**, **`90 ngày`**, **`Tất cả`**).
3. Theo dõi 4 chỉ số tổng hợp chính: **Tiếp cận / Lượt xem**, **Tổng tương tác**, **Hội thoại CSKH** và **Kênh đang kết nối**, cùng biểu đồ *Xu hướng hoạt động theo ngày* và *So sánh hiệu quả theo nền tảng*.
4. Nhấn **Làm mới** để lấy dữ liệu mới nhất hoặc nhấn **Xuất CSV** để tải báo cáo phục vụ tổng hợp định kỳ.

![Hình 11 — Trang Báo cáo đa kênh tổng hợp và nút Xuất CSV](images/11-omnichannel-reports.png)

---

## Chương 4: Facebook Workspace [How-to]

**Facebook Workspace** (`/workspace/facebook`) được thiết kế để quản trị toàn diện hệ thống Fanpage: từ tổng quan hiệu suất, danh sách trang, phản hồi tin nhắn khách hàng đến quản lý và đăng bài hàng loạt. Tất cả các trang con đều dùng chung chuẩn breadcrumb **`Martech100 > Facebook > [Tên trang]`**.

Menu sidebar Facebook gồm:
- **Tổng quan** (`/workspace/facebook`)
- **Fanpage** → *Danh sách Fanpage*, *Hiệu suất Fanpage*, *Token Fanpage*
- **Tin nhắn** (`/workspace/facebook/inbox`)
- **Bài viết** → *Danh sách bài viết*, *Hiệu suất bài viết*, *Gửi bài hàng loạt*

### 4.1. Theo dõi Tổng quan Marketing

1. Mở **Facebook Workspace → Tổng quan** (`/workspace/facebook`).
2. Chọn khoảng thời gian ở nút dropdown phía trên bên phải (ví dụ: **`7 ngày qua`**).
3. Quan sát **5 thẻ KPI** có biểu đồ mini (sparkline) đi kèm: `Tổng Fanpage`, `Bài viết`, `Bình luận`, `Chia sẻ` và `Tin nhắn`.
4. Xem biểu đồ **Xu hướng hoạt động**, thẻ **Phân bổ theo danh mục**, danh sách **Hoạt động Fanpage gần đây** và bảng **Top Fanpage hoạt động nhiều nhất** (chuyển đổi giữa 4 tab: *Bài viết*, *Bình luận*, *Chia sẻ*, *Tin nhắn*).
5. Nhấn nút **Xuất báo cáo** ở góc trên phải khi cần lưu file số liệu.

![Hình 12 — Trang Tổng quan Marketing trong Facebook Workspace](images/12-facebook-overview.png)

### 4.2. Quản lý Fanpage, hiệu suất và token

1. Chọn **Fanpage → Danh sách Fanpage** (`/workspace/facebook/pages`).
2. Theo dõi **6 thẻ KPI** bố trí cân đối 3 cột × 2 hàng (`Tổng Fanpage`, `Đang kết nối`, `Cần kiểm tra`, `Tổng bài viết`, `Bài viết hôm nay`, `Bài viết 7 ngày qua`).
3. Sử dụng thanh công cụ phía trên bảng để tìm theo tên/ID, lọc **Trạng thái**, lọc **Danh mục**, sắp xếp **Tên A → Z** hoặc chuyển đổi giữa chế độ xem **Lưới** và **Danh sách**.
4. Nhấn **Tải lại dữ liệu** để đồng bộ mới nhất từ Facebook Graph API, hoặc nhấn **Xuất Excel** để lưu danh sách Fanpage.
5. Để xem báo cáo chi tiết từng trang hoặc xử lý lỗi hết hạn quyền, mở hai mục con tương ứng trên sidebar là **Hiệu suất Fanpage** (`/workspace/facebook/pages/performance`) và **Token Fanpage** (`/workspace/facebook/pages/tokens`).

![Hình 13 — Trang Quản lý Fanpage với lưới 6 thẻ KPI và bộ lọc trạng thái](images/13-facebook-pages.png)

### 4.3. Nhắn tin khách hàng (Facebook Inbox)

1. Mở mục **Tin nhắn** (`/workspace/facebook/inbox`) từ sidebar Facebook. (Đường dẫn `/workspace/facebook/messages` cũng tự động chuyển hướng về trang này.)
2. Lọc hội thoại theo Fanpage, trạng thái *Chưa đọc / Chờ trả lời* hoặc tìm tên khách hàng.
3. Chọn một cuộc trò chuyện để xem lịch sử tin nhắn và gửi phản hồi ngay trên khung chat hai cột.

![Hình 14 — Giao diện Tin nhắn Facebook Workspace](images/14-facebook-inbox.png)

### 4.4. Quản lý và phân tích bài viết

1. Chọn **Bài viết → Danh sách bài viết** (`/workspace/facebook/posts`).
2. Quan sát các thẻ KPI tổng hợp bài viết (được bố trí flexbox rõ ràng, không đè chữ lên biểu đồ mini).
3. Chuyển đổi nhanh loại bài viết bằng thanh tab (**`Tất cả`**, **`Ảnh`**, **`Video`**, **`Link`**, **`Văn bản`**).
4. Thu hẹp danh sách bằng thanh tìm kiếm, dropdown chọn **Fanpage**, nút **Bộ lọc**, sắp xếp **Mới nhất** và nút vuông **Reset (`↺`)** khi muốn xóa nhanh bộ lọc.
5. Để phân tích chỉ số tương tác chuyên sâu của từng bài, chọn mục con **Hiệu suất bài viết** (`/workspace/facebook/posts/performance`).

![Hình 15 — Trang Quản lý bài viết Facebook với thanh tab loại bài và bộ lọc gọn gàng](images/15-facebook-posts.png)

### 4.5. Gửi bài hàng loạt lên nhiều Fanpage

1. Mở **Bài viết → Gửi bài hàng loạt** (`/workspace/facebook/bulk-post`).
2. Thực hiện theo đúng **2 bước được đánh số** trên màn hình:
   - **Bước 1 — Nội dung bài viết:** Soạn văn bản, gắn đường dẫn hoặc tải hình ảnh/video đính kèm.
   - **Bước 2 — Fanpage nhận bài:** Tích chọn một hoặc nhiều Fanpage trong danh sách (theo dõi số lượng *(X đã chọn)* ngay trên tiêu đề).
3. Kiểm tra lại nội dung và nhấn nút phát hành để hệ thống đăng đồng loạt.

![Hình 16 — Trang Gửi bài hàng loạt 2 bước trên Facebook Workspace](images/16-facebook-bulk-post.png)

---

## Chương 5: Zalo Workspace [How-to]

**Zalo Workspace** (`/workspace/zalo`) phục vụ chăm sóc khách hàng 1-1, quản lý danh bạ bạn bè/khách hàng và gửi chiến dịch tin nhắn hàng loạt. Menu sidebar gồm: **Tổng quan**, **Tin nhắn**, **Gửi tin nhắn hàng loạt** (*Tạo chiến dịch*, *Lịch sử chiến dịch*), **Danh bạ** (*Bạn bè Zalo*, *Khách hàng Zalo*) và **Báo cáo**.

### 5.1. Theo dõi Tổng quan Zalo

1. Mở **Zalo Workspace → Tổng quan** (`/workspace/zalo/overview`).
2. Chọn kỳ báo cáo (**Ngày**, **Tuần**, **Tháng** hoặc **Tùy chỉnh** khoảng ngày cụ thể).
3. Kiểm tra nhanh các hội thoại đang chờ phản hồi, xu hướng tin nhắn và hoạt động mới nhất của các nick Zalo trong tổ chức.

![Hình 17 — Màn hình Tổng quan Zalo Workspace](images/17-zalo-overview.png)

### 5.2. Phản hồi tin nhắn khách hàng (Zalo Inbox)

1. Chọn mục **Tin nhắn** (`/workspace/zalo`) trên sidebar Zalo.
2. Khi đã liên kết tài khoản Zalo, màn hình mở giao diện chat quen thuộc gồm danh sách hội thoại bên trái, khung trò chuyện chính ở giữa và thông tin nhanh người nhận.
3. Nếu chưa kết nối tài khoản, màn hình hiển thị nút tắt **Kết nối Zalo** để bạn nhảy trực tiếp sang trang thiết lập.

![Hình 18 — Màn hình Tin nhắn Zalo Workspace](images/18-zalo-inbox.png)

### 5.3. Gửi tin nhắn hàng loạt (Tạo & theo dõi chiến dịch)

1. Mở **Gửi tin nhắn hàng loạt → Tạo chiến dịch** (`/workspace/zalo/bulk-messaging`).
2. Chọn tài khoản Zalo gửi, nạp danh sách người nhận, soạn mẫu nội dung và đặt cấu hình giãn cách an toàn trước khi khởi chạy chiến dịch.
3. Sau khi gửi, mở mục con **Lịch sử chiến dịch** (`/workspace/zalo/bulk-messaging/history`) để theo dõi tiến độ, tỷ lệ thành công và các tin bị lỗi.

![Hình 19 — Màn hình Gửi tin nhắn hàng loạt Zalo (hiển thị trạng thái phân quyền với tài khoản member)](images/19-zalo-bulk.png)

> **Quản trị viên:** Chức năng **Gửi tin nhắn hàng loạt** hiện được bảo vệ theo phân quyền hệ thống. Tài khoản vai trò `member` sẽ thấy thông báo *“Chức năng này hiện dành cho quản trị viên theo phân quyền hệ thống.”* — liên hệ Admin nếu bạn cần cấp quyền chạy chiến dịch. Ngoài ra, trên môi trường triển khai nội bộ, cần bật `ZALO_BULK_WORKER_ENABLED=true` để worker xử lý hàng đợi.

### 5.4. Quản lý Danh bạ (Bạn bè & Khách hàng)

1. Trên sidebar Zalo, chọn **Danh bạ → Bạn bè Zalo** (`/workspace/zalo/contacts`) để xem và đồng bộ danh sách bạn bè từ tài khoản Zalo cá nhân.
2. Chọn **Danh bạ → Khách hàng Zalo** (`/workspace/zalo/customers`) để quản lý tập khách hàng phục vụ phân loại, gắn nhãn và chăm sóc định kỳ.

![Hình 20 — Trang Danh bạ Zalo](images/20-zalo-contacts.png)

### 5.5. Phân tích chi tiết tại Dashboard Zalo (Báo cáo)

1. Chọn mục **Báo cáo** (`/workspace/zalo/dashboard`) ở cuối sidebar Zalo.
2. Sử dụng bộ lọc thời gian và tài khoản Zalo để theo dõi hiệu suất phản hồi, khối lượng tin nhắn theo nhân viên và xu hướng hội thoại của tổ chức.

![Hình 21 — Trang Dashboard / Báo cáo Zalo chuyên sâu](images/21-zalo-dashboard.png)

---

## Chương 6: TikTok Workspace [How-to]

**TikTok Workspace** (`/workspace/tiktok`) giúp đội ngũ sáng tạo nội dung theo dõi hiệu suất video, so sánh nhiều kênh TikTok và xuất bản video trực tiếp. Menu sidebar được tổ chức gọn trong 2 nhóm xổ dọc: **Báo cáo** (*Tổng quan*, *So sánh kênh*) và **Video** (*Thư viện video*, *Đăng video*, *Bình luận*).

### 6.1. Báo cáo hiệu suất & So sánh kênh TikTok

1. Mở **TikTok Workspace → Báo cáo → Tổng quan** (`/workspace/tiktok/reports`).
2. Lọc theo từng kênh hoặc **`Tất cả kênh`**, sau đó chọn mốc thời gian (ví dụ **`30 ngày`**).
3. Theo dõi **5 thẻ chỉ số chính**: `Lượt xem`, `Tương tác`, `Follower`, `Video trong kỳ` và `Tỉ lệ tương tác (ER%)`.
4. Xem biểu đồ **Xu hướng theo ngày đăng** (có 4 tab: *Lượt xem*, *Tương tác*, *Bình luận*, *Video trong kỳ*) và bảng **Phân bổ tương tác**.
5. Nhấn **Đồng bộ** để làm mới số liệu hoặc **Xuất Excel** để lưu báo cáo. Để đối chiếu tăng trưởng giữa nhiều tài khoản TikTok, chuyển sang mục con **So sánh kênh** (`/workspace/tiktok/growth`).

![Hình 22 — Trang Báo cáo TikTok với 5 chỉ số KPI và biểu đồ phân bổ](images/22-tiktok-reports.png)

> **Lưu ý:** Nếu xuất hiện thanh báo lỗi **`Forbidden`** màu đỏ nhạt ngay dưới bộ lọc (như minh họa trên tài khoản demo vai trò `member`), tài khoản của bạn chưa được Admin cấp quyền xem API TikTok của tổ chức. Hãy kiểm tra lại phân quyền hoặc kết nối OAuth.

### 6.2. Quản lý thư viện video & bình luận

1. Chọn **Video → Thư viện video** (`/workspace/tiktok/videos`) để xem toàn bộ video đã đồng bộ kèm lượt xem, lượt thích và ngày đăng.
2. Nhấn vào từng video để xem chi tiết hoặc truy cập mục con **Bình luận** (`/workspace/tiktok/comments`) để quản lý phản hồi người xem tập trung.

![Hình 23 — Màn hình Thư viện Video TikTok](images/23-tiktok-videos.png)

### 6.3. Đăng video lên TikTok

1. Chọn **Video → Đăng video** (`/workspace/tiktok/posts`).
2. Chọn tài khoản TikTok đích, tải tệp video định dạng chuẩn (ưu tiên `.mp4` dọc `9:16`).
3. Nhập mô tả (caption), hashtag và thiết lập quyền riêng tư / tương tác theo yêu cầu chiến dịch.
4. Rà soát lại thông tin và nhấn phát hành video.

![Hình 24 — Màn hình Đăng video TikTok](images/24-tiktok-posts.png)

---

## Chương 7: YouTube Workspace [How-to]

**YouTube Workspace** (`/workspace/youtube`) gom toàn bộ công cụ quản lý kênh video dài và Shorts vào 3 nhóm menu rõ ràng: **Báo cáo** (*Tổng quan*, *So sánh kênh*), **Video** (*Thư viện video*, *Đăng video*, *Bình luận*) và **Hướng dẫn kết nối**.

### 7.1. Báo cáo YouTube Analytics & So sánh kênh

1. Mở **YouTube Workspace → Báo cáo → Tổng quan** (`/workspace/youtube`).
2. Chọn kênh cần xem và khoảng thời gian (ví dụ **`30 ngày qua`**).
3. Theo dõi **6 thẻ KPI**: `Lượt xem`, `Giờ xem`, `Tương tác`, `Không thích`, `Đăng ký tăng ròng` và `Video trong kỳ`.
4. Phân tích biểu đồ **Xu hướng theo ngày** (*Lượt xem*, *Giờ xem*, *Đăng ký tăng ròng*) và khung **Phân bổ tương tác** (*Thích*, *Không thích*, *Bình luận*).
5. Nhấn **Đồng bộ** hoặc **Xuất Excel** khi cần. Nếu chưa liên kết Google OAuth, bạn sẽ thấy thanh nhắc màu xanh kèm nút **Quản lý tài khoản →**.

![Hình 25 — Trang Báo cáo YouTube Analytics](images/25-youtube-reports.png)

> **Mẹo:** Dùng mục con **So sánh kênh** (`/workspace/youtube/growth`) khi tổ chức vận hành từ 2 kênh YouTube trở lên để so sánh nhanh tốc độ tăng trưởng lượt xem và subscriber.

### 7.2. Thư viện video & quản lý bình luận

1. Mở **Video → Thư viện video** (`/workspace/youtube/videos`) để duyệt danh sách video, trạng thái công khai và chỉ số chính của từng video.
2. Để đọc và quản lý bình luận của khán giả, chọn mục con **Bình luận** (`/workspace/youtube/comments`).

![Hình 26 — Màn hình Thư viện video YouTube](images/26-youtube-videos.png)

### 7.3. Đăng video lên YouTube

1. Chọn **Video → Đăng video** (`/workspace/youtube/upload`).
2. Chọn kênh YouTube đích, tải tệp video lên và điền đầy đủ **Tiêu đề**, **Mô tả**, **Thẻ từ khóa (Tags)**, chế độ hiển thị (*Công khai / Không công khai / Riêng tư*).
3. Kiểm tra lại cấu hình trước khi nhấn tải lên YouTube.

![Hình 27 — Màn hình Đăng video YouTube](images/27-youtube-upload.png)

### 7.4. Hướng dẫn kết nối từng bước

Khi cần tự thiết lập Google OAuth hoặc xử lý lỗi quyền YouTube Data API / Analytics API, mở mục **Hướng dẫn kết nối** (`/workspace/youtube/guide`) ở cuối sidebar YouTube. Trang này chia nhỏ quy trình thành từng bước có nút **Bước trước / Bước tiếp** rất dễ theo dõi cho người mới.

![Hình 28 — Màn hình Hướng dẫn kết nối và sử dụng YouTube](images/28-youtube-guide.png)

---

## Chương 8: Tài khoản, Cài đặt & Giao diện [How-to]

Các thiết lập dùng chung cho toàn hệ thống nằm ở **Control Center Sidebar** (quay về bằng cách nhấn logo **Martech100**).

### 8.1. Xem thông tin Tài khoản cá nhân

1. Tại chân sidebar Control Center, nhấn vào **thẻ tài khoản** (hiển thị chữ cái đầu tên, tên đăng nhập và vai trò).
2. Trang **Tài khoản** (`/account`) hiển thị: `Tên hiển thị`, `Tên đăng nhập`, `Mã tài khoản` và `Vai trò hệ thống` (`member` hoặc `admin`).
3. Để đăng xuất khỏi thiết bị hiện tại, nhấn biểu tượng đăng xuất ở bên phải thẻ tài khoản trên sidebar.

![Hình 29 — Trang thông tin Tài khoản cá nhân](images/29-account.png)

> **Lưu ý:** Nếu cần đổi mật khẩu hoặc nâng cấp quyền truy cập, liên hệ quản trị viên tổ chức tại mục **Cài đặt → Tổ chức**.

### 8.2. Quản lý Tổ chức (Organizations)

1. Mở **Cài đặt → Tổ chức** (`/settings?tab=organizations`).
2. Xem danh sách tổ chức bạn đang tham gia ở khối **Tổ chức của bạn**; tổ chức có nhãn **`Đang quản lý`** là ngữ cảnh dữ liệu hiện tại cho toàn bộ Workspace (Zalo Inbox, Dashboard, nhân viên…).
3. Để tạo không gian mới cho đội nhóm hoặc dự án riêng, nhập tên ở khung **Tạo tổ chức khác** và nhấn **Tạo tổ chức**.
4. Để gia nhập tổ chức có sẵn, nhập mã ID ở khung **Tham gia tổ chức khác** và nhấn **Gửi yêu cầu** chờ Admin phê duyệt.
5. Ở khối **Đang quản lý**, nhấn nút **Sao chép** bên cạnh `Id tổ chức` để gửi mã mời cho thành viên mới.

![Hình 30 — Trang Cài đặt hệ thống — tab Tổ chức](images/30-settings-org.png)

### 8.3. Tùy chỉnh Giao diện (Sáng / Tối / Theo hệ thống)

1. Mở **Cài đặt → Giao diện** (`/settings?tab=theme`).
2. Chọn chế độ hiển thị mong muốn: **Sáng (Light Mode)**, **Tối (Dark Mode)** hoặc **Theo hệ thống**.
3. Lựa chọn của bạn được đồng bộ tự động theo tài khoản trên mọi thiết bị (hiển thị huy hiệu xanh *“Cài đặt được đồng bộ theo tài khoản”* ở góc phải). Ngoài ra, bạn cũng có thể bấm nhanh nút **Giao diện tối / sáng** ở chân sidebar Control Center hoặc biểu tượng Mặt trăng/Mặt trời trên thanh header các Workspace.
4. Mục con **Cài đặt chung** (`/settings?tab=system`) chứa các tùy chọn ngôn ngữ và cấu hình hệ thống khác.

![Hình 31 — Trang Cài đặt hệ thống — tab Giao diện](images/31-settings-theme.png)

---

## Chương 9: Thông báo, App & Quản trị người dùng [How-to]

### 9.1. Theo dõi Trung tâm Thông báo

1. Nhấn mục **Thông báo** (`/notifications`) ở sidebar Control Center hoặc biểu tượng **chuông** trên header.
2. Màn hình lưu lại nhật ký hoạt động gần đây của hệ thống (đăng nhập, kết nối kênh, đồng bộ dữ liệu, cảnh báo lỗi…) để bạn dễ tra soát khi có sự cố.

![Hình 32 — Trang Thông báo hệ thống](images/32-notifications.png)

### 9.2. Cấu hình App & Webhook

1. Mở mục **App** (`/app`) ở sidebar Control Center.
2. Tại trang **App & Webhook**, quản trị viên có thể tạo ứng dụng tích hợp mới ở khung **Tạo app mới** (nhập **Tên app**, chọn **Phạm vi nhận sự kiện**: *Cá nhân* hoặc *Tổ chức*, rồi nhấn **+ Tạo app**) để lấy `App ID / App Secret` và đăng ký webhook nhận dữ liệu sự kiện cho từng ứng dụng.

![Hình 33 — Trang cấu hình App & Webhook](images/33-apps-webhook.png)

### 9.3. Quản lý người dùng (Chỉ dành cho Quản trị viên)

> **Quản trị viên:** Mục **Quản lý người dùng** trên sidebar Control Center chỉ xuất hiện khi tài khoản đăng nhập có quyền **Admin**. Tài khoản `member` sẽ không thấy hoặc không mở được các đường dẫn này.

1. Mở **Quản lý người dùng → Danh sách người dùng** (`/admin/users`) để tìm kiếm tài khoản, xem vai trò (`member` / `admin`), trạng thái hoạt động, khóa/mở khóa hoặc điều chỉnh phân quyền.
2. Khi cần onboard nhiều nhân sự cùng lúc, mở **Quản lý người dùng → Tạo hàng loạt** (`/admin/users/bulk`), điền/nhập danh sách tài khoản theo mẫu và xác nhận khởi tạo.

---

## PHẦN III — Tra cứu & Xử lý sự cố (Reference)

## Chương 10: Bảng đường dẫn, phím tắt & Xử lý lỗi thường gặp [Reference]

### 10.1. Bảng tra cứu đường dẫn (Routes) chính

| Phân hệ | Tên mục trên giao diện | Đường dẫn (URL) | Ghi chú |
| :--- | :--- | :--- | :--- |
| **Xác thực** | Đăng nhập / Đăng ký / Quên MK | `/login`, `/register`, `/forgot-password` | Công khai khi chưa đăng nhập |
| **Control Center** | Nền tảng (Hub 3D) | `/platforms` | Nhấn logo Martech100 để quay về |
| **Control Center** | Kết nối kênh (Tổng quan) | `/platforms/connections?platform=all` | Lọc thêm `platform=zalo`, `facebook`, `tiktok`, `youtube` |
| **Control Center** | Thông báo | `/notifications` | Nhật ký sự kiện & cảnh báo |
| **Control Center** | App & Webhook | `/app` | Tạo app lấy `App ID / App Secret`, đăng ký webhook |
| **Control Center** | Tài khoản cá nhân | `/account` | Hồ sơ & vai trò hiện tại |
| **Control Center** | Cài đặt hệ thống | `/settings` | Tab `organizations`, `theme`, `system` (đồng bộ tài khoản) |
| **Admin** | Quản lý người dùng / Tạo hàng loạt | `/admin/users`, `/admin/users/bulk` | Yêu cầu quyền Admin |
| **All Channels** | Hộp thư hợp nhất | `/omnichannel` | Tổng hợp chat Facebook & Zalo |
| **All Channels** | Quản lý nội dung / Đăng đa kênh | `/omnichannel/posts`, `/omnichannel/posts?tab=compose` | Quản lý & phát hành nội dung |
| **All Channels** | Báo cáo đa kênh | `/omnichannel/reports` | Hỗ trợ nút `Xuất CSV` |
| **Facebook** | Tổng quan Marketing | `/workspace/facebook` | KPI, xu hướng, Top Fanpage |
| **Facebook** | Danh sách / Hiệu suất / Token Fanpage | `/workspace/facebook/pages`, `.../performance`, `.../tokens` | Có nút `Xuất Excel` |
| **Facebook** | Tin nhắn | `/workspace/facebook/inbox` | `/messages` tự động chuyển hướng |
| **Facebook** | Danh sách / Hiệu suất / Gửi bài hàng loạt | `/workspace/facebook/posts`, `.../performance`, `/workspace/facebook/bulk-post` | Quy trình gửi bài 2 bước |
| **Zalo** | Tổng quan / Tin nhắn / Báo cáo | `/workspace/zalo/overview`, `/workspace/zalo`, `/workspace/zalo/dashboard` | Theo dõi & chăm sóc khách hàng |
| **Zalo** | Tạo / Lịch sử chiến dịch hàng loạt | `/workspace/zalo/bulk-messaging`, `.../history` | Yêu cầu quyền Admin & worker |
| **Zalo** | Bạn bè Zalo / Khách hàng Zalo | `/workspace/zalo/contacts`, `/workspace/zalo/customers` | Đồng bộ danh bạ |
| **TikTok** | Tổng quan / So sánh kênh | `/workspace/tiktok/reports`, `/workspace/tiktok/growth` | Hỗ trợ `Xuất Excel` |
| **TikTok** | Thư viện video / Đăng video / Bình luận | `/workspace/tiktok/videos`, `.../posts`, `.../comments` | Quản lý nội dung dọc |
| **YouTube** | Tổng quan / So sánh kênh | `/workspace/youtube`, `/workspace/youtube/growth` | Số liệu Google OAuth Analytics |
| **YouTube** | Thư viện video / Đăng video / Bình luận | `/workspace/youtube/videos`, `.../upload`, `.../comments` | Quản lý kênh & Shorts |
| **YouTube** | Hướng dẫn kết nối | `/workspace/youtube/guide` | Hướng dẫn từng bước |

### 10.2. Phím tắt & thao tác nhanh

| Phím tắt / Thao tác | Chức năng |
| :--- | :--- |
| **`Ctrl + K`** (Windows/Linux) / **`Cmd + K`** (macOS) | Mở tìm kiếm nhanh toàn hệ thống trên thanh header |
| **Nhấn logo Martech100** | Quay về Trung tâm nền tảng (`/platforms`) từ bất kỳ Workspace nào |
| **Nút `«` cạnh logo** | Thu gọn / mở rộng sidebar để tăng diện tích hiển thị báo cáo |
| **Biểu tượng Mặt trăng / Mặt trời** | Chuyển nhanh giữa giao diện Sáng (Light) và Tối (Dark) |
| **Nút `↺` (Reset)** trên thanh lọc | Xóa toàn bộ bộ lọc đang áp dụng về mặc định |

### 10.3. Xử lý các lỗi thường gặp (Troubleshooting)

| Hiện tượng / Thông báo | Nguyên nhân phổ biến | Cách khắc phục |
| :--- | :--- | :--- |
| **Hiển thị `Forbidden` tại Báo cáo TikTok** | Tài khoản đăng nhập (`member`) chưa được cấp quyền truy cập API TikTok của tổ chức | Liên hệ Quản trị viên kiểm tra phân quyền hoặc đăng nhập bằng tài khoản có quyền quản lý kênh |
| **Cảnh báo “Chưa tải được kết nối từ TikTok”** | Kết nối OAuth chưa được cấu hình hoặc bị thu hồi quyền ở nền tảng gốc | Vào **Kết nối kênh → TikTok** kiểm tra trạng thái, thực hiện kết nối lại và nhấn **Tải lại** |
| **Không mở được Gửi tin nhắn hàng loạt (Zalo)** | Chức năng bị giới hạn cho Quản trị viên hoặc background worker chưa bật | Kiểm tra vai trò tài khoản tại `/account`; Admin kiểm tra biến môi trường `ZALO_BULK_WORKER_ENABLED` |
| **Không thấy mục Quản lý người dùng trên sidebar** | Mục chỉ hiển thị cho tài khoản có vai trò `admin` | Nếu bạn là người quản trị, liên hệ chủ hệ thống nâng quyền tài khoản |
| **Số liệu KPI hiển thị `0` hoặc `—`** | Chưa kết nối kênh hoặc chưa chạy đồng bộ trong khoảng thời gian đã chọn | Vào **Kết nối kênh** xác nhận trạng thái *Đang hoạt động*, đổi bộ lọc ngày hoặc nhấn **Đồng bộ / Tải lại dữ liệu** |
| **Giao diện tự đổi lại Dark Mode sau khi tải lại trang** | Thiết lập giao diện được đồng bộ từ cấu hình tài khoản trên máy chủ | Đổi trực tiếp trong **Cài đặt → Giao diện** (`/settings?tab=theme`) để lưu vĩnh viễn cho tài khoản |
| **Màn hình Trung tâm nền tảng 3D bị lag nhẹ** | Trình duyệt đang tắt tăng tốc phần cứng (Hardware Acceleration) | Bật *Use graphics acceleration* trong cài đặt trình duyệt Chrome/Edge và tải lại trang |

---

*Tài liệu **Hướng dẫn sử dụng hệ thống Martech100 (Phiên bản 2.0)** — Biên soạn theo chuẩn **Diátaxis** với đầy đủ **33 ảnh chụp màn hình thực tế ở chế độ Sáng (Light Mode)**.*
