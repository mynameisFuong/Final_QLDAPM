"use client";

import type { UnifiedThreadAdapterProps } from "@/app/workspace/inbox-shared";
import { FacebookThreadPane } from "@/app/workspace/facebook/inbox/facebook-thread-pane";

/**
 * Adapter wiring Facebook conversations inside `/omnichannel` to the reusable
 * `FacebookThreadPane` (ChatPanel + CustomerPanel + SendFailureDialog).
 */
export function FacebookThreadAdapter({
  conversationId,
  refreshSignal,
  isImportant,
  onToggleImportant,
  isResolved,
  onToggleResolved,
  listPinnedAt,
  onTogglePin,
  onBack,
  detailDrawerOpen,
  onDetailDrawerOpenChange,
  chatClassName,
  detailClassName,
  onConversationMutated,
}: UnifiedThreadAdapterProps) {
  return (
    <FacebookThreadPane
      threadId={conversationId}
      refreshSignal={refreshSignal}
      isImportant={isImportant}
      onToggleImportant={onToggleImportant}
      isResolved={isResolved}
      onToggleResolved={onToggleResolved}
      listPinnedAt={listPinnedAt}
      onTogglePin={onTogglePin}
      onBack={onBack}
      detailDrawerOpen={detailDrawerOpen}
      onDetailDrawerOpenChange={onDetailDrawerOpenChange}
      chatClassName={chatClassName}
      detailClassName={detailClassName}
      onConversationMutated={onConversationMutated}
    />
  );
}
