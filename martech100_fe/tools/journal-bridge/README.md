# Zalo Journal Bridge — Windows, local-only

Xem cửa sổ AirServer bằng MJPEG. Không API Zalo, không OCR/đọc/lưu bài viết, không âm thanh, không ghi video. Node HTTP có sẵn thay Express để không thêm dependency. Frame JPEG chỉ nằm trong RAM; ffmpeg chỉ chạy khi có người xem và dừng khi người xem cuối đóng trang. Không proxy stream qua Next.js/Backend.

## Cài và chạy

1. Cài FFmpeg Windows từ liên kết Windows builds trên [trang tải chính thức](https://ffmpeg.org/download.html). Giải nén, thêm thư mục `bin` vào PATH hoặc đặt `JOURNAL_FFMPEG_PATH=C:/Tools/ffmpeg/bin/ffmpeg.exe`. Kiểm tra `ffmpeg -version` và `ffmpeg -devices` có `gdigrab`. Bridge không tự tải/cài phần mềm.
2. Thêm các giá trị từ `tools/journal-bridge/.env.example` vào `.env.local` tại **gốc dự án**, không ghi đè cấu hình đang có. Biến terminal được ưu tiên. Mặc định không cần cấu hình nếu ffmpeg trong PATH.
3. Mở AirServer. Kết nối iPhone bằng Control Center → Screen Mirroring → AirServer; mở Zalo → Nhật ký trên iPhone.
4. Hai terminal tại gốc dự án:

   ```powershell
   npm run journal:bridge
   npm run dev
   ```

5. Mở `http://localhost:3030/workspace/zalo/journal`, chọn **Làm mới kết nối** nếu cần. `Ctrl+C` ở terminal bridge dừng service và ffmpeg. Không mở firewall/port LAN.

## Endpoint

- `http://127.0.0.1:3901/health`: HTTP 200 nghĩa service sống; đọc `state` để biết capture sẵn sàng hay lỗi.
- `http://127.0.0.1:3901/status`: trạng thái, mode, cửa sổ, thời điểm frame cuối, số viewers.
- `http://127.0.0.1:3901/stream.mjpeg`: multipart MJPEG thay HLS m3u8. Yêu cầu Origin được cho phép; Frontend gửi qua `crossOrigin="anonymous"`. Không mở stream trực tiếp bằng thanh địa chỉ; dùng trang Nhật ký.

Health/status không chụp hình. Chỉ bind `127.0.0.1`; Host và CORS allowlist chặn DNS rebinding và website lạ nhúng hình. `JOURNAL_ALLOWED_ORIGINS` chỉ cho localhost/127.0.0.1, không wildcard/internet. Không có endpoint start/stop từ website; dùng terminal. Localhost không phải ranh giới bảo mật giữa các user/phần mềm trên cùng máy Windows.

## Window / region

Probe chỉ những cửa sổ visible thuộc process `AirServer*`; chọn title chính xác hoặc **duy nhất** chứa `JOURNAL_WINDOW_TITLE`. Nếu có nhiều cửa sổ, đặt title đầy đủ của cửa sổ phản chiếu. Không chọn cửa sổ ngẫu nhiên, không tự fallback sang toàn desktop. Cửa sổ thu nhỏ không được capture. Đổi title/kích thước có thể cần **Làm mới kết nối**.

Nếu window capture đen do GPU hoặc title không ổn định, chủ động cấu hình vùng chứa AirServer:

```dotenv
JOURNAL_CAPTURE_MODE=region
JOURNAL_CAPTURE_X=100
JOURNAL_CAPTURE_Y=100
JOURNAL_CAPTURE_WIDTH=500
JOURNAL_CAPTURE_HEIGHT=900
```

Khởi động lại bridge. Tọa độ là pixel vật lý desktop, không phải CSS/browser. Màn hình phụ có thể có X/Y âm. Giữ AirServer trong vùng, không bị cửa sổ khác che. **Region phát bất kỳ nội dung nào nằm trong vùng**, kể cả thông tin riêng tư của ứng dụng khác; kiểm tra vùng trước khi dùng. Không mặc định capture toàn desktop.

Đổi `JOURNAL_BRIDGE_PORT` cần đồng thời đặt `NEXT_PUBLIC_JOURNAL_BRIDGE_URL=http://127.0.0.1:<port>` và restart Frontend. Mỗi bridge tối đa 4 viewers, mặc định 10 fps, chiều ngang tối đa 1280; client chậm bỏ frame thay vì tích lũy video.

## Trạng thái / giới hạn

- `FFMPEG_MISSING`: thiếu ffmpeg/PATH; `AIRSERVER_NOT_FOUND`: không thấy process.
- `WAITING`: chưa có cửa sổ khả dụng hoặc chờ frame; `READY`: sẵn sàng capture, chưa có viewer.
- `LIVE`: đã nhận frame gần đây, **không phải xác nhận iPhone kết nối**.
- `WINDOW_AMBIGUOUS`, `PROBE_ERROR`, `CAPTURE_ERROR`: cần kiểm tra cấu hình/capture.

AirServer không có API trạng thái iPhone trong giải pháp này. Bridge không phân tích pixel/OCR để đoán kết nối; AirServer hiện màn hình chờ thì live view cũng hiện màn hình chờ. Cần xác nhận phản chiếu trực tiếp trong AirServer. Không điều khiển iPhone từ browser; thao tác/cuộn Nhật ký trên iPhone. MJPEG không âm thanh.

Chỉ hỗ trợ Windows desktop đang đăng nhập. Lock screen, minimized windows, DRM/GPU surfaces có thể không capture được. Browser có thể hỏi quyền mạng cục bộ; người dùng tự cấp nếu tin tưởng. Website HTTPS từ internet **không được mặc định cấp CORS**; workflow là Frontend local HTTP trên chính máy Windows. Không tunnel/relay lên internet.

Capture dùng [gdigrab của FFmpeg](https://ffmpeg.org/ffmpeg-devices.html#gdigrab). Probe dùng Win32 EnumWindows qua PowerShell, không đọc nội dung bài viết.
