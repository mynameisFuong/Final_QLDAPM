# Nhật ký kiểm thử kỹ thuật

Bản kiểm f0e477d42fc3544dd71390159c5680170d129bcf. Máy Windows, Node.js 24.22.1 cho test host; Docker dùng Node.js 22.22.2 và MySQL 8.0.46. Chạy ngày 22/12/2026, UTC+7.

- Routing + desktop unit: 12/12 đạt; 0 không đạt; 0 bỏ qua
- Frontend Node: 108/133 đạt; 25 không đạt; 0 bỏ qua
- Backend Jest unit: Test Suites: 1 failed, 5 skipped, 106 passed, 107 of 112 total; Tests:       2 failed, 115 skipped, 1044 passed, 1161 total
- Backend Jest e2e: Không khởi chạy: package script trỏ ./test/jest-e2e.json không có trong main.
- Electron fixture integration: 1/1 kịch bản fixture HTTP nội bộ đạt
- Frontend Playwright inbox mock: 0/4 đạt; 4 không đạt; 0 bỏ qua; API mock
- Frontend Playwright thông báo mock: 2/11 đạt; 9 không đạt; 0 bỏ qua; API mock
- Backend retest suite: Test Suites: 1 passed, 1 total; Tests:       72 passed, 72 total
- Backend retest toàn bộ: Test Suites: 5 skipped, 107 passed, 107 of 112 total; Tests:       115 skipped, 1046 passed, 1161 total
- Zalo Bulk e2e trực tiếp: Test Suites: 1 passed, 1 total; Tests:       1 skipped, 1 passed, 2 total

## Lệnh và chẩn đoán backend

- Routing/Desktop: `node --test --test-isolation=none --test-reporter=tap tests/server-routing.test.mjs desktop/desktop.test.cjs` ở gốc repo.
- Frontend Node: `node --test --test-isolation=none --test-reporter=tap tests/*.test.mjs` trong martech100_fe.
- Frontend Playwright: gọi trực tiếp `node tests/inbox-read-state.browser.mjs` và `node tests/notification-navigation.browser.mjs` trong martech100_fe, có API fixture. Trình điều phối gộp chưa trả kết quả, đã chạy riêng.
- Backend Jest: `npm.cmd test -- --runInBand`. Lỗi trước bản vá: 2 ca ZaloInboxSyncService dùng ngày mẫu cố định, đã nằm ngoài cửa sổ 30 ngày nên dừng trước cursor kế tiếp. Hai ngày được đổi sang thời điểm tương đối, giữ nguyên assertions và mã sản phẩm.
- Retest mục tiêu: `npm.cmd test -- --runInBand --runTestsByPath src/modules/zalo-inbox/zalo-inbox-sync.service.spec.ts`. Sau đó chạy lại toàn bộ Jest.
- Backend e2e: `npm.cmd run test:e2e -- --runInBand` thiếu file config. Đường trực tiếp: `npm.cmd test -- --runInBand --runTestsByPath src/modules/zalo-bulk/zalo-bulk.e2e.spec.ts`, schema riêng và nhà cung cấp giả lập.
- Electron fixture: gọi Electron 45.6.1 với `desktop/desktop.electron.test.cjs`. Kịch bản UAT-17 chạy riêng.
- Smoke: `docker exec qldapm-uat-f0e477d-app-1 node tests/smoke-demo.mjs`, 4/4 HTTP 200.
- SHA-256 của `server.js`, `server-routing.js` và `tests/smoke-demo.mjs` trong image trùng với Git sau khi chuyển LF của blob về CRLF như checkout Windows. Image runtime không chứa thay đổi fixture Jest.

## 25 mục Frontend không đạt

Tên test giữ theo TAP; phân loại theo lỗi trực tiếp của lần chạy, chưa quy toàn bộ về lỗi sản phẩm. Không thay đổi frontend test để làm xanh kết quả.

