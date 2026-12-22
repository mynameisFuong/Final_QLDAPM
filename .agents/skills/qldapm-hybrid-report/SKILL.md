---
name: qldapm-hybrid-report
description: "Viết và kiểm định trọn bộ tiểu luận môn Quản lý Dự án Phần mềm (Hybrid Management — Waterfall + Agile/Scrum) chuẩn ABET/AUN-QA, gồm báo cáo thuyết minh Word (.docx) 35-50 trang, bảng tính quản trị Excel (.xlsx) 100% công thức động, sơ đồ WBS/AON/CPM/Gantt/C4/ADR và hồ sơ QA/UAT/Runbooks. Dùng khi soạn, cập nhật, rà soát hoặc chấm điểm báo cáo QLDAPM theo khung 4 chương và Rubric 6 tiêu chuẩn."
---

# QLDAPM Hybrid Report — Quy chuẩn Tiểu luận & Rubric ABET/AUN-QA

Skill này khóa chặt toàn bộ quy cách trình bày, cấu trúc 4 chương, công thức toán học, quy trình **Excel-First** và tiêu chí chấm điểm mức **Xuất sắc (A/A+)** từ tài liệu *"Hướng dẫn thực hiện tiểu luận môn học Quản lý Dự án Phần mềm (Mô hình Lai ghép)"*.

## 1. Điều phối Bộ 9 Skill Phối hợp

Luôn kích hoạt phối hợp đúng skill cho từng sản phẩm bàn giao:

| Skill | Nhiệm vụ trong hồ sơ QLDAPM |
| --- | --- |
| **`qldapm-hybrid-report`** (skill này) | Khóa quy chuẩn format, khung 4 chương, kiểm tra nhất quán chéo TC5 & Rubric A/A+. |
| **`xlsx`** | Dựng tệp `[MãLớp]_[NhómX]_SoLieuQuanTri.xlsx` 100% công thức động (`SUM`, `AVERAGE`, `SQRT`, `IF`, `MAX`, `MIN`), 0 lỗi công thức. |
| **`docx`** | Dựng/chỉnh tệp `[MãLớp]_[NhómX]_[TênĐềTài]_BaoCaoTieuLuan.docx` đúng font, lề, Heading 1–3, mục lục & danh mục hình/bảng tự động. |
| **`mermaid-diagrams`** | Vẽ WBS 3 cấp, sơ đồ mạng AON/CPM, Gantt, Flowchart quy trình CCB/Sprint, Sequence Diagram, ERD. |
| **`c4-architecture`** | Vẽ kiến trúc C4 (Context/Container/Component) và biên soạn 3–5 bản ghi quyết định kiến trúc **ADR** (Chương 3.4). |
| **`qa-test-planner`** | Xây kế hoạch kiểm thử, Sổ lỗi **Defect Triage Log** chuẩn IEEE (Sev 1–4), kịch bản **UAT** theo ≥3 Personas và checklist **Stage Gate G5**. |
| **`documentation-writer`** | Biên soạn bộ **BAU Runbooks** (cài đặt, nạp/cập nhật dữ liệu, ứng phó sự cố & Rollback < 8–10 phút). |
| **`doc-coauthoring`** | Quy trình đồng tác giả 3 bước: gom ngữ cảnh thật từ codebase → viết từng chương → rà soát theo góc nhìn giảng viên chấm Rubric. |
| **`pdf`** | Xuất và kiểm tra chất lượng trang in PDF, đọc tài liệu quy chế/rubric đính kèm. |

---

## 2. Danh mục 03 Sản phẩm Bàn giao Bắt buộc

1. **Báo cáo thuyết minh Word (`.docx`, có thể xuất kèm `.pdf`):**
   - Tên tệp: `[MãLớp]_[NhómX]_[TênĐềTài]_BaoCaoTieuLuan.docx`
2. **Bảng tính Quản trị Excel (`.xlsx`):**
   - Tên tệp: `[MãLớp]_[NhómX]_SoLieuQuanTri.xlsx`
   - Bắt buộc cài đặt **100% công thức toán học tự động** (`SUM`, `AVERAGE`, `SQRT`, `IF`, `MAX`, `MIN`, …) — **cấm nhập cứng số liệu tính toán** (số chết).
3. **Minh chứng Kỹ thuật & Demo:**
   - Link GitHub/GitLab có lịch sử commit đều đặn của tất cả thành viên (4–5 SV).
   - Link bảng quản trị Jira Software / Trello (nếu có).
   - Video demo thực tế dài 3–5 phút chứng minh đúng phạm vi MVP đã cam kết.

---

## 3. Quy chuẩn Thể thức Văn bản Word (`.docx`) — Bắt buộc

