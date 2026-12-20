"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { useMediaQuery } from "@/app/platforms/hooks/use-media-query";
import { useModalFocus } from "@/app/components/use-modal-focus";
import {
  DetailPanelShell,
  DetailSectionCard,
  inboxUi,
  type UnifiedThreadAdapterProps,
  type UnifiedThreadMutation,
} from "@/app/workspace/inbox-shared";
import {
  useZaloThreadController,
  type ConversationUpdater,
} from "@/app/workspace/zalo/use-zalo-thread-controller";
import { ZaloDetailPane } from "@/app/workspace/zalo/zalo-detail-pane";
import {
  readableMessageText,
  type ZaloConversation,
} from "@/app/workspace/zalo/zalo-inbox-types";
import { ZaloThreadPane } from "@/app/workspace/zalo/zalo-thread-pane";

function toUnifiedMutation(conversation: ZaloConversation): UnifiedThreadMutation {
  const tail = conversation.messages[conversation.messages.length - 1];
  const tailPreview = tail ? readableMessageText(tail) : null;
  return {
    lastMessage: conversation.lastMessage,
    lastMessagePreview: tailPreview || conversation.lastMessage,
    lastMessageAt: conversation.lastMessageAt,
    lastMessageIsFromSelf: tail ? Boolean(tail.isFromSelf) : !conversation.needsReply,
    needsReply: conversation.needsReply,
    pinnedAt: conversation.pinnedAt,
    messageCount: conversation.messageCount,
    tags: conversation.tags.map((tag) => ({
      id: tag.id,
      name: tag.name,
      color: tag.color,
    })),
  };
}

/**
 * Adapter wiring Zalo conversations inside `/omnichannel` to the refactored
 * `useZaloThreadController`, `ZaloThreadPane`, and `ZaloDetailPane` while
 * honoring `UnifiedThreadAdapterProps`.
 */
