type Entry = { method: number; compressedSize: number; offset: number };

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;
const MAX_COMMENT = 0xffff;

const decoder = new TextDecoder();

async function inflate(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart])
    .stream()
    .pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export type ZipArchive = {
  names: string[];
  has: (name: string) => boolean;
  bytes: (name: string) => Promise<Uint8Array | null>;
  text: (name: string) => Promise<string | null>;
};

export function openZip(buffer: ArrayBuffer): ZipArchive {
  const view = new DataView(buffer);
  const source = new Uint8Array(buffer);
  let end = -1;
  for (
    let index = buffer.byteLength - 22;
    index >= Math.max(0, buffer.byteLength - 22 - MAX_COMMENT);
    index--
  ) {
    if (view.getUint32(index, true) === EOCD_SIGNATURE) {
      end = index;
      break;
    }
  }
  if (end < 0) throw new Error("Tệp XLSX không hợp lệ.");
  const count = view.getUint16(end + 10, true);
  let cursor = view.getUint32(end + 16, true);
  const entries = new Map<string, Entry>();
  for (let index = 0; index < count; index++) {
    if (view.getUint32(cursor, true) !== CENTRAL_SIGNATURE)
      throw new Error("Tệp XLSX không hợp lệ.");
    const nameLength = view.getUint16(cursor + 28, true);
    const extraLength = view.getUint16(cursor + 30, true);
    const commentLength = view.getUint16(cursor + 32, true);
    const name = decoder.decode(
      source.subarray(cursor + 46, cursor + 46 + nameLength),
    );
    entries.set(name, {
      method: view.getUint16(cursor + 10, true),
      compressedSize: view.getUint32(cursor + 20, true),
      offset: view.getUint32(cursor + 42, true),
    });
    cursor += 46 + nameLength + extraLength + commentLength;
  }

  const bytes = async (name: string) => {
    const entry = entries.get(name);
    if (!entry) return null;
    if (view.getUint32(entry.offset, true) !== LOCAL_SIGNATURE)
      throw new Error("Tệp XLSX không hợp lệ.");
    const start =
      entry.offset +
      30 +
      view.getUint16(entry.offset + 26, true) +
      view.getUint16(entry.offset + 28, true);
    const data = source.subarray(start, start + entry.compressedSize);
    if (entry.method === 0) return data;
    if (entry.method === 8) return inflate(data);
    throw new Error("Tệp XLSX dùng kiểu nén không được hỗ trợ.");
  };

  return {
    names: [...entries.keys()],
    has: (name) => entries.has(name),
    bytes,
    text: async (name) => {
      const data = await bytes(name);
      return data ? decoder.decode(data) : null;
    },
  };
}
