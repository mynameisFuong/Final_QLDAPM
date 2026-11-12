"use client";

import { PhoneIncoming, PhoneMissed, PhoneOutgoing, Video } from "lucide-react";
import styles from "./zalo-inbox.module.css";

/** A Zalo call event (`chat.recommended` + a call `action`) — see `callOf` on the backend. */
export type ZaloCallInfo = {
  callId: string | null;
  durationSeconds: number;
  calltype: number | null;
  isCaller: boolean;
  missed: boolean;
};

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return m > 0 ? `${m} phút ${s} giây` : `${s} giây`;
}

export function ZaloCallCard({ call }: { call: ZaloCallInfo }) {
  const isVideo = call.calltype === 1;
  const label = call.missed
    ? "Cuộc gọi nhỡ"
    : isVideo
      ? "Cuộc gọi video"
      : "Cuộc gọi thoại";
  const Icon = call.missed
    ? PhoneMissed
    : isVideo
      ? Video
      : call.isCaller
        ? PhoneOutgoing
        : PhoneIncoming;

  return (
    <span
      className={`${styles.fileCard} mt-1 flex min-w-0 items-center gap-2.5 border p-3 text-[#17243D] dark:text-slate-100`}
    >
      <span
        className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
          call.missed
            ? "bg-rose-50 text-rose-500 dark:bg-rose-500/10"
            : "bg-emerald-50 text-emerald-500 dark:bg-emerald-500/10"
        }`}
      >
        <Icon size={16} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] font-semibold leading-5">{label}</span>
        {!call.missed && call.durationSeconds > 0 && (
          <span className="mt-0.5 block text-[11px] text-slate-500 dark:text-slate-400">
            {formatDuration(call.durationSeconds)}
          </span>
        )}
      </span>
    </span>
  );
}