export function ZaloThreadAdapter({
  conversationId,
  summary,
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
  chatClassName = "",
  detailClassName = "hidden 2xl:flex",
  onConversationMutated,
  onConversationRemoved,
}: UnifiedThreadAdapterProps & { onConversationRemoved?: () => void }) {
  const t = useTranslations("inbox.omnichannel");
  const router = useRouter();
  const jumpMessageId = useSearchParams().get("message");
  const wide = useMediaQuery("(min-width: 96rem)");
  const drawerVisible = !wide && detailDrawerOpen;
  const drawerRef = useRef<HTMLDivElement>(null);

  const [desktopDetailsOpen, setDesktopDetailsOpen] = useState(true);
  const [threadSearchOpen, setThreadSearchOpen] = useState(false);
  const [toolsConversationId, setToolsConversationId] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const onConversationMutatedRef = useRef(onConversationMutated);
  const latestConversationRef = useRef<ZaloConversation | null>(null);

  useEffect(() => {
    onConversationMutatedRef.current = onConversationMutated;
  }, [onConversationMutated]);

  const handleConversationFetched = useCallback((incoming: ZaloConversation) => {
    latestConversationRef.current = incoming;
    onConversationMutatedRef.current?.(toUnifiedMutation(incoming));
  }, []);

  const handleUpdateConversation = useCallback(
    (targetId: string, updater: ConversationUpdater) => {
      const current = latestConversationRef.current;
      if (!current || current.conversationId !== targetId) return;
      const next = updater(current);
      latestConversationRef.current = next;
      queueMicrotask(() => {
        onConversationMutatedRef.current?.(toUnifiedMutation(next));
      });
    },
    [],
  );

  const navigateToZaloThread = useCallback(
    (targetConversationId: string, messageId?: string | null) => {
      const params = new URLSearchParams(window.location.search);
      params.set("source", "ZALO");
      params.set("conversation", targetConversationId);
      if (messageId) params.set("message", messageId);
      else params.delete("message");
      onDetailDrawerOpenChange(false);
      router.push(`/omnichannel?${params}`, { scroll: false });
    },
    [router, onDetailDrawerOpenChange],
  );

  const openDetails = useCallback(() => {
    setThreadSearchOpen(false);
    setToolsConversationId(null);
    setDesktopDetailsOpen(true);
    onDetailDrawerOpenChange(!wide);
  }, [onDetailDrawerOpenChange, wide]);

  const controller = useZaloThreadController({
    conversationId,
    refreshSignal,
    detailsOpen: wide ? desktopDetailsOpen : drawerVisible,
    threadSearchOpen,
    onConversationFetched: handleConversationFetched,
    onUpdateConversation: handleUpdateConversation,
    onSelectExistingConversation: (existing) => navigateToZaloThread(existing.conversationId),
    onOpenSyncedConversation: (syncedId) => navigateToZaloThread(syncedId),
    onError: setErrorBanner,
    onOpenContactSearch: ({ error }) => setErrorBanner(error ?? null),
    onOpenDetailsPanel: openDetails,
  });

  useEffect(() => {
    latestConversationRef.current = controller.conversation;
  }, [controller.conversation]);

  const loadedId = controller.conversation?.conversationId;
  const { jumpToMessage } = controller;
  const jumpedTo = useRef<string | null>(null);
  useEffect(() => {
    if (!jumpMessageId || loadedId !== conversationId || jumpedTo.current === jumpMessageId) return;
    jumpedTo.current = jumpMessageId;
    void jumpToMessage(jumpMessageId);
    const url = new URL(window.location.href);
    url.searchParams.delete("message");
    window.history.replaceState(window.history.state, "", url);
  }, [conversationId, loadedId, jumpToMessage, jumpMessageId]);

  const closeDrawer = useCallback(() => {
    setThreadSearchOpen(false);
    setToolsConversationId(null);
    onDetailDrawerOpenChange(false);
  }, [onDetailDrawerOpenChange]);

  useModalFocus(drawerVisible, drawerRef);

  useEffect(() => {
    if (!drawerVisible) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeDrawer();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [drawerVisible, closeDrawer]);

  const toolsOpen = Boolean(
    controller.conversation && toolsConversationId === controller.conversation.conversationId,
  );

  const handleToggleDetails = () => {
    if (threadSearchOpen || toolsOpen) {
      setThreadSearchOpen(false);
      setToolsConversationId(null);
      setDesktopDetailsOpen(true);
      onDetailDrawerOpenChange(!wide);
      return;
    }
    if (wide) setDesktopDetailsOpen(!desktopDetailsOpen);
    else onDetailDrawerOpenChange(!detailDrawerOpen);
  };

  const handleToggleSearch = () => {
    const nextOpen = !threadSearchOpen;
    setToolsConversationId(null);
    setThreadSearchOpen(nextOpen);
    if (nextOpen) {
      setDesktopDetailsOpen(true);
      onDetailDrawerOpenChange(!wide);
    } else if (!wide) {
      onDetailDrawerOpenChange(false);
    }
  };

  const handleToggleTools = () => {
    if (!controller.conversation) return;
    const nextOpen = !toolsOpen;
    setThreadSearchOpen(false);
    controller.setToolsTab("home");
    setToolsConversationId(nextOpen ? controller.conversation.conversationId : null);
    if (nextOpen) {
      setDesktopDetailsOpen(true);
      onDetailDrawerOpenChange(!wide);
    } else if (!wide) {
      onDetailDrawerOpenChange(false);
    }
  };

  const handleOpenVoiceTool = () => {
    if (!controller.conversation) return;
    setThreadSearchOpen(false);
    controller.setToolsTab("voice");
    setToolsConversationId(controller.conversation.conversationId);
    setDesktopDetailsOpen(true);
    onDetailDrawerOpenChange(!wide);
  };

  const activeConversation = controller.conversation;

  const pinnedAt = listPinnedAt === undefined ? activeConversation?.pinnedAt ?? null : listPinnedAt;
  const togglePin = async () => {
    if (!activeConversation) return;
    const result = await onTogglePin(pinnedAt);
    if (result) controller.applyUpdate(conversationId, (item) => ({ ...item, pinnedAt: result.pinnedAt }));
  };

  const renderDetailContent = (forDrawer: boolean) => {
    if (!activeConversation) return null;
    return (
      <ZaloDetailPane
        conversation={{ ...activeConversation, pinnedAt }}
        readOnly={controller.isViewingOthers}
        detailsOpen={forDrawer ? true : desktopDetailsOpen}
        threadSearchOpen={threadSearchOpen}
        toolsConversationId={toolsConversationId}
        toolsTab={controller.toolsTab}
        profile={controller.profileState?.data ?? null}
        profileLoading={controller.profileLoading}
        profileError={controller.profileError}
        activeSender={controller.activeSender}
        senderResult={controller.senderResult}
        senderKey={controller.senderKey}
        groupMembers={controller.membersResult}
        membersLoading={controller.membersPendingId === activeConversation.conversationId}
        important={isImportant}
        resolved={isResolved}
        onCloseTools={() => setToolsConversationId(null)}
        onCloseSearch={() => setThreadSearchOpen(false)}
        onCloseDetails={() => {
          if (forDrawer) {
            closeDrawer();
          } else {
            setDesktopDetailsOpen(false);
          }
        }}
        onSwitchToSearch={() => {
          setToolsConversationId(null);
          setDesktopDetailsOpen(true);
          setThreadSearchOpen(true);
        }}
        onOpenTools={(tab) => {
          controller.setToolsTab(tab);
          setThreadSearchOpen(false);
          setDesktopDetailsOpen(true);
          setToolsConversationId(activeConversation.conversationId);
        }}
        onOpenFromTools={(targetId, messageId) => {
          setToolsConversationId(null);
          if (targetId === activeConversation.conversationId && messageId) {
            void controller.jumpToMessage(messageId);
            return;
          }
          navigateToZaloThread(targetId, messageId);
        }}
        onChangedFromTools={() => {
          void controller.refreshActiveConversation(activeConversation.conversationId);
        }}
        onJump={controller.jumpToMessage}
        onOpenMember={controller.openMemberProfile}
        onBackSender={() => controller.setSenderTarget(null)}
        onTogglePin={togglePin}
        onToggleImportant={onToggleImportant}
        onToggleResolved={onToggleResolved}
        onLeftGroup={() => {
          setToolsConversationId(null);
          closeDrawer();
          onConversationRemoved?.();
        }}
      />
    );
  };

  const showingDesktopPane =
    Boolean(activeConversation) && (desktopDetailsOpen || threadSearchOpen || toolsOpen);

  return (
    <>
      <ZaloThreadPane
        controller={controller}
        mode="omnichannel"
        className={`${chatClassName} h-full min-h-0`}
        mobileVisible
        detailOpen={wide ? desktopDetailsOpen : drawerVisible}
        threadSearchOpen={threadSearchOpen}
        toolsOpen={toolsOpen}
        important={isImportant}
        resolved={isResolved}
        isPinned={Boolean(pinnedAt)}
        phaseAErrorBanner={errorBanner}
        onBackMobile={onBack}
        onOpenDetails={openDetails}
        onToggleDetails={handleToggleDetails}
        onToggleSearch={handleToggleSearch}
        onToggleTools={handleToggleTools}
        onOpenVoiceTool={handleOpenVoiceTool}
        onToggleImportant={onToggleImportant}
        onToggleResolved={onToggleResolved}
        onTogglePin={togglePin}
      />

      {wide && showingDesktopPane ? (
        <div className={`${detailClassName} h-full min-h-0 flex-col overflow-hidden`}>
          {renderDetailContent(false)}
        </div>
      ) : (
        <DetailPanelShell
          className={detailClassName}
          variant="column"
          title={t("channelDetailsTitle")}
        >
          <DetailSectionCard>
            <p className={`text-[13px] font-medium ${inboxUi.textPrimary}`}>
              {summary?.contactName?.trim() || t("zaloUser")}
            </p>
            {activeConversation ? (
              <button
                type="button"
                onClick={() => setDesktopDetailsOpen(true)}
                className={`mt-3 inline-flex h-9 w-full items-center justify-center rounded-xl px-3 text-[13px] font-semibold ${inboxUi.primaryButton} ${inboxUi.focusRing}`}
              >
                {t("openThreadDetails")}
              </button>
            ) : (
              <p className={`mt-1 text-[12.5px] ${inboxUi.textMuted}`}>
                {t("loadingZaloDetails")}
              </p>
            )}
          </DetailSectionCard>
        </DetailPanelShell>
      )}

      {drawerVisible && (
        <div
          ref={drawerRef}
          className="fixed inset-0 z-50 2xl:hidden"
          role="dialog"
          aria-modal="true"
          aria-label={t("channelDetailsTitle")}
        >
          <button
            type="button"
            aria-label={t("closeDetails")}
            onClick={() => closeDrawer()}
            className="absolute inset-0 bg-slate-950/50 backdrop-blur-[2px]"
          />
          <div className="absolute inset-y-0 right-0 flex w-[min(92vw,360px)]">
            {activeConversation ? (
              <div className="h-full w-full">{renderDetailContent(true)}</div>
            ) : (
              <DetailPanelShell
                variant="drawer"
                title={t("channelDetailsTitle")}
                onClose={() => closeDrawer()}
              >
                <DetailSectionCard>
                  <p className={`text-[13px] ${inboxUi.textMuted}`}>
                    {t("loadingZaloDetails")}
                  </p>
                </DetailSectionCard>
              </DetailPanelShell>
            )}
          </div>
        </div>
      )}
    </>
  );
}