- **Dung lượng:** **35 – 50 trang** nội dung chính *(không tính trang bìa, mục lục, danh mục thuật ngữ và phụ lục bảng tính đính kèm)*.
- **Font chữ:** `Arial` hoặc `Times New Roman` (thống nhất duy nhất 1 font cho toàn văn bản).
- **Cỡ chữ & Giãn dòng:** Nội dung chính **`11pt`**, giãn dòng **`1.15`**, `Space Before = 0pt`, `Space After = 4pt`.
- **Căn lề trang giấy (A4):**
  - Lề trên (Top): **`2.0 cm`** (`1134 DXA`)
  - Lề dưới (Bottom): **`2.0 cm`** (`1134 DXA`)
  - Lề trái (Left — đóng gáy): **`3.0 cm`** (`1701 DXA`)
  - Lề phải (Right): **`2.0 cm`** (`1134 DXA`)
- **Đánh số trang:** Tự động ở **Footer** (góc phải hoặc chính giữa trang).
- **Hệ thống Tiêu đề & Mục lục tự động:** Bắt buộc dùng chuẩn `Heading 1`, `Heading 2`, `Heading 3` (`outlineLevel` đúng cấp) để sinh:
  1. Mục lục tự động (Table of Contents)
  2. Danh mục bảng biểu tự động (List of Tables)
  3. Danh mục hình vẽ tự động (List of Figures)
- **Bảng biểu & Sơ đồ:** Đánh số theo chương và có tiêu đề rõ ràng (ví dụ: *`Bảng 2.3: Bảng tính chỉ số CPM`*, *`Hình 3.1: Sơ đồ dòng chảy truy vết`*), kèm **nguồn dẫn hoặc diễn giải phân tích cụ thể** ngay dưới bảng/hình.

---

## 4. Khung Cấu trúc 4 Chương & Ngân sách Trang

1. **Lời mở đầu (2 – 3 trang):** Tính cấp thiết; Mục tiêu nghiệp vụ + PMBOK; Đối tượng, phạm vi MVP (12–16 tuần, nguồn lực giả định); Luận giải mô hình **Lai ghép (Hybrid)**: vỏ Waterfall (tiến độ, ngân sách, hợp đồng) + lõi Agile Scrum (phát triển tính năng).
2. **Chương 1 — Khởi tạo Dự án & Quản trị Chiến lược (6 – 8 trang):**
   - `1.1` Khảo sát hiện trạng, quy trình nghiệp vụ & **Pain Points**.
   - `1.2` Thẩm định đề án bằng **Mô hình WSM** (`4–6` tiêu chí chiến lược, công thức $S = \sum w_i r_{ij}$, tổng trọng số $\sum w_i = 1$).
   - `1.3` **Project Charter v1.0**: Mục tiêu **SMART**, Product Vision, biên ngân sách trần, ranh giới rủi ro *(bắt buộc ranh giới an toàn dữ liệu & phi giao dịch nếu có AI)*.
   - `1.4` **Stakeholder Register** + Ma trận **Power-Interest Grid (4 nhóm)** + **Ma trận RACI** *(quy tắc cứng: **duy nhất 1 chữ `'A'`** trên mỗi hàng công việc)*.
3. **Chương 2 — Thiết lập Hệ thống Đường cơ sở — Baselines (10 – 12 trang):**
   - `2.1` **Scope Baseline**: Scope Statement, In-Scope vs. Out-of-Scope, MVP theo **MoSCoW**, **WBS 3 cấp** tuân thủ **Quy tắc 100%** (tối thiểu **20–30 gói công việc cấp 3**, đủ cả gói phi chức năng/ngầm) + **Từ điển WBS**.
   - `2.2` **Schedule Baseline & CPM**: Danh mục công việc & tiền nhiệm, **sơ đồ mạng AON**, tính toán **CPM hai chiều** đầy đủ `ES, EF, LS, LF, Total Float, Free Float`, xác định **Đường găng (`TF = 0`)** và cố định trên **Gantt Chart**.
   - `2.3` **Cost Baseline & PERT**: Ước lượng **PERT 3 điểm** ($O, M, P \rightarrow E, \sigma$, phương sai Gaussian $\sigma^2$), bảng đơn giá **Resource Rate Card**, dự toán ngân sách chi tiết và **Đường cong S-Curve** tích lũy dòng tiền.
