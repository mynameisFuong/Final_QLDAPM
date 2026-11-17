# MARTECH 100 — UI/UX audit, 14/10/2026

Đã tái hiện và sửa **13 nhóm lỗi frontend**. Kiểm thử đủ 44 route tĩnh, 10 viewport, Chromium và WebKit: **880 lượt trước / 880 lượt sau**. Trong ma trận đã kiểm tra, còn **0 lỗi tràn ngang** và **0 lỗi runtime/hydration** sau sửa.

| Bộ kiểm tra | Kết quả cuối |
| --- | --- |
| Điều hướng, menu, login | 332/332 |
| Chat, emoji, sticker, bàn phím giả lập, nhóm Zalo | 424/424 |
| Form, thiết lập, tìm kiếm mobile, schema lỗi | 52/52 |
| Hợp đồng trạng thái kết nối | 4/4 |
| Build, TypeScript, ESLint các file sửa | Đạt |

## Lỗi gốc đã sửa

| ID | Lỗi tái hiện | Bản sửa |
| --- | --- | --- |
| 01 | Popup thông báo vượt cạnh trái mobile | Portal giới hạn theo visual viewport; đóng bằng Escape. [Source](../src/app/channels/notification-bell.tsx) |
| 02 | Menu trong chat/panel bị cắt hoặc nằm dưới sidebar | 16 popup dùng AnchoredPopover, tự đổi vị trí và có vùng cuộn. [Source](../src/app/components/anchored-popover.tsx) |
| 03 | Drawer cho phép cuộn/focus vào nội dung nền | Khóa cuộn, giữ focus, khai báo dialog, đóng khi điều hướng/Escape. [Source](../src/app/components/use-modal-focus.ts) |
| 04 | Kết nối Zalo tràn ngang 320–430px | Grid co giãn; danh tính và nút thao tác tách hàng trên mobile. [Source](../src/app/workspace/zalo/integrations/zalo-personal-card.tsx) |
| 05 | Bộ lọc YouTube tràn ngang 320px | Grid một cột có min-width:0, select co theo vùng nội dung. [Source](../src/app/workspace/youtube/video-library.tsx) |
| 06 | API tổ chức trả [] khiến 4 màn hình crash | Chuẩn hóa tổ chức rỗng; phản hồi sai schema thành thông báo lỗi. [Source](../src/app/../services/organizationsService.ts) |
| 07 | Trang đăng TikTok crash khi Backend trả 500 | Giữ form/navigation, hiển thị lỗi tải tài khoản có thể đọc được. [Source](../src/app/workspace/tiktok/posts/page.tsx) |
| 08 | Nick Zalo connected bị coi offline, khóa emoji/sticker | Đọc status của DTO khi thiếu boolean; không ghi đè connected:false. [Source](../src/app/../lib/zalo-connection-status.ts) |
| 09 | Mobile Zalo tự chọn lại thread và không quay về list | Mobile bắt đầu bằng list; mở chat khi chọn/deep link; Back không tự mở lại. [Source](../src/app/workspace/zalo/zalo-inbox-dashboard.tsx) |
| 10 | Nút tệp/ảnh Facebook biến mất trên mobile | Giữ đủ công cụ trên hàng riêng, dễ chạm và không chèn lên textarea. [Source](../src/app/inbox/chat-composer.tsx) |
| 11 | Facebook composer bị cắt khi chiều cao giảm | Bỏ min-height 420px; dùng chiều cao viewport và bố cục co giãn. [Source](../src/app/inbox/chat-panel.tsx) |
| 12 | Zalo composer bị che khi viewport thấp | Giới hạn vùng thông tin/tag và composer bằng cuộn; dùng visualViewport. [Source](../src/app/workspace/zalo/zalo-chat-composer.tsx) |
| 13 | Cài đặt Facebook trả 404 do proxy gọi đường dẫn cũ | Dùng endpoint /settings/facebook đã xác nhận trả 200; chỉ trả connected cho UI. [Source](../src/app/api/facebook/status/route.ts) |

