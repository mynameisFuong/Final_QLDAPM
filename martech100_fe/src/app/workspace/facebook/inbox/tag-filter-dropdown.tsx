"use client";

import { AnchoredPopover } from "@/app/components/anchored-popover";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { CheckIcon, ChevronDownIcon, TagIcon } from "@/app/workspace/components/icons";

export type FilterableTag = { id: string; name: string; color: string };

/**
 * "Lọc theo tag" as a multi-select dropdown: empty `selectedTagIds` means no
 * filter (every conversation), non-empty is "has at least one of these
 * tags". Shared between the Facebook and Zalo inbox dashboards.
 */
export function TagFilterDropdown({
  tags,
  selectedTagIds,
  onChange,
}: {
  tags: FilterableTag[];
  selectedTagIds: string[];
  onChange: (tagIds: string[]) => void;
}) {
  const t = useTranslations("inbox.tagFilterDropdown");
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

  function toggle(tagId: string) {
    onChange(
      selectedTagIds.includes(tagId)
        ? selectedTagIds.filter((id) => id !== tagId)
        : [...selectedTagIds, tagId],
    );
  }

  const selectedNames = selectedTagIds
    .map((id) => tags.find((tag) => tag.id === id)?.name)
    .filter((name): name is string => Boolean(name));

  const label =
    selectedNames.length === 0
      ? t("allTags")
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
          selectedTagIds.length > 0
            ? "border-blue-300 bg-blue-50 text-[#2563EB] dark:border-blue-500/40 dark:bg-blue-500/10 dark:text-blue-300"
            : "border-[#DCE4F0] text-[#355071] hover:bg-[#F1F5FB] dark:border-slate-700 dark:text-slate-300 dark:hover:bg-white/5"
        }`}
      >
        <TagIcon className="h-3.5 w-3.5" />
        <span className="max-w-[180px] truncate">{label}</span>
        <ChevronDownIcon className="h-3.5 w-3.5" />
      </button>

      {open && (
        <AnchoredPopover anchorRef={containerRef} width={224} placement="bottom" align="start"
          role="listbox"
          aria-multiselectable="true"
          className="overflow-y-auto rounded-xl border border-[#E5EBF5] bg-white p-1.5 shadow-[0_12px_32px_rgba(28,56,104,0.14)] dark:border-slate-700 dark:bg-[#111827]"
        >
          <button
            type="button"
            role="option"
            aria-selected={selectedTagIds.length === 0}
            onClick={() => {
              onChange([]);
              setOpen(false);
            }}
            className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-[12.5px] font-semibold text-[#17243D] transition hover:bg-[#F5F7FB] dark:text-slate-100 dark:hover:bg-white/5"
          >
            {t("allTags")}
            {selectedTagIds.length === 0 && (
              <CheckIcon className="h-4 w-4 text-[#2563EB]" />
            )}
          </button>
          {tags.length === 0 ? (
            <p className="px-2.5 py-2 text-[12px] text-[#8290A8]">{t("noTags")}</p>
          ) : (
            <>
              <div className="my-1 h-px bg-[#EDF1F7] dark:bg-slate-800" />
              {tags.map((tag) => {
                const checked = selectedTagIds.includes(tag.id);
                return (
                  <label
                    key={tag.id}
                    className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-[12.5px] text-[#31435F] transition hover:bg-[#F5F7FB] dark:text-slate-200 dark:hover:bg-white/5"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggle(tag.id)}
                      className="h-4 w-4 shrink-0 rounded border-[#DCE4F0] text-[#2563EB] focus:ring-blue-500/30 dark:border-slate-600"
                    />
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: tag.color }}
                    />
                    <span className="truncate">{tag.name}</span>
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
