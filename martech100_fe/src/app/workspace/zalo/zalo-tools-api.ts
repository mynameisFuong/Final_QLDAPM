"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, apiFetch } from "@/lib/api-client";
import { zaloToolErrorMessage } from "@/lib/zalo-tool-errors";

export const toolUrl = (path: string) => `/api/zalo/inbox/tools/${path}`;
export const toolError = (error: unknown) =>
  error instanceof ApiError
    ? zaloToolErrorMessage(error.code, error.message)
    : error instanceof Error
      ? error.message
      : "Không thực hiện được thao tác.";

/** Lazy, cancellable reads. No interval polling or background provider requests. */
export function useToolResource<T>(path: string | null) {
  const [version, setVersion] = useState(0);
  const key = `${path}:${version}`;
  const [result, setResult] = useState<{
    key: string;
    data: T | null;
    error: string | null;
  } | null>(null);
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    apiFetch<T>(path.startsWith("/api/") || path === "inbox/zalo/capabilities" ? path : toolUrl(path), {
      signal: controller.signal,
    })
      .then((data) => {
        if (!controller.signal.aborted) setResult({ key, data, error: null });
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setResult({ key, data: null, error: toolError(error) });
      });
    return () => controller.abort();
  }, [path, key]);
  const current = path && result?.key === key ? result : null;
  return {
    data: current?.data ?? null,
    error: current?.error ?? null,
    loading: Boolean(path && !current),
    refresh: useCallback(() => setVersion((value) => value + 1), []),
  };
}

// Keep only opaque identifiers, never message/file content. Session storage also
// preserves idempotency if the user reloads after an uncertain network response.
const attempts = new Map<string, string>();
export function useToolAction(conversationId: string) {
  const active = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [lastRequestId, setLastRequestId] = useState<string | null>(null);
  const run = async <T>(
    path: string,
    body: Record<string, unknown> | FormData,
    method = "POST",
    fingerprint?: string,
  ): Promise<T | null> => {
    if (active.current) return null;
    active.current = true;
    setPending(true);
    setError(null);
    setNotice(null);
    let storageKey: string | undefined;
    let requestId: string | undefined;
    try {
      const payload =
        body instanceof FormData
          ? await fileFingerprint(body)
          : JSON.stringify(body);
      const hash = await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(
          `${conversationId}:${method}:${path}:${fingerprint ?? ""}:${payload}`,
        ),
      );
      storageKey = `zalo-action:${Array.from(new Uint8Array(hash), (value) => value.toString(16).padStart(2, "0")).join("")}`;
      let saved: string | null = null;
      try {
        saved = sessionStorage.getItem(storageKey);
      } catch {
        /* Storage may be disabled; the in-memory identifier still survives tab changes. */
      }
      requestId = attempts.get(storageKey) ?? saved ?? crypto.randomUUID();
      setLastRequestId(requestId);
      attempts.set(storageKey, requestId);
      try {
        sessionStorage.setItem(storageKey, requestId);
      } catch {
        /* No storage permission. */
      }
      const requestBody =
        body instanceof FormData ? body : { ...body, requestId };
      if (requestBody instanceof FormData)
        requestBody.set("requestId", requestId);
      const result = await apiFetch<
        T & {
          conversationId?: string;
          confirmed?: boolean;
          sent?: boolean;
          partial?: boolean;
          syncStatus?: string;
          failedMemberIds?: string[];
          unknownMemberIds?: string[];
        }
      >(toolUrl(path), {
        method,
        ...(requestBody instanceof FormData
          ? { body: requestBody }
          : {
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(requestBody),
            }),
      });
      const preferences = path.endsWith("/preferences");
      if (
        result.conversationId !== conversationId ||
        !(preferences || result.confirmed === true || result.sent === true)
      ) {
        throw new Error(
          "Chưa xác nhận được kết quả. Không gửi lại bằng mã mới.",
        );
      }
      attempts.delete(storageKey);
      try {
        sessionStorage.removeItem(storageKey);
      } catch {
        /* No storage permission. */
      }
      setNotice(
        result.partial
          ? `Thao tác chỉ hoàn tất một phần. Thất bại: ${result.failedMemberIds?.join(", ") || "không"}; chưa xác nhận: ${result.unknownMemberIds?.join(", ") || "không"}. Tải lại để kiểm tra.`
          : result.syncStatus?.includes("PENDING")
            ? "Zalo đã xác nhận thao tác; dữ liệu đang chờ cập nhật. Hãy tải lại để kiểm tra."
            : preferences
              ? "Đã lưu cài đặt."
              : "Zalo đã xác nhận thao tác.",
      );
      return result;
    } catch (error) {
      setError(
        `${toolError(error)}${requestId ? ` Mã thao tác: ${requestId}. Thử lại sẽ dùng cùng mã để tránh thực hiện trùng.` : ""}`,
      );
      return null;
    } finally {
      active.current = false;
      setPending(false);
    }
  };
  const checkStatus = async () => {
    if (!lastRequestId || active.current) return;
    active.current = true;
    setPending(true);
    try {
      const status = await apiFetch<{
        status: string;
        result?: { conversationId?: string; partial?: boolean };
      }>(toolUrl(`actions/${lastRequestId}`));
      if (
        status.result?.conversationId &&
        status.result.conversationId !== conversationId
      )
        throw new Error("Kết quả không khớp hội thoại.");
      if (status.status === "FAILED") {
        // The backend marks FAILED only for an explicit provider rejection.
        // A new attempt is safe only after that definitive result was read.
        for (const [key, id] of attempts) {
          if (id !== lastRequestId) continue;
          attempts.delete(key);
          try {
            sessionStorage.removeItem(key);
          } catch {
            /* Storage disabled. */
          }
        }
        setError(null);
      }
      setNotice(
        status.status === "SUCCESS"
          ? status.result?.partial
            ? "Thao tác hoàn tất một phần. Tải lại để xem kết quả."
            : "Thao tác đã được xác nhận. Tải lại để xem dữ liệu mới nhất."
          : status.status === "FAILED"
            ? "Thao tác thất bại. Hãy tải lại dữ liệu trước khi thử lại."
            : "Thao tác đang xử lý hoặc chưa được xác nhận. Không gửi lại bằng mã mới.",
      );
    } catch (error) {
      setNotice(toolError(error));
    } finally {
      active.current = false;
      setPending(false);
    }
  };
  return { run, pending, error, notice, lastRequestId, checkStatus };
}

async function fileFingerprint(body: FormData): Promise<string> {
  const parts = await Promise.all(
    Array.from(body.entries())
      .filter(([name]) => name !== "requestId" && name !== "durationMs")
      .map(async ([name, value]) => {
        if (typeof value === "string") return [name, value];
        const hash = await crypto.subtle.digest(
          "SHA-256",
          await value.arrayBuffer(),
        );
        return [
          name,
          value.name,
          value.type,
          Array.from(new Uint8Array(hash), (byte) =>
            byte.toString(16).padStart(2, "0"),
          ).join(""),
        ];
      }),
  );
  return JSON.stringify(parts);
}
