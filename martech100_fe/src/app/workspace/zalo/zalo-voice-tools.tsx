"use client";

import { useTranslations } from "next-intl";

import { useEffect, useRef, useState, type SyntheticEvent } from "react";
import { toolError, useToolAction } from "./zalo-tools-api";
import { ToolFeedback, ToolField, toolButton } from "./zalo-tools-ui";

export function ZaloVoiceTools({
  conversationId,
  onSent,
}: {
  conversationId: string;
  onSent: () => void;
}) {
  const tz = useTranslations("inbox.zaloTools");
  const action = useToolAction(conversationId);
  const [file, setFile] = useState<File | null>(null);
  const [durationMs, setDurationMs] = useState<number | undefined>();
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recorderSupported] = useState(() =>
    Boolean(
      typeof MediaRecorder !== "undefined" &&
      MediaRecorder.isTypeSupported("audio/mp4"),
    ),
  );
  const [requesting, setRequesting] = useState(false);
  const requestingRef = useRef(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (timer.current) clearTimeout(timer.current);
      if (recorder.current?.state === "recording") recorder.current.stop();
      stream.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);
  const start = async () => {
    if (requestingRef.current) return;
    requestingRef.current = true;
    setRequesting(true);
    setError(null);
    try {
      const media = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mounted.current) {
        media.getTracks().forEach((track) => track.stop());
        return;
      }
      stream.current = media;
      const current = new MediaRecorder(media, { mimeType: "audio/mp4" });
      const chunks: Blob[] = [];
      const startedAt = Date.now();
      current.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data);
      };
      current.onstop = () => {
        media.getTracks().forEach((track) => track.stop());
        if (timer.current) clearTimeout(timer.current);
        if (!mounted.current) return;
        setRecording(false);
        setDurationMs(Math.min(300_000, Date.now() - startedAt));
        setFile(
          new File(chunks, `ghi-am-${startedAt}.m4a`, { type: "audio/mp4" }),
        );
      };
      current.onerror = () => {
        setError(tz("couldNotRecordAudioChooseAnAacM4a"));
        if (current.state !== "inactive") current.stop();
      };
      recorder.current = current;
      current.start();
      setRecording(true);
      setFile(null);
      timer.current = setTimeout(() => {
        if (current.state === "recording") current.stop();
      }, 300_000);
    } catch (error) {
      stream.current?.getTracks().forEach((track) => track.stop());
      if (mounted.current) setError(toolError(error));
    } finally {
      requestingRef.current = false;
      if (mounted.current) setRequesting(false);
    }
  };
  return (
    <form
      className="grid gap-4"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!file || recording) return;
        const body = new FormData();
        body.set("file", file);
        if (durationMs) body.set("durationMs", String(durationMs));
        if (
          await action.run(
            `conversations/${conversationId}/voice`,
            body,
            "POST",
            `${file.name}:${file.size}:${file.lastModified}`,
          )
        ) {
          setFile(null);
          setDurationMs(undefined);
          onSent();
        }
      }}
    >
      <p className="text-sm">{tz("sendAnAacM4aRecordingUpTo10")}</p>
      <ToolFeedback error={error} action={action} />
      {recorderSupported ? (
        <button
          type="button"
          className={toolButton}
          disabled={action.pending || requesting}
          onClick={() => (recording ? recorder.current?.stop() : void start())}
        >
          {requesting
            ? tz("openingMicrophone")
            : recording
              ? tz("stopRecording")
              : tz("startRecording")}
        </button>
      ) : (
        <p className="text-sm">{tz("thisBrowserCannotRecordAacM4aChooseAn")}</p>
      )}
      <ToolField label={tz("aacM4aRecording")}>
        <input
          type="file"
          accept="audio/aac,audio/mp4,audio/x-m4a,.aac,.m4a"
          disabled={recording || action.pending}
          onChange={(event) => {
            const selected = event.target.files?.[0];
            setDurationMs(undefined);
            setError(null);
            if (
              selected &&
              (!/\.(aac|m4a)$/i.test(selected.name) ||
                selected.size > 10 * 1024 * 1024 ||
                !selected.size)
            ) {
              setError(tz("chooseANonemptyAacM4aFileUpTo"));
              setFile(null);
              return;
            }
            setFile(
              selected
                ? new File([selected], selected.name, {
                    type: /\.aac$/i.test(selected.name)
                      ? "audio/aac"
                      : "audio/mp4",
                    lastModified: selected.lastModified,
                  })
                : null,
            );
          }}
        />
      </ToolField>
      {file && (
        <VoicePreview
          file={file}
          onLoadedMetadata={(event) => {
            const value = event.currentTarget.duration;
            if (Number.isFinite(value)) {
              setDurationMs(Math.round(value * 1000));
              if (value < 0.5 || value > 300)
                setError(tz("recordingsMustLastBetween05SecondsAnd"));
            }
          }}
        />
      )}
      <button
        className={toolButton}
        disabled={
          !file ||
          recording ||
          action.pending ||
          Boolean(error) ||
          Boolean(
            durationMs !== undefined &&
            (durationMs < 500 || durationMs > 300_000),
          )
        }
      >{tz("sendVoiceMessage")}</button>
    </form>
  );
}

function VoicePreview({
  file,
  onLoadedMetadata,
}: {
  file: File;
  onLoadedMetadata: (event: SyntheticEvent<HTMLAudioElement>) => void;
}) {
  const tz = useTranslations("inbox.zaloTools");
  const audio = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    const url = URL.createObjectURL(file);
    if (audio.current) audio.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return (
    <audio
      ref={audio}
      controls
      aria-label={tz("playRecording")}
      preload="metadata"
      onLoadedMetadata={onLoadedMetadata}
    />
  );
}
