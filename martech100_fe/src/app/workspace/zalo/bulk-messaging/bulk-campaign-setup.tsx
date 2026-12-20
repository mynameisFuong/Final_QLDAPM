"use client";

import { useMemo, useState, type FormEvent } from "react";
import {
  ArrowDownToLine,
  ArrowRight,
  Check,
  ChevronDown,
  CircleAlert,
  FileSpreadsheet,
  LoaderCircle,
  UploadCloud,
  X,
} from "lucide-react";
import { BulkAccountPicker } from "./bulk-account-picker";
import {
  allocationSizes,
  describePlanProblem,
  type SheetPlan,
} from "./excel-plan";
import type { BulkAccountsState } from "./use-bulk-accounts";
import type { CreateInput } from "./use-bulk-messaging";
import type { useExcelPlan } from "./use-excel-plan";
import { useWorkbookDownload } from "./use-workbook-download";
import styles from "./bulk-messaging.module.css";

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MIN_INTERVAL_SECONDS = 10;
const MAX_INTERVAL_SECONDS = 3600;
const MAX_LISTED_COLUMNS = 8;
type Props = {
  accounts: BulkAccountsState;
  plan: ReturnType<typeof useExcelPlan>;
  importing: boolean;
  locked: boolean;
  onCreate: (input: CreateInput) => void;
};

function PlanSummary({ plan }: { plan: SheetPlan }) {
  const tiles = [
    { label: "Khách hợp lệ", value: plan.rows.length, tone: "" },
    { label: "SĐT trùng đã gộp", value: plan.duplicates, tone: plan.duplicates ? styles.planWarn : "" },
    { label: "SĐT sai bị bỏ qua", value: plan.invalid.length, tone: plan.invalid.length ? styles.planBad : "" },
    { label: "Tin văn bản", value: plan.textMessages, tone: "" },
    { label: "Ảnh sẽ gửi", value: plan.imageMessages, tone: "" },
    { label: "Ảnh khác nhau", value: plan.uniqueImages, tone: "" },
  ];
  return (
    <>
      <ul className={styles.planStats} aria-label="Tóm tắt danh sách khách">
        {tiles.map((tile) => (
          <li key={tile.label} className={tile.tone}>
            <strong>{tile.value.toLocaleString("vi-VN")}</strong>
            {tile.label}
          </li>
        ))}
      </ul>
      {!plan.problem && (
        <p className={styles.fileInfo}>
          <Check size={13} />
          <span>
            {plan.messageColumns.length} cột tin nhắn:{" "}
            {plan.messageColumns
              .slice(0, MAX_LISTED_COLUMNS)
              .map((column) => `Tin ${column}`)
              .join(" → ")}
            {plan.messageColumns.length > MAX_LISTED_COLUMNS && " …"}. Văn bản
            và ảnh nhúng được gửi đúng thứ tự cột; ô trống được bỏ qua.
          </span>
        </p>
      )}
    </>
  );
}

