import {
  classifyHeaders,
  describeHeaderProblem,
  locateColumns,
} from "./excel-header";
import { cellRef } from "./excel-images";
import { normalizePhone, phoneCellText } from "./bulk-phone";

export const MAX_CUSTOMERS = 5_000;
export const MAX_IMAGES = 5_000;
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_TEXT_LENGTH = 4_000;

export type ImageAsset = {
  mime: string | null;
  size: number;
  bytes: ArrayBuffer;
};

export type SheetData = {
  worksheets: number;
  headers: unknown[];
  rows: Array<{ rowNumber: number; cells: unknown[] }>;
  images: Record<string, ImageAsset>;
  cellImages: Record<string, string[]>;
};

export type PlanPart =
  | { column: number; kind: "text"; text: string }
  | { column: number; kind: "image"; imageId: string };

export type PlanRow = {
  rowNumber: number;
  phone: string;
  parts: PlanPart[];
};

export type SheetPlan = {
  problem: string | null;
  contentProblem: string | null;
  messageColumns: number[];
  rows: PlanRow[];
  duplicates: number;
  duplicateRows: number[];
  invalid: Array<{ rowNumber: number; value: string }>;
  textMessages: number;
  imageMessages: number;
  uniqueImages: number;
  images: Record<string, ImageAsset>;
};

const MAX_LISTED = 5;

const formatMessage = (text: string) => text.replace(/\r\n?/g, "\n").trim();

const messageText = (value: unknown) =>
  formatMessage(
    typeof value === "string"
      ? value
      : typeof value === "number" || typeof value === "boolean"
        ? String(value)
        : "",
  );

export function planFromSheet(data: SheetData): SheetPlan {
  const report = classifyHeaders(data.headers, data.worksheets);
  const problem = describeHeaderProblem(report);
  const columns = locateColumns(data.headers);
  const plan: SheetPlan = {
    problem,
    contentProblem: null,
    messageColumns: columns.messages.map((entry) => entry.number),
    rows: [],
    duplicates: 0,
    duplicateRows: [],
    invalid: [],
    textMessages: 0,
    imageMessages: 0,
    uniqueImages: 0,
    images: data.images,
  };
  if (problem) return plan;
  const seen = new Set<string>();
  const used = new Set<string>();
  for (const { rowNumber, cells } of data.rows) {
    const raw = phoneCellText(cells[columns.phoneIndex]);
    const parts: PlanPart[] = [];
    let rowProblem: string | null = null;
    for (const { number, index } of columns.messages) {
      const text = messageText(cells[index]);
      if (text.trim()) {
        if (text.length > MAX_TEXT_LENGTH)
          rowProblem ??= `Tin nhắn ${number} dòng ${rowNumber} vượt ${MAX_TEXT_LENGTH.toLocaleString("vi-VN")} ký tự.`;
        parts.push({ column: number, kind: "text", text });
      }
      for (const imageId of data.cellImages[`${rowNumber}:${index}`] ?? []) {
        const asset = data.images[imageId];
        const ref = cellRef(index, rowNumber);
        if (!asset?.mime)
          rowProblem ??= `Ảnh ở ô ${ref} không được hỗ trợ (chỉ nhận JPEG, PNG, GIF, WebP).`;
        else if (asset.size > MAX_IMAGE_BYTES)
          rowProblem ??= `Ảnh ở ô ${ref} vượt 5 MB.`;
        parts.push({ column: number, kind: "image", imageId });
      }
    }
    if (!raw.trim() && !parts.length) continue;
    const phone = normalizePhone(raw);
    if (!phone) {
      plan.invalid.push({ rowNumber, value: raw.slice(0, 40) });
      continue;
    }
    if (seen.has(phone)) {
      plan.duplicates++;
      if (plan.duplicateRows.length < MAX_LISTED)
        plan.duplicateRows.push(rowNumber);
      continue;
    }
    seen.add(phone);
    plan.contentProblem ??= rowProblem;
    for (const part of parts) {
      if (part.kind === "text") plan.textMessages++;
      else {
        plan.imageMessages++;
        used.add(part.imageId);
      }
    }
    plan.rows.push({ rowNumber, phone, parts });
  }
  plan.uniqueImages = used.size;
  if (used.size > MAX_IMAGES)
    plan.contentProblem ??= `Tệp chứa quá ${MAX_IMAGES.toLocaleString("vi-VN")} ảnh khác nhau.`;
  return plan;
}

export function allocationSizes(total: number, parts: number): number[] {
  if (parts < 1) return [];
  const base = Math.floor(total / parts);
  const extra = total % parts;
  return Array.from({ length: parts }, (_, index) => base + (index < extra ? 1 : 0));
}

export function describePlanProblem(plan: SheetPlan): string | null {
  if (plan.problem) return plan.problem;
  if (!plan.rows.length) return "Tệp không có dòng khách hợp lệ.";
  if (plan.rows.length > MAX_CUSTOMERS)
    return `Tối đa ${MAX_CUSTOMERS.toLocaleString("vi-VN")} khách mỗi chiến dịch.`;
  return plan.contentProblem;
}
