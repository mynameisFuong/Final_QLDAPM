"use client";

import { useTranslations } from "next-intl";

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

export function ZaloCallCard({ call }: { call: ZaloCallInfo }) {
  const t = useTranslations("inbox.zalo.media");
  const minutes = Math.floor(call.durationSeconds / 60);
  const seconds = call.durationSeconds % 60;
  const isVideo = call.calltype === 1;
  const label = call.missed
    ? t("missedCall")
    : isVideo
      ? t("videoCall")
      : t("voiceCall");
  const Icon = call.missed
    ? PhoneMissed
    : isVideo
      ? Video
      : call.isCaller
        ? PhoneOutgoing
        : PhoneIncoming;

  return (
    <span
      className={`${styles.fileCard} mt-1 flex min-w-0 items-center gap-2.5 border p-3 text-[#17243D] dark:text-[#E6EDF7]`}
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
          <span className="mt-0.5 block text-[11px] text-[#52627A] dark:text-[#A3B1C6]">
            {minutes > 0 ? t("minutesSeconds", { minutes, seconds }) : t("seconds", { seconds })}
          </span>
        )}
      </span>
    </span>
  );
}

