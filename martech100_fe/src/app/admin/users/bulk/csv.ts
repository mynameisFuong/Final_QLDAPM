/**
 * Minimal RFC4180-ish CSV parser (quoted fields, escaped "" quotes).
 * Hand-rolled on purpose: this only ever reads plain text the browser
 * already decoded, so there's no binary-format parser in the loop.
 */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (inQuotes) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
      continue;
    }

    if (char === '"') {
      inQuotes = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\r") {
      // ignore, \n (or end of text) closes the row
    } else if (char === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += char;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((cells) => !(cells.length === 1 && cells[0].trim() === ""));
}

const HEADER_ALIASES: Record<string, string[]> = {
  username: ["username", "tên đăng nhập", "ten dang nhap"],
  email: ["email"],
  password: ["password", "mật khẩu", "mat khau"],
  role: ["role", "vai trò", "vai tro"],
};

export type ParsedUserRow = { username: string; email: string; password: string; role: string };

/** Detects an optional header row by matching known column names (case-insensitive). */
export function tableToUserRows(table: string[][]): ParsedUserRow[] {
  if (table.length === 0) return [];

  const firstRow = table[0].map((cell) => cell.trim().toLowerCase());
  const columnIndex: Record<string, number> = {};
  for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
    const index = firstRow.findIndex((cell) => aliases.includes(cell));
    if (index !== -1) columnIndex[field] = index;
  }
  const hasHeader = columnIndex.username !== undefined && columnIndex.email !== undefined;
  const dataRows = hasHeader ? table.slice(1) : table;

  const usernameIdx = columnIndex.username ?? 0;
  const emailIdx = columnIndex.email ?? 1;
  const passwordIdx = columnIndex.password ?? 2;
  const roleIdx = columnIndex.role ?? 3;

  return dataRows
    .filter((cells) => cells.some((cell) => cell.trim() !== ""))
    .map((cells) => ({
      username: (cells[usernameIdx] ?? "").trim(),
      email: (cells[emailIdx] ?? "").trim(),
      password: (cells[passwordIdx] ?? "").trim(),
      role: (cells[roleIdx] ?? "").trim().toLowerCase(),
    }));
}

export function csvToUserRows(text: string): ParsedUserRow[] {
  return tableToUserRows(parseCsv(text));
}
