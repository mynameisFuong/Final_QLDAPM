# Martech100 Desktop

Ứng dụng Electron chính thức của **Martech100 Control Center** (Windows x64 & macOS), hiển thị **100% đầy đủ tính năng giống hệt bản Web** (Đăng nhập/Đăng ký OTP, Nền tảng, Facebook, Zalo cá nhân & Bulk Messaging, TikTok, YouTube, Omnichannel, Thông báo, Quản trị và Cài đặt) với dữ liệu đồng bộ trực tiếp trên server.

> **Phạm vi phiên bản 1.0.0:** Thay thế hoàn toàn bản MVP 0.1.0 (SQLite CRM offline + kết nối Zalo cục bộ) sang kiến trúc Desktop đồng bộ 100% với Martech Web. Khi mất mạng hoặc chưa cấu hình máy chủ, app hiển thị màn hình thiết lập / kết nối lại thay vì lưu dữ liệu CRM offline trên SQLite.

## Tính năng desktop bổ sung

- **Khay hệ thống (System Tray) & Chạy ngầm:** Giữ phiên đăng nhập bền vững (`persist:martech100`), bấm đóng cửa sổ sẽ thu gọn xuống khay hệ thống (có thể bật/tắt trong menu).
- **Đồng bộ badge thông báo chưa đọc:** Tự động đọc số `(1)`..`(5+)` từ tiêu đề tab web để hiển thị badge trên icon **Dock** (macOS), **Taskbar overlay** (Windows) và tooltip ở khay hệ thống.
- **Hỗ trợ OAuth popup:** Mở cửa sổ đăng nhập Facebook / Google (YouTube) / TikTok / Zalo ngay trong app, còn các liên kết ngoài mở bằng trình duyệt mặc định.
- **Đổi địa chỉ máy chủ linh hoạt:** Bấm `Ctrl+Shift+U` (macOS `Cmd+Shift+U`) hoặc chọn từ khay hệ thống để chuyển giữa môi trường local (`http://localhost:3030`) và production (`https://...`).

## Chạy và đóng gói

Trong terminal với Node.js 22+:

```bash
cd desktop
npm ci
npm test
npm start
```

- Khi chạy local dev (`npm start`), app mặc định kết nối `http://localhost:3030` (hoặc đặt `MARTECH_DESKTOP_APP_URL=https://...`).
- Để đóng gói bộ cài Windows `.exe` gắn sẵn địa chỉ production:

```bash
cd desktop
MARTECH_DESKTOP_APP_URL=https://martech.congty.vn npm run dist:win
```

File cài đặt NSIS sẽ được xuất ra trong `desktop/dist/` (hoặc chạy workflow **Build Martech Desktop for Windows** trên GitHub Actions).
