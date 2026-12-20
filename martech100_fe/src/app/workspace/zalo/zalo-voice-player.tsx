"use client";

import { useTranslations } from "next-intl";

import { useState } from "react";
import { apiFetch } from "@/lib/api-client";
import { toolError, toolUrl } from "./zalo-tools-api";
import { ToolFeedback, toolButton } from "./zalo-tools-ui";

export type ZaloVoice = { url: string; durationMs: number | null };

export function ZaloVoicePlayer({
  messageId,
  voice,
  readOnly,
}: {
  messageId: string;
  voice?: ZaloVoice | null;
  readOnly: boolean;
}) {
  const t = useTranslations("inbox.zalo.media");
  const [resolved, setResolved] = useState(voice);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const url = resolved?.url.startsWith("https://") ? resolved.url : null;
  if (url)
    return (
      <audio
        className="mt-2 max-w-full"
        aria-label={t("voiceLabel")}
        controls
        preload="none"
        src={url}
      />
    );
  return (
    <span className="mt-2 block">
      <ToolFeedback error={error} />
      <button
        type="button"
        className={toolButton}
        disabled={loading || readOnly}
        onClick={async () => {
          setLoading(true);
          setError(null);
          try {
            setResolved(
              (
                await apiFetch<{ voice: ZaloVoice }>(
                  toolUrl(`messages/${messageId}/voice`),
                )
              ).voice,
            );
          } catch (error) {
            setError(toolError(error));
          } finally {
            setLoading(false);
          }
        }}
      >
        {loading
          ? t("loading")
          : readOnly
            ? t("missingVoice")
            : t("loadVoice")}
      </button>
    </span>
  );
}