Ngoài các lỗi tái hiện, đã chuẩn hóa breakpoint sidebar 1280px; giữ tên khách hàng và thao tác trên các hàng riêng ở chat Facebook hẹp; khôi phục tìm kiếm/đăng xuất mobile; tăng khả năng thao tác bằng bàn phím; giới hạn modal và form; sửa deep link CRM; giữ draft khi chọn lại cùng hội thoại; sửa hover-only controls trên màn hình chạm. Textarea tự tính lại chiều cao khi panel hiện, đổi chiều rộng hoặc đổi trạng thái kết nối. Debug badge của Next không còn che nút điều hướng; lỗi compile/runtime vẫn được Next hiển thị.

## Ảnh và bằng chứng

- [So sánh ảnh trước/sau](../artifacts/ui-audit/comparison.html) — chọn engine, viewport, đường dẫn; bấm ảnh để xem bản đầy đủ.
- [Tóm tắt JSON](../artifacts/ui-audit/summary.json).
- [Ma trận trước](../artifacts/ui-audit/before/results.json), [ma trận sau](../artifacts/ui-audit/after/results.json).
- Ảnh: `artifacts/ui-audit/before/` và `artifacts/ui-audit/after/`; các thư mục `chat/`, `forms/`, `interactions/` chứa trạng thái thao tác.

## Backend/API và giới hạn còn lại

- `500 /api/tiktok/marketing`: lỗi phản hồi từ API; được ghi riêng, không tính là tràn layout.
- `500 /api/youtube/overview/activity`: lỗi phản hồi từ API; được ghi riêng, không tính là tràn layout.
- `500 /api/youtube/videos`: lỗi phản hồi từ API; được ghi riêng, không tính là tràn layout.
- Backend TikTok accounts trả 500 trong SSR. Frontend hiển thị lỗi thay vì crash; Backend chưa được sửa.
- Các route có ID dưới đây chưa có liên kết/dữ liệu thật phù hợp trong phiên local; không bịa ID để khẳng định coverage: `/channels/[pageId]/replies`, `/pages/[pageId]`, `/posts/[postId]`, `/workspace/facebook/pages/[pageId]/replies`, `/workspace/tiktok/accounts/[openId]/videos`, `/workspace/tiktok/accounts/[openId]/videos/[videoId]/comments`, `/workspace/[platform]`.
- Phiên local có role admin, không phải superadmin; chức năng tạo/xóa admin bị hạn chế theo quyền hiện có.
- Facebook không có hội thoại local: các trạng thái chat dùng fixture có tên rõ ràng. Zalo được kiểm tra với hội thoại thật, nhóm thật và fixture kết nối bổ sung. Không thay đổi quyền hay giả lập phiên đăng nhập.
- Chưa có dữ liệu đầy đủ để kiểm tra biểu đồ/bảng với mọi trường hợp dữ liệu lớn. Những tính năng đang đánh dấu chưa triển khai được giữ nguyên.
- Viewport thấp 440px và touch/WebKit mô phỏng phần không gian còn lại khi có bàn phím. Chưa kiểm tra bàn phím vật lý trên iPhone.
- Gửi tin nhắn, lưu form, xóa, đồng bộ, đánh dấu đã đọc và upload thật không được thực hiện. Mọi request browser ghi dữ liệu bị chặn cục bộ bằng 409; các 409 này là guard của audit, không phải lỗi Backend.
- HTTP 401 từ `/api/auth/me` trên các trang công khai được kiểm tra bằng context chưa đăng nhập là phản hồi mong đợi. Ma trận các trang được bảo vệ dùng phiên đăng nhập đã xác minh.

## Quy trình và an toàn dữ liệu

Chỉ sửa source frontend. Không commit, push, deploy hoặc sửa Backend/database. Frontend gốc chạy 3030; proxy kiểm thử local 3000 dùng phiên hiện có, xác minh `/api/auth/me` HTTP 200. Bản build kiểm thử ổn định chạy tạm 3001. Các server/context kiểm thử và file session tạm được dọn sau khi hoàn tất; frontend 3030 của người dùng được giữ lại.

Một request chẩn đoán đang chạy lúc đóng context đã khiến Playwright in cookie vào log công cụ. Cookie không được đưa vào source hoặc báo cáo; không lặp lại giá trị trong tài liệu này. Script đã bổ sung dọn handler đang chờ trước khi đóng context.

[Hướng dẫn chạy lại](../tools/ui-audit/README.md): `npm run audit:ui -- --phase=after`. Screenshots/report JSON có dữ liệu local, được git-ignore và không được công bố.
