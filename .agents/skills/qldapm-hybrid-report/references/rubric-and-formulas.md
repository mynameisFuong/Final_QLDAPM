# Rubric ABET/AUN-QA, Công thức Excel, Mốc nộp & Bản đồ Hồ sơ mẫu

Tài liệu tham chiếu chi tiết cho skill `qldapm-hybrid-report`. Dùng khi thiết kế workbook `[MãLớp]_[NhómX]_SoLieuQuanTri.xlsx` và rà soát báo cáo theo thang điểm **10.0**.

---

## 1. Bảng Rubric 6 Tiêu chuẩn (Mục tiêu mức Xuất sắc — A/A+)

| Tiêu chuẩn | Trọng số / Điểm | Điều kiện đạt mức Xuất sắc (A/A+) |
| --- | :---: | --- |
| **TC1: Khởi tạo & Quản trị Chiến lược** | **15% (`1.4–1.5`)** | Khảo sát sâu, rõ Pain Points; WSM chặt chẽ có trọng số khoa học; Charter v1.0 có SMART hoàn chỉnh, Product Vision sắc sảo, ranh giới an toàn dữ liệu rõ; RACI **duy nhất 1 `'A'`** mỗi việc. |
| **TC2: Ba Đường cơ sở (Baselines)** | **25% (`2.3–2.5`)** | WBS 3 cấp tuân thủ Quy tắc 100% (≥20–30 gói L3, đủ phi chức năng/ngầm) + Từ điển WBS; CPM/AON tính chính xác 100% `ES, EF, LS, LF, Total Float, Free Float`, đúng Đường găng & ngày hoàn thành; PERT 3 điểm có phương sai Gaussian; Ngân sách & S-Curve chuẩn xác. |
| **TC3: Vận hành Agile, Thay đổi & Rủi ro** | **25% (`2.3–2.5`)** | Backlog phân tầng chuẩn, User Story viết đúng **BDD (`Given-When-Then`)**; DoR & DoD rõ ràng; Histogram phát hiện quá tải (`>100%`) và san bằng (Leveling) khoa học **có áp dụng $\eta = 1.25$**; Change Control áp dụng **Feature Swapping** ($\sum \text{SP vào} \le \sum \text{SP ra}$); RAID Log đủ 4 hiện vật; quỹ EMV chính xác; **3–5 ADR** chuẩn mực. |
| **TC4: QA, UAT & Đóng dự án** | **15% (`1.4–1.5`)** | Kế hoạch QA toàn diện; Defect Triage Log chuẩn IEEE (`Sev 1–4`); UAT đa dạng theo ≥3 Personas đạt **`Pass Rate >= 95%`**, **`0 lỗi Sev 1/2` mở**; checklist Cổng G5; BAU Runbooks chi tiết có kịch bản Rollback `< 8–10 phút`; Closing Report tổng kết đủ tam giác ràng buộc + **3–5 bài học OPA theo 5 Whys**. |
| **TC5: Nhất quán Số liệu & Kỷ luật Hồ sơ** | **10% (`0.9–1.0`)** | Số liệu nhất quán **100%** xuyên suốt `WBS → CPM → Dự toán/PERT → Backlog → Closing Report`; thể thức chuẩn (Arial/TNR 11pt, giãn dòng 1.15, lề T2/B2/L3/R2 cm, 35–50 trang nội dung); không lỗi chính tả; TOC/LOT/LOF & trích dẫn IEEE/APA chuẩn. |
| **TC6: Minh chứng Kỹ thuật, Excel & Demo** | **10% (`0.9–1.0`)** | Excel **100% công thức động** (0 số chết); kho Git có lịch sử commit đều đặn của tất cả thành viên; video demo 3–5 phút mượt mà đúng phạm vi MVP cam kết. |

---

## 2. Thiết kế Sheet & Công thức Excel Bắt buộc (`[MãLớp]_[NhómX]_SoLieuQuanTri.xlsx`)

Mọi sheet tính toán phải dùng công thức Excel động (`SUM`, `AVERAGE`, `SQRT`, `IF`, `MAX`, `MIN`, `COUNTIF`, `SUMPRODUCT`, `INDEX/MATCH` hoặc `VLOOKUP`):

