import type { SheetData } from "./excel-plan";

type Pending = {
  resolve: (value: SheetData) => void;
  reject: (error: Error) => void;
};

let worker: Worker | null | undefined;
let sequence = 0;
const pending = new Map<number, Pending>();

function getWorker() {
  if (worker !== undefined) return worker;
  try {
    worker = new Worker(new URL("./excel-worker.ts", import.meta.url), {
      type: "module",
    });
    worker.onmessage = ({ data }) => {
      const entry = pending.get(data.id);
      if (!entry) return;
      pending.delete(data.id);
      if (data.ok) entry.resolve(data.value as SheetData);
      else entry.reject(new Error(data.message));
    };
    worker.onerror = () => {
      for (const entry of pending.values())
        entry.reject(new Error("Không đọc được tệp Excel."));
      pending.clear();
      worker?.terminate();
      worker = null;
    };
  } catch {
    worker = null;
  }
  return worker;
}

export async function readWorkbook(file: File): Promise<SheetData> {
  const buffer = await file.arrayBuffer();
  const active = getWorker();
  if (!active) return (await import("./excel-core")).readSheet(buffer);
  const id = ++sequence;
  return new Promise<SheetData>((resolve, reject) => {
    pending.set(id, { resolve, reject });
    active.postMessage({ id, buffer }, [buffer]);
  });
}
