"use client";

import { useState } from "react";
import type { ZaloSeenByEntry } from "./zalo-inbox-types";

export function ZaloAvatar({
  name,
  url,
  fallbackUrl,
  size = 10,
}: {
  name: string;
  url?: string | null;
  fallbackUrl?: string | null;
  size?: 9 | 10 | 16 | 20;
}) {
  const dimension =
    size === 20 ? "h-20 w-20" : size === 16 ? "h-16 w-16" : size === 9 ? "h-9 w-9" : "h-10 w-10";
  const [failedSources, setFailedSources] = useState<string[]>([]);
  const source = [url, fallbackUrl].find(
    (candidate) => candidate && !failedSources.includes(candidate),
  );

  if (source) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- backend supplies both the proxied Zalo URL and its safe data-URL fallback
      <img
        src={source}
        alt=""
        referrerPolicy="no-referrer"
        onError={() => {
          setFailedSources((previous) => [...previous, source]);
        }}
        className={`${dimension} shrink-0 rounded-full object-cover`}
      />
    );
  }

  return (
    <span
      className={`flex ${dimension} shrink-0 items-center justify-center rounded-full bg-[#E8F2FF] text-xs font-semibold text-[#0068FF] dark:bg-[#0068FF]/20 dark:text-[#7CC0FF]`}
    >
      {name.charAt(0).toUpperCase()}
    </span>
  );
}

/** A tiny stacked avatar for the "đã xem bởi" row under a group message. */
export function SeenByAvatar({ entry }: { entry: ZaloSeenByEntry }) {
  const label = entry.name ?? "Thành viên";
  if (entry.avatarUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- avatar URL comes from Zalo via the MARTECH backend
      <img
        src={entry.avatarUrl}
        alt=""
        title={label}
        referrerPolicy="no-referrer"
        className="h-4 w-4 shrink-0 rounded-full object-cover ring-1 ring-white dark:ring-[#0B1628]"
      />
    );
  }
  return (
    <span
      title={label}
      className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#E8F2FF] text-[8px] font-semibold text-[#0068FF] ring-1 ring-white dark:bg-[#0068FF]/20 dark:text-[#7CC0FF] dark:ring-[#0B1628]"
    >
      {label.charAt(0).toUpperCase()}
    </span>
  );
}
