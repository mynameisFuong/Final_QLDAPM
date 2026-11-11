import { parseCellRef, readSheetImages } from "./excel-images";
import type { ImageAsset, SheetData } from "./excel-plan";
import { openZip } from "./zip-reader";

const startsWith = (bytes: Uint8Array, signature: number[], offset = 0) =>
  signature.every((value, index) => bytes[offset + index] === value);

export function detectImageMime(bytes: Uint8Array): string | null {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    return "image/png";
  if (startsWith(bytes, [0x47, 0x49, 0x46, 0x38]) && (bytes[4] === 0x37 || bytes[4] === 0x39))
    return "image/gif";
  if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8))
    return "image/webp";
  return null;
}

async function digest(bytes: Uint8Array) {
  const hash = await crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return [...new Uint8Array(hash)]
    .slice(0, 8)
    .map((value) => value.toString(16).padStart(2, "0"))
    .join("");
}

export async function readSheet(buffer: ArrayBuffer): Promise<SheetData> {
  const XLSX = await import("xlsx");
  const book = XLSX.read(buffer, { type: "array", cellDates: false });
  const sheet = book.Sheets[book.SheetNames[0]];
  const worksheets = book.SheetNames.length;
  if (!sheet || !sheet["!ref"])
    return { worksheets, headers: [], rows: [], images: {}, cellImages: {} };
  const range = XLSX.utils.decode_range(sheet["!ref"]);
  const table = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    raw: true,
    blankrows: true,
  });

  const images: Record<string, ImageAsset> = {};
  const cellImages: Record<string, string[]> = {};
  try {
    const zip = openZip(buffer);
    const found = await readSheetImages(zip);
    const ids = new Map<string, string>();
    for (const paths of found.cells.values())
      for (const path of paths) {
        if (ids.has(path)) continue;
        const bytes = await zip.bytes(path);
        if (!bytes) continue;
        const id = await digest(bytes);
        ids.set(path, id);
        images[id] ??= {
          mime: detectImageMime(bytes),
          size: bytes.byteLength,
          bytes: bytes.slice().buffer,
        };
      }
    for (const [ref, paths] of found.cells) {
      const position = parseCellRef(ref);
      if (!position) continue;
      cellImages[`${position.row}:${position.column - range.s.c}`] = paths
        .map((path) => ids.get(path))
        .filter((id): id is string => !!id);
    }
    for (const ref of found.placeholders) {
      const position = parseCellRef(ref);
      const cells = position ? table[position.row - range.s.r - 1] : undefined;
      if (position && cells) cells[position.column - range.s.c] = undefined;
    }
  } catch {
    Object.keys(images).forEach((key) => delete images[key]);
  }

  const imageRows = new Set(
    Object.keys(cellImages).map((key) => Number(key.split(":")[0])),
  );
  const rows: SheetData["rows"] = [];
  for (let index = 1; index < table.length; index++) {
    const cells = table[index];
    const rowNumber = range.s.r + index + 1;
    if (
      imageRows.has(rowNumber) ||
      cells?.some((cell) => cell !== undefined && cell !== null && cell !== "")
    )
      rows.push({ rowNumber, cells: cells ?? [] });
  }
  return {
    worksheets,
    headers: table[0] ?? [],
    rows,
    images,
    cellImages,
  };
}
