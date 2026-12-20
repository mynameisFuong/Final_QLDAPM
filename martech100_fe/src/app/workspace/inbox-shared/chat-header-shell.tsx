"use client";

import type { ReactNode } from "react";
import { LuArrowLeft } from "react-icons/lu";
import { ConversationAvatar } from "./conversation-row";
import { inboxUi } from "./inbox-tokens";
import type { UnifiedInboxSource } from "./unified-inbox-types";

export type ChatHeaderShellProps = {
  title: string;
  subtitle?: ReactNode;
  avatar?: ReactNode;
  avatarUrl?: string | null;
  source?: UnifiedInboxSource;
  showChannelBadge?: boolean;
  onBack?: () => void;
  backLabel?: string;
  /** Optional click handler on avatar/title (e.g. open profile panel). */
  onTitleClick?: () => void;
  /** Right-aligned toolbar buttons (star, tag, search, pin, detail toggle...). */
  actions?: ReactNode;
  /** Optional bar directly under the header (e.g. Zalo pinned messages / tags strip). */
  subHeader?: ReactNode;
};

/**
 * Standardized Column 2 header matching the 64px height, Navy/Light divider,
 * avatar treatment, and responsive action alignment across FB & Zalo.
 */
export function ChatHeaderShell({
  title,
  subtitle,
  avatar,
  avatarUrl,
  source,
  showChannelBadge = false,
  onBack,
  backLabel = "Quay lại danh sách",
  onTitleClick,
  actions,
  subHeader,
}: ChatHeaderShellProps) {
  const identityContent = (
    <>
      {avatar ?? <ConversationAvatar
        name={title}
        avatarUrl={avatarUrl}
        source={source}
        showChannelBadge={showChannelBadge}
        size="sm"
      />}
      <div className="min-w-0 flex-1">
        <h2
          className={`truncate text-[16px] font-semibold leading-6 @md:text-[17px] ${inboxUi.textPrimary}`}
          title={title}
        >
          {title}
        </h2>
        {subtitle && (
          <div className={`mt-0.5 flex min-w-0 items-center gap-1 text-[12.5px] ${inboxUi.textSecondary}`}>
            {subtitle}
          </div>
        )}
      </div>
    </>
  );

  return (
    <div className={`shrink-0 border-b ${inboxUi.divider}`}>
      <header className="flex min-h-16 flex-wrap items-center gap-2 px-3 py-3 @md:flex-nowrap @md:gap-2.5 @md:px-4">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            aria-label={backLabel}
            title={backLabel}
            className={`md:hidden ${inboxUi.iconButton} ${inboxUi.focusRing}`}
          >
            <LuArrowLeft className="h-[18px] w-[18px]" aria-hidden="true" />
          </button>
        )}

        {onTitleClick ? (
          <button
            type="button"
            onClick={onTitleClick}
            className={`flex min-w-0 flex-1 items-center gap-2.5 rounded-xl py-0.5 pr-2 text-left transition hover:bg-black/[0.03] dark:hover:bg-white/[0.04] ${inboxUi.focusRing}`}
          >
            {identityContent}
          </button>
        ) : (
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            {identityContent}
          </div>
        )}

        {actions && (
          <div className="ml-auto flex w-full shrink-0 flex-wrap items-center justify-end gap-1 @md:w-auto @md:gap-1.5">
            {actions}
          </div>
        )}
      </header>
      {subHeader}
    </div>
  );
}
