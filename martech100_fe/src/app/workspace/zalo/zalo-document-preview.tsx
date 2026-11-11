"use client";

import { useEffect, useState } from "react";

type Content = { paragraphs: string[] } | { rows: string[][]; sheet: string };
const MAX_XML_BYTES = 2 * 1024 * 1024;

function checkSpreadsheetArchive(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer),
    view = new DataView(buffer);
  for (
    let end = bytes.length - 22;
    end >= Math.max(0, bytes.length - 65557);
    end--
  ) {
    if (view.getUint32(end, true) !== 0x06054b50) continue;
    const count = view.getUint16(end + 10, true);
    if (count > 10000) break;
    let offset = view.getUint32(end + 16, true),
      total = 0;
    for (let i = 0; i < count; i++) {
      if (offset + 46 > end || view.getUint32(offset, true) !== 0x02014b50)
        throw new Error("Cấu trúc bảng tính không hợp lệ.");
      total += view.getUint32(offset + 24, true);
      if (total > 32 * 1024 * 1024 || view.getUint16(offset + 8, true) & 1)
        throw new Error(
          "Bảng tính nén quá lớn hoặc được mã hóa; hãy mở tệp gốc.",
        );
      offset +=
        46 +
        view.getUint16(offset + 28, true) +
        view.getUint16(offset + 30, true) +
        view.getUint16(offset + 32, true);
    }
    if (offset === end) return;
    break;
  }
  throw new Error("Không hỗ trợ xem trước bảng tính này.");
}

/** Read only the required DOCX entry. Never extract paths or insert HTML. */
async function wordText(file: File): Promise<string[]> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const view = new DataView(bytes.buffer);
  let directory = -1,
    entries = 0;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      directory = view.getUint32(i + 16, true);
      entries = view.getUint16(i + 10, true);
      break;
    }
  }
  if (directory < 0 || entries > 10000)
    throw new Error("Tệp Word không hợp lệ.");
  for (let i = 0, offset = directory; i < entries; i++) {
    if (
      offset + 46 > bytes.length ||
      view.getUint32(offset, true) !== 0x02014b50
    )
      break;
    const nameSize = view.getUint16(offset + 28, true);
    const next =
      offset +
      46 +
      nameSize +
      view.getUint16(offset + 30, true) +
      view.getUint16(offset + 32, true);
    if (next > bytes.length) break;
    const name = new TextDecoder().decode(
      bytes.subarray(offset + 46, offset + 46 + nameSize),
    );
    if (name === "word/document.xml") {
      const size = view.getUint32(offset + 24, true),
        compressed = view.getUint32(offset + 20, true);
      const method = view.getUint16(offset + 10, true),
        local = view.getUint32(offset + 42, true);
      if (
        size > MAX_XML_BYTES ||
        compressed > MAX_XML_BYTES ||
        local + 30 > bytes.length ||
        view.getUint16(offset + 8, true) & 1 ||
        view.getUint32(local, true) !== 0x04034b50
      )
        break;
      const start =
        local +
        30 +
        view.getUint16(local + 26, true) +
        view.getUint16(local + 28, true);
      if (start + compressed > bytes.length || ![0, 8].includes(method)) break;
      const blob = new Blob([bytes.slice(start, start + compressed)]);
      let stream: ReadableStream<Uint8Array>;
      try {
        stream =
          method === 8
            ? blob.stream().pipeThrough(new DecompressionStream("deflate-raw"))
            : blob.stream();
      } catch {
        throw new Error(
          "Trình duyệt này chưa hỗ trợ xem nội dung Word. Bạn vẫn có thể mở hoặc gửi tệp gốc.",
        );
      }
      const reader = stream.getReader();
      const chunks: Uint8Array[] = [];
      let length = 0;
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          length += value.length;
          if (length > MAX_XML_BYTES)
            throw new Error("Nội dung Word quá lớn để xem trước.");
          chunks.push(value);
        }
      } finally {
        await reader.cancel();
        reader.releaseLock();
      }
      const xmlBytes = new Uint8Array(length);
      let position = 0;
      for (const chunk of chunks) {
        xmlBytes.set(chunk, position);
        position += chunk.length;
      }
      const xml = new DOMParser().parseFromString(
        new TextDecoder("utf-8", { fatal: true }).decode(xmlBytes),
        "application/xml",
      );
      if (xml.querySelector("parsererror") || xml.doctype)
        throw new Error("Không đọc được nội dung Word.");
      return Array.from(xml.getElementsByTagNameNS("*", "p"))
        .slice(0, 200)
        .map((paragraph) =>
          Array.from(paragraph.getElementsByTagNameNS("*", "t"))
            .map((node) => node.textContent ?? "")
            .join(""),
        );
    }
    offset = next;
  }
  throw new Error(
    "Không hỗ trợ xem trước cấu trúc Word này. Bạn vẫn có thể gửi tệp gốc.",
  );
}

