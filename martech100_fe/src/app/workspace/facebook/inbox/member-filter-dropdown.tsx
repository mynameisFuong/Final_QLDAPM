"use client";

import { AnchoredPopover } from "@/app/components/anchored-popover";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { CheckIcon, ChevronDownIcon, UserIcon } from "@/app/workspace/components/icons";

export type FilterableMember = { userId: string; username: string | null };

/**
 * "Xem hộp thư" as a multi-select dropdown, mirroring `TagFilterDropdown`:
 * an empty `selectedUserIds` means "hộp thư của tôi", a non-empty one means
 * "những thành viên này" (an org admin viewing one or more other members'
 * Zalo inboxes read-only, combined into one list).
 */
export function MemberFilterDropdown({
  members,
  selectedUserIds,
  onChange,
}: {
  members: FilterableMember[];
  selectedUserIds: string[];
  onChange: (userIds: string[]) => void;
}) {
  const t = useTranslations("inbox.memberFilterDropdown");
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function handlePointerDown(event: MouseEvent) {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  function toggle(userId: string) {
    onChange(
      selectedUserIds.includes(userId)
        ? selectedUserIds.filter((id) => id !== userId)
        : [...selectedUserIds, userId],
    );
  }

  const selectedNames = selectedUserIds
    .map(
      (id) =>
        members.find((member) => member.userId === id)?.username ?? undefined,
    )
    .filter((name): name is string => Boolean(name));

  const label =
    selectedNames.length === 0
      ? t("mine")
      : selectedNames.length <= 2
        ? selectedNames.join(", ")
        : `${selectedNames.slice(0, 2).join(", ")} +${selectedNames.length - 2}`;

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className={`flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-semibold transition ${
          selectedUserIds.length > 0
            ? "border-blue-300 bg-blue-50 text-[#2563EB] dark:border-blue-500/40 dark:bg-blue-500/10 dark:text-blue-300"
            : "border-[#DCE4F0] text-[#355071] hover:bg-[#F1F5FB] dark:border-slate-700 dark:text-slate-300 dark:hover:bg-white/5"
        }`}
      >
        <UserIcon className="h-3.5 w-3.5" />
        <span className="max-w-[200px] truncate">{label}</span>
        <ChevronDownIcon className="h-3.5 w-3.5" />
      </button>

      {open && (
        <AnchoredPopover anchorRef={containerRef} width={240} placement="bottom" align="start"
          role="listbox"
          aria-multiselectable="true"
          className="overflow-y-auto rounded-xl border border-[#E5EBF5] bg-white p-1.5 shadow-[0_12px_32px_rgba(28,56,104,0.14)] dark:border-slate-700 dark:bg-[#111827]"
        >
          <button
            type="button"
            role="option"
            aria-selected={selectedUserIds.length === 0}
            onClick={() => {
              onChange([]);
              setOpen(false);
            }}
            className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-[12.5px] font-semibold text-[#17243D] transition hover:bg-[#F5F7FB] dark:text-slate-100 dark:hover:bg-white/5"
          >
            {t("myInbox")}
            {selectedUserIds.length === 0 && (
              <CheckIcon className="h-4 w-4 text-[#2563EB]" />
            )}
          </button>
          {members.length === 0 ? (
            <p className="px-2.5 py-2 text-[12px] text-[#8290A8]">
              {t("noOtherMembers")}
            </p>
          ) : (
            <>
              <div className="my-1 h-px bg-[#EDF1F7] dark:bg-slate-800" />
              {members.map((member) => {
                const checked = selectedUserIds.includes(member.userId);
                return (
                  <label
                    key={member.userId}
                    className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-[12.5px] text-[#31435F] transition hover:bg-[#F5F7FB] dark:text-slate-200 dark:hover:bg-white/5"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggle(member.userId)}
                      className="h-4 w-4 shrink-0 rounded border-[#DCE4F0] text-[#2563EB] focus:ring-blue-500/30 dark:border-slate-600"
                    />
                    <span className="truncate">{member.username ?? member.userId}</span>
                  </label>
                );
              })}
            </>
          )}
        </AnchoredPopover>
      )}
    </div>
  );
}
