"use client";

import { getToken } from "@/lib/auth-token-store";

export type ServerSentEvent = {
  type: string;
  data: unknown;
  id?: string;
};

type ConsumeEventStreamOptions = {
  signal: AbortSignal;
  onOpen?: () => void;
  onEvent: (event: ServerSentEvent) => void;
  idleTimeoutMs?: number;
};

export class EventStreamError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "EventStreamError";
  }
}

/**
 * Fetch-based SSE client. Unlike native EventSource it can be extended with
 * request headers — needed since the backend JWT now lives in localStorage,
 * not a cookie the browser would attach automatically.
 */
export async function consumeEventStream(
  input: string,
  {
    signal,
    onOpen,
    onEvent,
    idleTimeoutMs = 45_000,
  }: ConsumeEventStreamOptions,
): Promise<void> {
  const controller = new AbortController();
  let idle: ReturnType<typeof setTimeout> | undefined;
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  const touch = () => {
    clearTimeout(idle);
    idle = setTimeout(
      () => controller.abort(new EventStreamError("Kết nối realtime quá hạn.")),
      idleTimeoutMs,
    );
  };
  touch();
  try {
    const token = getToken();
    const isDirectBackendCall = !input.startsWith("/") && !/^https?:\/\//i.test(input);
    const base = process.env.NEXT_PUBLIC_API_BASE_URL?.trim().replace(/\/$/, "") ?? "";
    const url = isDirectBackendCall ? `${base}/api/v1/${input}` : input;
    const response = await fetch(url, {
      headers: {
        Accept: "text/event-stream",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      cache: "no-store",
      signal: AbortSignal.any([signal, controller.signal]),
    });
    if (!response.ok) {
      throw new EventStreamError(
        `SSE request failed (${response.status})`,
        response.status,
      );
    }
    if (
      !response.headers
        .get("content-type")
        ?.toLowerCase()
        .includes("text/event-stream")
    ) {
      throw new Error(
        "SSE response is not an event stream; the session may have expired",
      );
    }
    if (!response.body) {
      throw new Error("SSE response has no readable stream");
    }

    onOpen?.();
    reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    const dispatch = (block: string) => {
      let type = "message";
      let id: string | undefined;
      const data: string[] = [];
      for (const line of block.split(/\r?\n/)) {
        if (!line || line.startsWith(":")) continue;
        const separator = line.indexOf(":");
        const field = separator === -1 ? line : line.slice(0, separator);
        let value = separator === -1 ? "" : line.slice(separator + 1);
        if (value.startsWith(" ")) value = value.slice(1);
        if (field === "event") type = value;
        else if (field === "id") id = value;
        else if (field === "data") data.push(value);
      }
      if (data.length === 0) return;
      const raw = data.join("\n");
      let parsed: unknown = raw;
      try {
        parsed = JSON.parse(raw) as unknown;
      } catch {
        // Text data is valid SSE too; callers decide whether it is useful.
      }
      onEvent({ type, id, data: parsed });
    };

    while (!signal.aborted) {
      const { done, value } = await reader.read();
      touch();
      buffer += decoder.decode(value, { stream: !done });
      if (buffer.length > 4 * 1024 * 1024)
        throw new EventStreamError("Sự kiện realtime vượt giới hạn.");
      const blocks = buffer.split(/\r?\n\r?\n/);
      buffer = blocks.pop() ?? "";
      for (const block of blocks) dispatch(block);
      if (done) {
        if (buffer.trim()) dispatch(buffer);
        break;
      }
    }
  } finally {
    clearTimeout(idle);
    controller.abort();
    if (reader) {
      await reader.cancel().catch(() => undefined);
      reader.releaseLock();
    }
  }
}
