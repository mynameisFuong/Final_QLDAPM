"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { apiFetch, ApiError } from "@/lib/api-client";

export type Sticker = {
  id: number;
  cateId: number;
  type: number;
  text: string | null;
  previewUrl: string | null;
  staticUrl: string | null;
  webpUrl: string | null;
};
type Preset = {
  id: string;
  kind: "template" | "bank";
  label: string;
  text: string;
};
type Features = {
  contactCard?: { supported: boolean };
  richText?: { supported: boolean };
};
export type Mode = "sticker" | "card" | "format" | "template" | "bank" | "more";
type SendResult = { sent?: boolean; messageId?: string | null };

export type ComposerToolsProps = {
  conversationId: string;
  accountId: string;
  disabled: boolean;
  draft: string;
  onDraftChange: (text: string) => void;
  composerRef: RefObject<HTMLTextAreaElement | null>;
  onSent: () => void;
  onQueueFiles: (files: File[]) => void;
  onBlockedChange: (blocked: boolean) => void;
};

export function useZaloComposerTools({
  conversationId,
  accountId,
  disabled,
  draft,
  onDraftChange,
  composerRef,
  onSent,
  onQueueFiles,
  onBlockedChange,
}: ComposerToolsProps) {
  const anchor = useRef<HTMLDivElement>(null);
  const mounted = useRef(true);
  const busyRef = useRef(false);
  const [mode, setMode] = useState<Mode | null>(null);
  const [features, setFeatures] = useState<Features>({});
  const [query, setQuery] = useState("");
  const [stickers, setStickers] = useState<Sticker[]>([]);
  const [selected, setSelected] = useState<Sticker | null>(null);
  const [presets, setPresets] = useState<Preset[]>([]);
  const [contact, setContact] = useState("");
  const [style, setStyle] = useState("b");
  const [range, setRange] = useState({ start: 0, len: 0 });
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, setPending] = useState<{
    requestId: string;
    text?: string;
  } | null>(null);
  const [checking, setChecking] = useState(false);
  const [ready, setReady] = useState(false);
  const storageKey = `martech:zalo:composer:${accountId}:${conversationId}`;
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    try {
      const value = sessionStorage.getItem(storageKey);
      const stored: unknown = value ? JSON.parse(value) : null;
      if (
        stored &&
        typeof stored === "object" &&
        "requestId" in stored &&
        typeof stored.requestId === "string" &&
        /^[a-f0-9-]{36}$/i.test(stored.requestId)
      ) {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- restore unresolved provider action after navigation
        setPending({ requestId: stored.requestId });
      }
    } catch {
      /* Storage may be unavailable in private browsing. */
    }
    setReady(true);
  }, [storageKey]);

  useEffect(() => {
    onBlockedChange(busy || Boolean(pending));
    return () => onBlockedChange(false);
  }, [busy, pending, onBlockedChange]);
  const persist = (requestId: string | null) => {
    try {
      if (requestId)
        sessionStorage.setItem(storageKey, JSON.stringify({ requestId }));
      else sessionStorage.removeItem(storageKey);
    } catch {
      /* In-memory reservation still protects this mounted composer. */
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    apiFetch<{ features?: Features }>("inbox/zalo/capabilities", {
      signal: controller.signal,
    })
      .then((data) => {
        if (!controller.signal.aborted) setFeatures(data.features ?? {});
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!mode) return;
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMode(null);
    };
    const outside = (event: PointerEvent) => {
      const node = event.target as HTMLElement;
      if (
        !anchor.current?.contains(node) &&
        !node.closest("[data-zalo-composer-tools]")
      )
        setMode(null);
    };
    document.addEventListener("keydown", dismiss);
    document.addEventListener("pointerdown", outside);
    return () => {
      document.removeEventListener("keydown", dismiss);
      document.removeEventListener("pointerdown", outside);
    };
  }, [mode]);

  useEffect(() => {
    if (mode !== "sticker" || query.trim().length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setLoading(true);
      apiFetch<{ items: Sticker[] }>(
        `inbox/zalo/stickers/search?accountId=${encodeURIComponent(accountId)}&q=${encodeURIComponent(query.trim())}&limit=24`,
        { signal: controller.signal },
      )
        .then((data) => {
          if (!controller.signal.aborted) {
            setStickers(data.items);
            setNotice(
              data.items.length ? null : "Không tìm thấy sticker phù hợp.",
            );
          }
        })
        .catch((error: unknown) => {
          if (!controller.signal.aborted)
            setNotice(
              error instanceof Error
                ? error.message
                : "Không tải được sticker.",
            );
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, 350);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [mode, query, accountId]);

  useEffect(() => {
    if (mode !== "template" && mode !== "bank") return;
    const controller = new AbortController();
    apiFetch<{ items: Preset[] }>("inbox/zalo/composer-presets", {
      signal: controller.signal,
    })
      .then((data) => {
        if (!controller.signal.aborted) {
          setPresets(data.items);
          setNotice(
            data.items.some((item) => item.kind === mode)
              ? null
              : "Chưa có mẫu được cấu hình cho tài khoản này.",
          );
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted)
          setNotice(
            error instanceof Error ? error.message : "Không tải được mẫu CRM.",
          );
      });
    return () => controller.abort();
  }, [mode]);

  const open = (next: Mode) => {
    const text = composerRef.current;
    setRange({
      start: text?.selectionStart ?? 0,
      len: (text?.selectionEnd ?? 0) - (text?.selectionStart ?? 0),
    });
    setMode(mode === next ? null : next);
    setNotice(null);
    setSelected(null);
  };

  const send = async (
    action: "stickers" | "contact-card" | "rich-text",
    payload: object,
    submittedText?: string,
  ) => {
    if (busyRef.current || disabled || pending || !ready) return;
    busyRef.current = true;
    setBusy(true);
    setNotice(null);
    const requestId = crypto.randomUUID();
    setPending({ requestId, text: submittedText });
    persist(requestId);
    try {
      const result = await apiFetch<SendResult>(
        `inbox/zalo/conversations/${encodeURIComponent(conversationId)}/${action}`,
        {
          method: "POST",
          body: JSON.stringify({ ...payload, requestId }),
          signal: AbortSignal.timeout(35_000),
        },
      );
      if (!result.sent || !result.messageId)
        throw new Error(
          "Zalo chưa xác nhận; hãy kiểm tra trạng thái trước khi gửi tiếp.",
        );
      persist(null);
      if (!mounted.current) return;
      setPending(null);
      setNotice("Zalo đã xác nhận gửi.");
      setSelected(null);
      if (
        submittedText !== undefined &&
        composerRef.current?.value === submittedText
      )
        onDraftChange("");
      setMode(null);
      requestAnimationFrame(() =>
        composerRef.current?.focus({ preventScroll: true }),
      );
      onSent();
    } catch (error) {
      const rejected =
        error instanceof ApiError &&
        [400, 401, 404, 422, 429].includes(error.status);
      if (rejected) persist(null);
      if (!mounted.current) return;
      if (rejected) setPending(null);
      setNotice(
        error instanceof Error
          ? error.message
          : "Chưa xác nhận gửi; không tự gửi lại.",
      );
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const check = async () => {
    if (!pending || checking) return;
    setChecking(true);
    try {
      const result = await apiFetch<{ status: string; result?: SendResult }>(
        `inbox/zalo/actions/${pending.requestId}`,
        { signal: AbortSignal.timeout(10_000) },
      );
      if (!mounted.current) return;
      if (result.status === "SUCCESS" && result.result?.messageId) {
        if (
          pending.text !== undefined &&
          composerRef.current?.value === pending.text
        )
          onDraftChange("");
        setPending(null);
        persist(null);
        setNotice("Zalo đã xác nhận gửi.");
        onSent();
        setMode(null);
        requestAnimationFrame(() =>
          composerRef.current?.focus({ preventScroll: true }),
        );
      } else
        setNotice("Kết quả vẫn chưa chắc chắn. Không gửi lại thao tác này.");
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : "Chưa đọc được trạng thái.",
      );
    } finally {
      setChecking(false);
    }
  };

  const capture = async () => {
    if (busyRef.current || disabled) return;
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setNotice(
        "Thiết bị chưa hỗ trợ chụp màn hình tại đây. Hãy chụp bằng thiết bị rồi chọn ảnh hoặc dán ảnh.",
      );
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setNotice(null);
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: false,
      });
      const video = document.createElement("video");
      video.srcObject = stream;
      video.muted = true;
      await video.play();
      if (!video.videoWidth || !video.videoHeight)
        throw new Error("Chưa nhận được hình ảnh màn hình.");
      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Không tạo được ảnh chụp.");
      context.drawImage(video, 0, 0);
      // Stop screen sharing before preview. Nothing is sent until file confirmation.
      stream.getTracks().forEach((track) => track.stop());
      video.srcObject = null;
      const blob = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob(
          (value) =>
            value ? resolve(value) : reject(new Error("Không lưu được ảnh.")),
          "image/png",
        ),
      );
      if (!mounted.current) return;
      onQueueFiles([
        new File(
          [blob],
          `Ảnh chụp ${new Date().toISOString().replace(/[:.]/g, "-")}.png`,
          { type: "image/png" },
        ),
      ]);
      setMode(null);
    } catch (error) {
      setNotice(
        error instanceof Error && error.name !== "NotAllowedError"
          ? error.message
          : "Đã hủy chụp màn hình.",
      );
    } finally {
      stream?.getTracks().forEach((track) => track.stop());
      busyRef.current = false;
      setBusy(false);
    }
  };

  const unavailable = disabled || busy || Boolean(pending) || !ready;
  return {
    anchor,
    mode,
    features,
    query,
    stickers,
    selected,
    presets,
    contact,
    style,
    range,
    busy,
    loading,
    notice,
    pending,
    checking,
    unavailable,
    setMode,
    setQuery,
    setStickers,
    setSelected,
    setContact,
    setStyle,
    setLoading,
    open,
    send,
    check,
    capture,
  };
}