| STT | Tên Sheet đề xuất | Nội dung & Công thức cốt lõi |
| :---: | --- | --- |
| 1 | `00_TongQuan` | Bảng điều khiển (KPI summary) kéo động từ các sheet sau + kiểm tra chéo TC5 (`=IF(AND(...),"ĐẠT","CẦN SỬA")`). |
| 2 | `01_WSM` | 4–6 tiêu chí chiến lược, trọng số `w_i` (`=SUM(...)` phải bằng `1.00`), điểm `r_ij`, tổng điểm `=SUMPRODUCT(weight_range, score_range)`. |
| 3 | `02_RACI` | Danh mục đầu việc × vai trò. Cột kiểm tra bắt buộc: `=IF(COUNTIF(row_range,"A")=1,"OK","LỖI A")`. |
| 4 | `03_WBS` | Cấu trúc WBS 3 cấp (≥20–30 gói L3), `% đóng góp` cha/con (`=SUM(...)` = `100%` — Quy tắc 100%). |
| 5 | `04_PERT_3Point` | `O, M, P` cho từng gói WBS L3 → `E = (O + 4*M + P)/6`, `σ = (P - O)/6`, `Var = σ^2`. Tổng dự án: `E_total = SUM(E)`, `σ_total = SQRT(SUM(Var))`. Xác suất Gaussian: `NORM.DIST` / `NORM.S.DIST` nếu tính mốc cam kết. |
| 6 | `05_CPM_AON_Gantt` | Duration (kéo từ `E` làm tròn), `ES = MAX(EF của các tiền nhiệm)` (hoặc `0`), `EF = ES + D`, `LF = MIN(LS của các kế nhiệm)` (hoặc `MAX(EF)` toàn dự án), `LS = LF - D`, `Total Float (TF) = LS - ES`, `Free Float (FF) = MIN(ES kế nhiệm) - EF`, cờ Đường găng `=IF(TF=0,"GĂNG","")`. Biểu đồ Gantt bằng Conditional Formatting. |
| 7 | `06_RateCard_Budget_SCurve` | Bảng đơn giá giờ công nội bộ (`Rate Card`), chi phí từng gói (`=Hours * Rate`), dự toán chi tiết, tích lũy dòng tiền theo tuần/Sprint (`PV` lũy kế, `%` lũy kế) vẽ biểu đồ **S-Curve**. |
| 8 | `07_Resource_Leveling` | Tải nhân sự theo tuần trước/sau cân bằng (`% Capacity = Assigned_Hours / Max_Hours`). Áp dụng **hệ số phạt đổi vai trò**: `=IF(IsRoleSwapped, Base_Hours * 1.25, Base_Hours)`. Biểu đồ Histogram trước vs. sau Leveling. |
| 9 | `08_Backlog_ChangeControl` | Ánh xạ WBS → Epic → User Story (`BDD`) → Story Points (`SP`) → Sprint. Bảng **Feature Swapping**: `=IF(SUM(SP_in)<=SUM(SP_out),"DUYỆT ĐƯỢC","VƯỢT SP")`. |
| 10 | `09_RAID_EMV` | Đầy đủ 4 phần `Risks, Assumptions, Issues, Dependencies`; ma trận `P-I 5x5` (`Score = P * I`); `EMV = P_prob * Impact_Cost`; Tổng quỹ dự phòng `=SUM(EMV)`. |
| 11 | `10_Defect_Triage_UAT` | Sổ lỗi IEEE `Sev 1–4` (`COUNTIF` theo mức độ & trạng thái `Open/Closed`); Kịch bản UAT theo ≥3 Personas; `Pass Rate = COUNTIF(Status,"Pass") / COUNTA(Status)`; Cổng G5: `=IF(AND(PassRate>=0.95, OpenSev12=0),"PASS G5","HOLD")`. |

*(Ghi chú: Có thể tách `06_RateCard` & `07_SCurve` hoặc gộp gọn miễn đủ 100% mô hình và công thức sống.)*

---

## 3. Kế hoạch 4 Chặng Kiểm tra Tiến độ (Milestones)

| Chặng | Thời điểm | Sản phẩm cần nộp | Cổng đánh giá |
| --- | :---: | --- | --- |
| **Chặng 1** | Tuần 4 | Đề xuất đề tài, Khảo sát hiện trạng, WSM, Project Charter v1.0, Ma trận RACI | Duyệt đề tài (**Cổng G0**) |
| **Chặng 2** | Tuần 8 | Scope Statement, WBS 100% 3 cấp, Từ điển WBS, Bảng tính CPM/AON, Gantt, Dự toán PERT | Duyệt Baselines (**Cổng G1**) |
| **Chặng 3** | Tuần 12 | Backlog phân tầng, Cân bằng tải nhân sự, Sổ RAID Log, Quỹ EMV, Các bản ghi kiến trúc ADR | Kiểm tra Thực thi Agile |
| **Chặng 4** | Tuần 15 | Báo cáo Word hoàn chỉnh, Excel đầy đủ công thức, Báo cáo UAT, Video Demo sản phẩm | Nộp chính thức & Vấn đáp |