1. raw proxy app/api/zalo/bulk-campaigns/[...path]/route.ts preserves browser attribution — /client-attribution.test.mjs:55:3 — Harness/đầu vào không khớp. Test gọi helper hoặc dữ liệu đầu vào thiếu/khác contract; đánh giá sản phẩm cần tái hiện riêng.
2. 401 guard keeps auth and Facebook exceptions and reloads the same local login URL — /frontend-lint-regression.test.mjs:84:1 — Harness/đầu vào không khớp. Test gọi helper hoặc dữ liệu đầu vào thiếu/khác contract; đánh giá sản phẩm cần tái hiện riêng.
3. filters by platform and account ID even when accounts have the same display name — /report-filters.test.mjs:27:1 — Hợp đồng export test cũ. Test gọi export không có trong module báo cáo hiện tại. Xác minh riêng UI xuất XLSX ở UAT-11/16.
4. view ranges have exact boundaries and exclude unknown views rather than treating them as zero — /report-filters.test.mjs:34:1 — Hợp đồng export test cũ. Test gọi export không có trong module báo cáo hiện tại. Xác minh riêng UI xuất XLSX ở UAT-11/16.
5. combines account, view, interaction, ER and accent-insensitive hashtag filters — /report-filters.test.mjs:45:1 — Hợp đồng export test cũ. Test gọi export không có trong module báo cáo hiện tại. Xác minh riêng UI xuất XLSX ở UAT-11/16.
6. zero ER is valid but videos without an ER cannot pass an explicit ER filter — /report-filters.test.mjs:59:1 — Hợp đồng export test cũ. Test gọi export không có trong module báo cáo hiện tại. Xác minh riêng UI xuất XLSX ở UAT-11/16.
7. filters by minimum comments and shares — /report-filters.test.mjs:65:1 — Hợp đồng export test cũ. Test gọi export không có trong module báo cáo hiện tại. Xác minh riêng UI xuất XLSX ở UAT-11/16.
8. duration ranges use exact boundaries and exclude unknown durations — /report-filters.test.mjs:74:1 — Hợp đồng export test cũ. Test gọi export không có trong module báo cáo hiện tại. Xác minh riêng UI xuất XLSX ở UAT-11/16.
9. filters TikTok content by sync status and clear quick-filter semantics — /report-filters.test.mjs:87:1 — Hợp đồng export test cũ. Test gọi export không có trong module báo cáo hiện tại. Xác minh riêng UI xuất XLSX ở UAT-11/16.
10. sorting ranks unknown values last and does not mutate input — /report-filters.test.mjs:100:1 — Hợp đồng export test cũ. Test gọi export không có trong module báo cáo hiện tại. Xác minh riêng UI xuất XLSX ở UAT-11/16.
11. changing platform clears TikTok-only constraints and keeps shared filters — /report-filters.test.mjs:108:1 — Hợp đồng export test cũ. Test gọi export không có trong module báo cáo hiện tại. Xác minh riêng UI xuất XLSX ở UAT-11/16.
12. summary uses every matching result and computes weighted ER — /report-filters.test.mjs:113:1 — Hợp đồng export test cũ. Test gọi export không có trong module báo cáo hiện tại. Xác minh riêng UI xuất XLSX ở UAT-11/16.
13. CSV exports all filtered rows beyond the top ten, in selected order, with valid escaping — /report-filters.test.mjs:125:1 — Hợp đồng export test cũ. Test gọi export không có trong module báo cáo hiện tại. Xác minh riêng UI xuất XLSX ở UAT-11/16.
14. contact search matches Vietnamese names without requiring accents and matches Zalo id — /zalo-contact-tools-state.test.mjs:31:1 — Sai khác assertion cần triage. Assertion kiểm ràng buộc hồi quy hoặc contract khác kỳ vọng; chưa đủ căn cứ phân loại lỗi runtime.
15. group draft validates account connection, member count and name length — /zalo-contact-tools-state.test.mjs:37:1 — Harness/đầu vào không khớp. Test gọi helper hoặc dữ liệu đầu vào thiếu/khác contract; đánh giá sản phẩm cần tái hiện riêng.
16. contact capabilities mirror the deployed backend contract — /zalo-contact-tools-state.test.mjs:68:1 — Sai khác assertion cần triage. Assertion kiểm ràng buộc hồi quy hoặc contract khác kỳ vọng; chưa đủ căn cứ phân loại lỗi runtime.
17. tests//zalo-merge-regression.test.mjs — /zalo-merge-regression.test.mjs:1:1 — Sai khác assertion cần triage. Assertion kiểm ràng buộc hồi quy hoặc contract khác kỳ vọng; chưa đủ căn cứ phân loại lỗi runtime.
18. reply proxy forwards only actual backend DTO and confirmed result — /zalo-smart-inbox-api.test.mjs:25:1 — Route cũ trong test. Test mở đường dẫn Zalo proxy cũ bị ENOENT; chức năng build dùng route hiện tại. Chưa suy ra lỗi runtime.
19. reaction forwards idempotency key and preserves offline failure without claiming success — /zalo-smart-inbox-api.test.mjs:38:1 — Route cũ trong test. Test mở đường dẫn Zalo proxy cũ bị ENOENT; chức năng build dùng route hiện tại. Chưa suy ra lỗi runtime.
20. message context proxy retains both conversation and message scope — /zalo-smart-inbox-api.test.mjs:48:1 — Route cũ trong test. Test mở đường dẫn Zalo proxy cũ bị ENOENT; chức năng build dùng route hiện tại. Chưa suy ra lỗi runtime.
21. Phase A recall and forward require explicit DTO and preserve backend confirmation — /zalo-smart-inbox-api.test.mjs:57:1 — Route cũ trong test. Test mở đường dẫn Zalo proxy cũ bị ENOENT; chức năng build dùng route hiện tại. Chưa suy ra lỗi runtime.
22. Phase A pins and upload proxy use real backend routes — /zalo-smart-inbox-api.test.mjs:72:1 — Route cũ trong test. Test mở đường dẫn Zalo proxy cũ bị ENOENT; chức năng build dùng route hiện tại. Chưa suy ra lỗi runtime.
23. Phase A reloads LOCAL pins and checks uncertain actions without another write — /zalo-smart-inbox-api.test.mjs:89:1 — Route cũ trong test. Test mở đường dẫn Zalo proxy cũ bị ENOENT; chức năng build dùng route hiện tại. Chưa suy ra lỗi runtime.
24. plain text proxy preserves requestId and never changes an uncertain send into success — /zalo-smart-inbox-api.test.mjs:104:1 — Route cũ trong test. Test mở đường dẫn Zalo proxy cũ bị ENOENT; chức năng build dùng route hiện tại. Chưa suy ra lỗi runtime.
25. tests//zalo-sse-client.test.mjs — /zalo-sse-client.test.mjs:1:1 — Alias trong harness. Harness import mã transpile qua URL data: không resolve được alias @/lib. Chưa đánh giá SSE runtime từ ca này.
