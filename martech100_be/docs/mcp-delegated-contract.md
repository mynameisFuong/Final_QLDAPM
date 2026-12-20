# Contract BE cho ba blocker MCP — 20/11/2026

Đợt này thêm JWT ủy quyền cho các route MCP có scope khai báo. Token của dịch vụ exchange phải có `iss` khớp cấu hình, `aud=martech-api`, `sub` là UUID user, `exp`, `scope` và `org_id` đã được cấp cho actor. BE kiểm chữ ký HS256 với khóa riêng, đối chiếu `X-MCP-Org-Id` với claim đã ký và kiểm lại membership. Exchange phải tự kiểm subject token, quyền scope và org được cấp trước khi ký. Khóa dành cho exchange và BE phải được lưu ở secret manager.

Chạy migration `20261120120000_mcp_write_contracts` trên staging trước khi nghiệm thu. Bảng `mcp_organization_sources` cần dữ liệu gán nguồn đã được đối soát. Một nguồn chỉ có một tổ chức. Cột `source_id` sử dụng các ID sau:

| Kind | ID |
| --- | --- |
| FACEBOOK_PAGE | UUID nội bộ `facebook_pages.id` |
| ZALO_ACCOUNT | UUID bản ghi Zalo personal connection |
| ZALO_CAMPAIGN | UUID campaign |
| TIKTOK_ACCOUNT | UUID nội bộ account |
| YOUTUBE_CHANNEL | ID kênh YouTube |

CRM và báo cáo chọn workspace theo claim, áp quyền nguồn hiện tại đồng thời với bản ghi gán nguồn. Insights aggregate chỉ đọc Page đã lọc. Webhook dựa vào `orgId` của app và quyền admin tổ chức. Các thay đổi này áp dụng cho các route MCP đã tích hợp. Các API web dùng phiên đăng nhập hiện tại theo hành vi cũ.

Với bulk, người duyệt dùng phiên web để gọi `POST /zalo-personal/bulk-campaigns/:id/approval-preview` với `orgId`, `action` và `scheduledAt` nếu hẹn. Màn duyệt có thể đọc chi tiết campaign theo quyền hiện hữu. Sau khi đọc preview, người duyệt gọi `POST /zalo-personal/bulk-campaigns/:id/approvals` với cùng intent, `snapshot` và mật khẩu xác nhận. MCP chỉ nhận `approvalId` và giờ UTC từ preview. Approval hết hạn sau 5 phút và được tiêu thụ trong cùng transaction với chuyển trạng thái campaign. Delegated JWT bị từ chối ở các route duyệt, import, start và resume hiện chưa cấp scope. Màn hình FE cho luồng duyệt chưa được triển khai.

Gửi Facebook qua MCP phải có `requestId` UUID v4 và dùng cuộc trò chuyện đã đồng bộ. Trạng thái đọc ở `GET /inbox/facebook/send-attempts/:requestId`. Khi có mã tin từ Facebook, BE lưu xác nhận trước khi cập nhật inbox. Khi mất phản hồi từ Facebook trước lúc ghi nhận bằng chứng, trạng thái là UNCERTAIN và không gọi lại provider với cùng khóa. Đối soát trường hợp mất bằng chứng ở provider vẫn cần vận hành trên inbox. Trạng thái SENT chứng minh BE đã nhận mã tin, còn việc người nhận đã đọc là một trạng thái riêng.

Trước khi bật contract MCP, kiểm tra token org A trên đối tượng org B, membership hoặc nguồn đã thu hồi, approval khác action/phiên bản/giờ/hết hạn, gửi Facebook trùng khóa đồng thời và mất kết nối sau khi gửi. Cần chạy cả tình huống thử với Page và tài khoản Zalo dành riêng cho staging.