---

## 4. Ánh xạ Bộ Hồ sơ Mẫu Chuẩn (37 hiện vật — Project TROLYAI)

- **Khởi tạo:** `01.1_Project_Charter_v1.0.docx`, `01.2_Weighted_Scoring_Model.xlsx`, `01.4_RACI_Matrix_Detailed.xlsx`
- **Đường cơ sở:** `02.1_Project_Scope_Statement.docx`, `02.2_WBS_&_WBS_Dictionary.docx`, `03.1_Schedule_Baseline_CPM_AON.docx`, `03.2_Master_Gantt_Schedule.xlsx`, `04.1_PERT_3Point_Estimation.xlsx`, `04.2_Budget_Cost_Baseline_1.2B.xlsx`
- **Vận hành Agile:** `02.5_Product_Backlog_Export.xlsx`, `03.4_Resource_Loading_Leveling.xlsx`, `05.1_RAID_Log_v1.0.xlsx`, `05.2_Risk_Register_&_EMV_Reserve.xlsx`, `05.3_ADR_Architecture_Decision_Records.docx`
- **Nghiệm thu & Đóng dự án:** `06.5_Defect_Triage_Log_Sev1_Sev4.xlsx`, `06.6_UAT_Plan_&_Business_SignOff.docx`, `07.2_BAU_Ingestion_Runbook.docx`, `07.3_Incident_Response_Playbook.docx`, `07.6_Project_Closing_Report.docx`
- **Chỉ dẫn trung tâm:** `00_Cam_Nang_Huong_Dan_Doc_Va_Su_Dung_Bo_Ho_So.docx`

---

## 5. Checklist Rà soát Trước khi Nộp (Pre-Submission Gate)

- [ ] Dung lượng nội dung chính nằm trong **35–50 trang** (không tính bìa, mục lục, phụ lục).
- [ ] Font thống nhất `Arial` hoặc `Times New Roman`, `11pt`, giãn dòng `1.15`, Space Before `0pt`, Space After `4pt`.
- [ ] Lề chuẩn A4: Trên `2.0 cm`, Dưới `2.0 cm`, Trái `3.0 cm`, Phải `2.0 cm`; số trang Footer tự động.
- [ ] Có Mục lục tự động, Danh mục bảng biểu tự động, Danh mục hình vẽ tự động (tất cả bảng/hình đánh số `Bảng X.Y`, `Hình X.Y` kèm nguồn/diễn giải).
- [ ] RACI: mọi dòng có **đúng 1 chữ `'A'`**.
- [ ] WBS 3 cấp tuân thủ Quy tắc 100%, tối thiểu 20–30 gói L3 (có gói phi chức năng/bảo mật/QA/tài liệu).
- [ ] CPM tính đúng `ES, EF, LS, LF, Total Float, Free Float`, Đường găng `TF = 0`.
- [ ] PERT có `E, σ, Var` (Gaussian); Ngân sách có `Rate Card` & `S-Curve`.
- [ ] Leveling xử lý quá tải `>100%` bằng Total Float, áp dụng $\eta = 1.25$ khi đổi vai trò.
- [ ] Feature Swapping đảm bảo $\sum \text{SP vào} \le \sum \text{SP ra}$.
- [ ] RAID đủ 4 mục + ma trận P-I 5×5 + EMV + 3–5 ADR.
- [ ] Defect Triage IEEE Sev 1–4 + UAT ≥3 Personas (`Pass Rate >= 95%`, `0 Sev 1/2` mở) + Gate G5 + Runbooks (Rollback `< 8–10 phút`) + Closing Report (5 Whys, OPA).
- [ ] Excel 100% công thức động, không lỗi `#REF!`/`#DIV/0!`/`#VALUE!`/`#NAME?`.
- [ ] Số liệu khớp 100% giữa Word và Excel (TC5).
- [ ] Đúng tên tệp quy định và có link Git + bảng % đóng góp thành viên + tài liệu tham khảo IEEE/APA.
