"use client";

/**
 * Client-side .xlsx export. SheetJS (`xlsx`) is only ever used here to
 * *write* workbooks we build ourselves — never to parse a file a user
 * uploads — so the package's known read-path vulnerabilities (prototype
 * pollution / ReDoS while parsing an attacker-controlled spreadsheet) don't
 * apply to this usage.
 */
import * as XLSX from "xlsx";

export type ExcelSheet = {
  name: string;
  rows: Record<string, unknown>[];
  columnWidths?: Record<string, number>;
  autoFilter?: boolean;
};

/** Excel sheet names: max 31 chars, no \ / ? * [ ]. */
function sanitizeSheetName(name: string): string {
  return name.replace(/[\\/?*[\]]/g, " ").slice(0, 31);
}

function widthFor(value: unknown): number {
  if (value instanceof Date) return 19;
  return Math.min(60, Math.max(8, String(value ?? "").length + 2));
}

export function downloadWorkbook(filename: string, sheets: ExcelSheet[]): void {
  const workbook = XLSX.utils.book_new();

  for (const sheet of sheets) {
    const worksheet = XLSX.utils.json_to_sheet(sheet.rows);
    for (const address of Object.keys(worksheet)) {
      if (!address.startsWith("!") && worksheet[address]?.v instanceof Date) {
        worksheet[address].z = "dd/mm/yyyy hh:mm";
      }
    }
    const headers = Array.from(new Set(sheet.rows.flatMap((row) => Object.keys(row))));
    worksheet["!cols"] = headers.map((header) => ({
      wch: sheet.columnWidths?.[header]
        ?? Math.max(widthFor(header), ...sheet.rows.map((row) => widthFor(row[header]))),
    }));
    if (sheet.autoFilter !== false && worksheet["!ref"] && sheet.rows.length > 0) {
      worksheet["!autofilter"] = { ref: worksheet["!ref"] };
    }
    XLSX.utils.book_append_sheet(workbook, worksheet, sanitizeSheetName(sheet.name));
  }

  workbook.Props = {
    Title: filename,
    Subject: "Báo cáo dữ liệu Martech100",
    Author: "Martech100",
    CreatedDate: new Date(),
  };
  XLSX.writeFile(workbook, filename.endsWith(".xlsx") ? filename : `${filename}.xlsx`, {
    compression: true,
    cellDates: true,
  });
}

export function timestampForFilename(date = new Date()): string {
  return new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  })
    .format(date)
    .replace(/\//g, "-");
}
