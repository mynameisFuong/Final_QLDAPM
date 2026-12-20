# Kiểm tra Platform Hub và IP activity log

## Nguyên nhân và thay đổi

Trang `/platforms` trước đây chờ toàn bộ 10 request bằng `Promise.all` rồi mới hiển thị dữ liệu. Các request inbox tải mọi hội thoại kèm tin nhắn, tags, trạng thái; TikTok tải video 365 ngày và tính timeline/follower snapshots; Facebook tải cả dữ liệu biểu đồ và bài viết chỉ để lấy tổng bình luận.

Frontend hiện cập nhật riêng từng nền tảng, dùng API summary thay cho các payload lớn và hủy request khi rời trang. Mỗi request có timeout 15 giây. Card lỗi hiển thị trạng thái không tải được dữ liệu và dấu `—`; tổng chưa đủ dữ liệu cũng hiển thị `—`.

Backend cần cung cấp các endpoint mới trước khi triển khai frontend:

- `GET /api/v1/inbox/unified/summary?source=FACEBOOK|ZALO`
- `GET /api/v1/insights/hub-summary`
- `GET /api/v1/tiktok/hub-summary`

Các endpoint giữ phạm vi dữ liệu hiện tại: Facebook inbox theo quyền CRM, Zalo theo chủ tài khoản và trạng thái đồng bộ, TikTok theo tenant. Khoảng thống kê Facebook vẫn là 28 ngày mặc định; TikTok vẫn là bài POST trong 365 ngày. Không có thay đổi schema hoặc migration cho bản sửa này.

Một số proxy frontend trước đây chỉ gửi Authorization, khiến backend nhận IP của Next.js và User-Agent mặc định `node`. Đã bổ sung chuyển tiếp IP/User-Agent cho proxy tích hợp Facebook/Zalo, tải file Zalo, bulk campaign stream/export và tải chunk TikTok. Các helper backend-api/api-server đã có chuyển tiếp từ trước.

## Xác minh trên production

1. Mở DevTools → Network, truy cập `/platforms`, kiểm tra thời gian từng endpoint summary. Thử làm chậm hoặc block một endpoint: card các nền tảng khác vẫn phải hiện số liệu. So sánh tổng với inbox/báo cáo tương ứng cùng tài khoản và khoảng thời gian.
2. Từ cùng một trình duyệt, gọi một API backend trực tiếp và một API qua proxy frontend (ví dụ danh sách tài khoản Zalo). Đối chiếu các bản ghi API_CALL theo path/thời gian/user: cả hai phải giữ cùng IP người dùng và User-Agent trình duyệt.
3. Nếu request trực tiếp cũng ghi IP nội bộ, kiểm tra ingress/reverse proxy của backend. Nếu chỉ request qua frontend sai, kiểm tra thêm ingress của frontend.

Tại reverse proxy ngoài cùng tiếp nhận kết nối người dùng (ví dụ Nginx), sau khi đã cấu hình real-IP cho CDN/load balancer tin cậy nếu có:

```nginx
proxy_set_header X-Forwarded-For $remote_addr;
proxy_set_header X-Real-IP $remote_addr;
proxy_set_header User-Agent $http_user_agent;
```

Các proxy nội bộ phía sau phải giữ chuỗi IP gốc, không ghi đè thành `127.0.0.1`; với Nginx thường dùng `$proxy_add_x_forwarded_for`. Không tin forwarding header do client tự gửi ở ingress ngoài cùng. Backend hiện bật Express `trust proxy`; chỉ cho phép truy cập backend qua hạ tầng proxy tin cậy nếu dựa vào header này để audit.

Nếu IP đã bị loại bỏ trước khi request tới frontend/backend, ứng dụng không thể suy ra lại IP thật. Request nội bộ không đại diện cho trình duyệt vẫn có thể có IP loopback hợp lệ; không tự thay bằng IP công cộng của server. Bản sửa chỉ ảnh hưởng log mới, không khôi phục được IP thật trong log cũ.

Các thay đổi đã kiểm tra bằng test với dữ liệu giả lập và build/typecheck local; chưa đo độ trễ hoặc đọc cấu hình proxy/DB production.