4. **Chương 3 — Vận hành Thực thi Agile & Quản trị Rủi ro (10 – 12 trang):**
   - `3.1` Chuyển hóa WBS → **Backlog phân tầng** (`Epics → User Stories` theo cú pháp **BDD `Given - When - Then`** `→ Tasks`), **DoR / DoD**, mô tả chu kỳ Sprint.
   - `3.2` **Resource Leveling**: Biểu đồ tải nhân sự (**Histogram**), phát hiện điểm nghẽn quá tải (`> 100% capacity`), giải pháp **San bằng (Leveling)** / **Làm mịn (Smoothing)** dựa trên Total Float, **áp dụng hệ số phạt thay đổi vai trò $\eta = 1.25$**.
   - `3.3` **Change Control & Feature Swapping**: Quy trình qua Hội đồng **CCB**, áp dụng nguyên tắc **"Một vào – Một ra"** ($\sum \text{SP}_{\text{vào}} \le \sum \text{SP}_{\text{ra}}$) để bảo vệ ngân sách & deadline.
   - `3.4` **RAID Log, EMV & ADRs**: Sổ RAID đầy đủ 4 hiện vật (Risks, Assumptions, Issues, Dependencies), ma trận rủi ro **P-I 5×5**, quỹ dự phòng **$\text{EMV} = P \times L$**, và **tối thiểu 3–5 bản ghi kiến trúc ADR**.
5. **Chương 4 — Đảm bảo Chất lượng, Bàn giao & Đóng Dự án (6 – 8 trang):**
   - `4.1` Kế hoạch QA (Unit Test, Integration Test, Security Audit) + **Defect Triage Log chuẩn IEEE (`Sev 1` – `Sev 4`)** gắn quy chuẩn chặn Cổng.
   - `4.2` **UAT** với tối thiểu **3 nhóm Personas** (yêu cầu **`Pass Rate >= 95%`**, **`0 lỗi Sev 1/2 còn mở`**) + đánh giá điều kiện xuất xưởng **Stage Gate G5**.
   - `4.3` **BAU Runbooks**: Hướng dẫn cài đặt, nạp/cập nhật dữ liệu, kịch bản ứng phó sự cố khẩn cấp & cơ chế **Rollback `< 8–10 phút`**.
   - `4.4` **Project Closing Report**: Đánh giá mục tiêu SMART, phân tích hiệu suất **Tam giác ràng buộc**, biên bản bàn giao tài sản và **3–5 bài học kinh nghiệm OPA** theo kỹ thuật **5 Whys**.
6. **Kết luận & Phụ lục (2 – 3 trang):** Tổng kết, tự đánh giá ưu/nhược điểm; Tài liệu tham khảo chuẩn **IEEE/APA**; Phụ lục link Git, ảnh chụp giao diện thực tế, bảng **phân công & đóng góp %** từng thành viên.

---

## 5. Quy trình Thực thi Bắt buộc: **Excel-First & Cổng Kiểm định TC5**

> Không bao giờ viết số liệu thẳng vào Word trước khi có Excel!

1. **Khảo sát dự án thật:** Đọc mã nguồn (ví dụ `martech100_be`, `martech100_fe`), commit Git, tài liệu hướng dẫn và ảnh chụp giao diện thực tế để bám sát chức năng, tech stack, schema DB và số lượng thành viên.
2. **Dựng bảng tính Excel trước (`xlsx`):** Lập đầy đủ 9–10 sheet công thức động, liên kết chéo nhau từ **WBS → CPM → PERT/Ngân sách → Leveling → Backlog → EMV → Defect/UAT** (xem chi tiết tại [references/rubric-and-formulas.md](references/rubric-and-formulas.md)). Chạy LibreOffice/script kiểm tra **0 lỗi công thức (`#REF!`, `#DIV/0!`, `#VALUE!`, `#NAME?`)**.
3. **Vẽ sơ đồ & thu thập minh chứng:** Dùng `mermaid-diagrams` và `c4-architecture` vẽ WBS, AON, Gantt, C4, Sequence, ERD, RAID/Flowchart và xuất ảnh sắc nét (≥150–200 DPI). Chụp ảnh giao diện thật cho phần Phụ lục & UAT.
4. **Soạn báo cáo Word (`docx`):** Đổ số liệu trực tiếp từ Excel đã kiểm chứng, tuân thủ 100% font/cỡ/lề/Heading ở Mục 3.
5. **Cổng Kiểm định Nhất quán Chéo (TC5 Gate) & Xuất PDF kiểm tra trực quan:**
   - Số gói WBS cấp 3 == số hoạt động trong CPM == số dòng PERT/Ngân sách == phạm vi ánh xạ Product Backlog == đối soát Closing Report.
   - Đếm đúng **1 chữ `'A'`** trên mọi dòng RACI.
   - Tổng dung lượng nội dung chính nằm trong khoảng **35–50 trang**.
   - Xuất PDF bằng LibreOffice + convert ảnh trang bằng `pdftoppm` và kiểm tra trực quan lề, bảng, hình, TOC, đánh số trang trước khi bàn giao.

Đọc [references/rubric-and-formulas.md](references/rubric-and-formulas.md) trước khi lập bảng tính Excel hoặc tự chấm điểm báo cáo.