export function BulkCampaignSetup({
  accounts,
  plan: planState,
  importing,
  locked,
  onCreate,
}: Props) {
  const { state, choose, clear } = planState;
  const [name, setName] = useState("");
  const [interval, setIntervalValue] = useState("30");
  const [fileError, setFileError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const template = useWorkbookDownload();
  const disabled = importing || locked;
  const seconds = Number(interval);
  const validInterval =
    Number.isInteger(seconds) &&
    seconds >= MIN_INTERVAL_SECONDS &&
    seconds <= MAX_INTERVAL_SECONDS;

  const targets = useMemo(
    () =>
      accounts.accounts.filter(
        (account) =>
          account.connected && accounts.selected.includes(account.accountId),
      ),
    [accounts.accounts, accounts.selected],
  );
  const plan = state.status === "ready" ? state.plan : null;
  const planProblem = plan ? describePlanProblem(plan) : null;
  const sizes = useMemo(
    () => (plan && !planProblem ? allocationSizes(plan.rows.length, targets.length) : []),
    [plan, planProblem, targets.length],
  );
  const shares = useMemo(
    () => Object.fromEntries(targets.map((account, index) => [account.accountId, sizes[index] ?? 0])),
    [targets, sizes],
  );
  const ready =
    !!plan &&
    !planProblem &&
    targets.length > 0 &&
    !!name.trim() &&
    validInterval;

  function chooseFile(next?: File) {
    if (!next) return;
    setFileError(null);
    if (!/\.xlsx$/i.test(next.name))
      return setFileError("Vui lòng chọn tệp Excel .xlsx.");
    if (!next.size || next.size > MAX_FILE_BYTES)
      return setFileError("Tệp phải có dữ liệu và không vượt quá 5 MB.");
    if (!name.trim()) setName(next.name.replace(/\.xlsx$/i, "").slice(0, 100));
    void choose(next);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (state.status !== "ready" || !ready || disabled) return;
    onCreate({
      file: state.file,
      name,
      intervalMs: seconds * 1000,
      accountIds: targets.map((account) => account.accountId),
    });
  }

  const problem =
    fileError ??
    (state.status === "error" ? state.message : null) ??
    planProblem ??
    template.error;

  return (
    <>
      <BulkAccountPicker
        accounts={accounts}
        disabled={disabled}
        shares={shares}
      />
      <form
        onSubmit={submit}
        className={styles.section}
        aria-labelledby="import-heading"
      >
        <div className={styles.sectionTitle}>
          <h2 id="import-heading">Danh sách & nội dung</h2>
        </div>
        <p className={styles.help}>
          Chỉ cần cột SĐT. Các cột Tin nhắn 1, 2… N được tự động nhận diện; khách
          được chia đều cho các nick đã chọn.
        </p>
        <label
          className={`${styles.dropzone} ${dragging ? styles.dragging : ""} ${disabled ? styles.disabled : ""}`}
          onDragOver={(event) => {
            event.preventDefault();
            if (!disabled) setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            if (!disabled) chooseFile(event.dataTransfer.files[0]);
          }}
        >
          <span className={styles.uploadIcon}>
            {state.status === "idle" ? (
              <UploadCloud size={25} />
            ) : (
              <FileSpreadsheet size={25} />
            )}
          </span>
          <strong>
            {state.status === "idle" ? "Kéo thả hoặc chọn tệp Excel" : state.file.name}
          </strong>
          <span>
            {state.status === "idle"
              ? ".xlsx · Tối đa 5 MB"
              : `${(state.file.size / 1024).toFixed(0)} KB · Bấm để đổi tệp`}
          </span>
          <input
            type="file"
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            disabled={disabled}
            onChange={(event) => {
              chooseFile(event.target.files?.[0]);
              event.target.value = "";
            }}
          />
        </label>
        {state.status !== "idle" && !disabled && (
          <button
            type="button"
            onClick={() => {
              setFileError(null);
              clear();
            }}
            className={styles.removeFile}
          >
            <X size={13} /> Bỏ tệp đã chọn
          </button>
        )}
        {state.status === "reading" && (
          <p className={styles.fileInfo}>
            <LoaderCircle size={13} className={styles.spin} /> Đang đọc và chia
            danh sách…
          </p>
        )}
        {plan && <PlanSummary plan={plan} />}
        {problem && (
          <p className={styles.fieldError} role="alert">
            <CircleAlert size={12} /> {problem}
          </p>
        )}
        <button
          type="button"
          disabled={template.busy}
          onClick={() =>
            void template.download("/template", "zalo-mau-khach-hang.xlsx")
          }
          className={styles.textLink}
        >
          <ArrowDownToLine size={14} /> Tải Excel mẫu đúng định dạng
        </button>
        <label className={styles.field}>
          Tên chiến dịch
          <input
            value={name}
            maxLength={100}
            disabled={disabled}
            onChange={(event) => setName(event.target.value)}
            placeholder="Đặt tên để dễ theo dõi"
            required
          />
        </label>
        <details className={styles.options}>
          <summary>
            Tùy chỉnh gửi <ChevronDown size={15} />
          </summary>
          <div>
            <p className={styles.help}>
              Gửi theo số thứ tự trên tiêu đề Tin nhắn N, bỏ qua ô trống. Mỗi
              nick chạy độc lập theo khoảng cách bên dưới.
            </p>
            <label className={styles.field}>
              Khoảng cách thao tác (giây)
              <input
                type="number"
                min={MIN_INTERVAL_SECONDS}
                max={MAX_INTERVAL_SECONDS}
                step={1}
                value={interval}
                disabled={disabled}
                onChange={(event) => setIntervalValue(event.target.value)}
                required
              />
              <span className={styles.help}>
                Từ 10 đến 3.600 giây; mặc định 30 giây. Hệ thống tự giãn ngẫu
                nhiên, nghỉ 3 phút mỗi 15 khách và giữ ngưỡng an toàn tìm SĐT
                theo chính sách Zalo.
              </span>
            </label>
          </div>
        </details>
        <button
          type="submit"
          disabled={disabled || !ready}
          className={styles.primary}
        >
          {importing ? (
            <LoaderCircle size={17} className={styles.spin} />
          ) : (
            <FileSpreadsheet size={17} />
          )}
          {importing
            ? "Đang tạo chiến dịch…"
            : `Tạo chiến dịch${targets.length > 1 ? ` · ${targets.length} nick` : ""}`}
          <ArrowRight size={16} />
        </button>
        <p className={styles.submitNote}>
          {locked
            ? "Hủy hoặc hoàn tất chiến dịch hiện tại để tạo chiến dịch mới."
            : targets.length === 0
              ? "Chọn ít nhất một nick Zalo để gửi."
              : "Tạo chiến dịch chỉ tạo bản nháp. Bạn xem trước rồi chủ động bấm Gửi."}
        </p>
      </form>
    </>
  );
}