export default function ZaloDocumentPreview({ file }: { file: File }) {
  const [content, setContent] = useState<Content | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    const read = async (): Promise<Content> => {
      if (file.size > 8 * 1024 * 1024)
        throw new Error(
          "Tệp trên 8 MB: chỉ hiển thị thông tin để giữ trình duyệt mượt. Tệp gốc vẫn được giữ.",
        );
      const extension = file.name.split(".").pop()?.toLowerCase();
      if (extension === "docx") return { paragraphs: await wordText(file) };
      if (extension === "txt")
        return {
          paragraphs: (await file.slice(0, 128 * 1024).text())
            .split("\n")
            .slice(0, 200),
        };
      if (extension === "xls" || extension === "xlsx") {
        const buffer = await file.arrayBuffer();
        if (extension === "xlsx") checkSpreadsheetArchive(buffer);
        const XLSX = await import("xlsx");
        const workbook = XLSX.read(buffer, {
          type: "array",
          sheetRows: 41,
          sheets: 0,
          cellFormula: false,
          cellHTML: false,
          cellStyles: false,
          bookVBA: false,
        });
        const sheet = workbook.SheetNames[0];
        if (!sheet) throw new Error("Bảng tính không có trang dữ liệu.");
        const worksheet = workbook.Sheets[sheet];
        const bounds = XLSX.utils.decode_range(worksheet["!ref"] ?? "A1");
        bounds.e.r = Math.min(bounds.e.r, bounds.s.r + 39);
        bounds.e.c = Math.min(bounds.e.c, bounds.s.c + 9);
        const rows = XLSX.utils
          .sheet_to_json<unknown[]>(worksheet, {
            header: 1,
            raw: false,
            range: bounds,
          })
          .map((row) =>
            row.slice(0, 10).map((value) => String(value ?? "").slice(0, 2000)),
          );
        return { rows, sheet };
      }
      throw new Error(
        "Trình duyệt không hỗ trợ xem nội dung định dạng này. Bạn có thể mở tệp gốc trên thiết bị trước khi gửi.",
      );
    };
    read()
      .then((result) => {
        if (active) setContent(result);
      })
      .catch((caught: unknown) => {
        if (active)
          setError(
            caught instanceof Error
              ? caught.message
              : "Không xem trước được tệp.",
          );
      });
    return () => {
      active = false;
    };
  }, [file]);
  if (error)
    return (
      <p
        role="status"
        className="rounded-xl bg-slate-100 p-4 text-sm leading-6 text-slate-500 dark:bg-slate-800 dark:text-slate-400"
      >
        {error}
      </p>
    );
  if (!content)
    return (
      <p role="status" className="p-6 text-center text-sm text-slate-400">
        Đang đọc bản xem trước trên thiết bị…
      </p>
    );
  return (
    <div className="max-h-[45dvh] overflow-auto rounded-xl border border-slate-200 bg-white text-slate-900 dark:border-slate-700">
      {"rows" in content ? (
        <>
          <p className="sticky left-0 p-3 text-xs text-slate-500">
            {content.sheet} · Tối đa 40 hàng × 10 cột · Không chạy công thức
          </p>
          <table className="w-full border-collapse text-xs">
            <tbody>
              {content.rows.map((row, i) => (
                <tr key={i}>
                  {row.map((cell, j) => (
                    <td
                      key={j}
                      className="max-w-64 break-words border border-slate-200 px-3 py-2 align-top"
                    >
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : (
        <article className="space-y-3 p-4 text-sm leading-6">
          {content.paragraphs.map((line, i) => (
            <p key={i} className="whitespace-pre-wrap break-words">
              {line || "\u00a0"}
            </p>
          ))}
          <p className="text-xs text-slate-400">
            Bản xem trước nội dung rút gọn. Tệp gốc được giữ nguyên.
          </p>
        </article>
      )}
    </div>
  );
}
