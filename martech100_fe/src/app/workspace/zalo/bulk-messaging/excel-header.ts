export type HeaderReport = {
  worksheets: number;
  phoneColumns: number;
  messageColumns: number[];
  duplicateMessages: number[];
};

export const headerKey = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/\s/g, "");

export function classifyHeaders(
  headers: readonly unknown[],
  worksheets = 1,
): HeaderReport {
  let phoneColumns = 0;
  const messages = new Set<number>();
  const duplicateMessages = new Set<number>();
  for (const header of headers) {
    if (typeof header !== "string") continue;
    const key = headerKey(header);
    if (key === "sdt") {
      phoneColumns++;
      continue;
    }
    const match = /^tinnhan(\d+)$/.exec(key);
    if (!match) continue;
    const number = Number(match[1]);
    if (!Number.isInteger(number) || number < 1) continue;
    if (messages.has(number)) duplicateMessages.add(number);
    messages.add(number);
  }
  return {
    worksheets,
    phoneColumns,
    messageColumns: [...messages].sort((a, b) => a - b),
    duplicateMessages: [...duplicateMessages].sort((a, b) => a - b),
  };
}

export function describeHeaderProblem(report: HeaderReport): string | null {
  if (report.worksheets !== 1) return "Tệp phải có đúng một worksheet.";
  if (report.phoneColumns === 0) return "Tệp cần có cột SĐT ở hàng tiêu đề.";
  if (report.phoneColumns > 1)
    return "Tệp có nhiều cột SĐT, không xác định được cột khách hàng.";
  if (report.duplicateMessages.length)
    return `Tệp có nhiều cột Tin nhắn ${report.duplicateMessages.join(", ")}.`;
  if (report.messageColumns.length === 0)
    return "Không tìm thấy cột Tin nhắn 1, Tin nhắn 2… trong hàng tiêu đề.";
  return null;
}

export type ColumnMap = {
  phoneIndex: number;
  messages: Array<{ number: number; index: number }>;
};

export function locateColumns(headers: readonly unknown[]): ColumnMap {
  let phoneIndex = -1;
  const messages: ColumnMap["messages"] = [];
  headers.forEach((header, index) => {
    if (typeof header !== "string") return;
    const key = headerKey(header);
    if (key === "sdt") {
      if (phoneIndex < 0) phoneIndex = index;
      return;
    }
    const match = /^tinnhan(\d+)$/.exec(key);
    const number = match ? Number(match[1]) : 0;
    if (number >= 1 && !messages.some((entry) => entry.number === number))
      messages.push({ number, index });
  });
  messages.sort((a, b) => a.number - b.number);
  return { phoneIndex, messages };
}
