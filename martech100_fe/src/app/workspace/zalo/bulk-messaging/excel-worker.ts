import { readSheet } from "./excel-core";

type Request = { id: number; buffer: ArrayBuffer };

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<Request>) => void) | null;
  postMessage: (message: unknown, transfer?: Transferable[]) => void;
};

scope.onmessage = async ({ data }) => {
  try {
    const value = await readSheet(data.buffer);
    scope.postMessage({ id: data.id, ok: true, value });
  } catch (error) {
    scope.postMessage({
      id: data.id,
      ok: false,
      message: error instanceof Error ? error.message : "Không đọc được tệp Excel.",
    });
  }
};
