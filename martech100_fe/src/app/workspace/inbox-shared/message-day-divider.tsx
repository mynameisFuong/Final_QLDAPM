"use client";

import { inboxUi } from "./inbox-tokens";

/**
 * Centered date divider pill ("Hôm nay", "Hôm qua", "dd/MM/yyyy") shared by
 * Facebook and Zalo message timelines.
 */
export function MessageDayDivider({ label }: { label: string }) {
  return (
    <div className="my-2 flex items-center justify-center" role="separator" aria-label={label}>
      <span
        className={`rounded-full border px-3 py-1 text-[11.5px] font-medium shadow-[0_2px_8px_rgba(15,35,70,0.04)] ${inboxUi.inset} ${inboxUi.textSecondary}`}
      >
        {label}
      </span>
    </div>
  );
}
