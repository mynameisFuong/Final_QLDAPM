"use client";

import { useTranslations } from "next-intl";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError, apiFetch } from "@/lib/api-client";
import { getZaloPersonalErrorMessage, reconnectZaloPersonalAccount } from "@/services/integrations";
import {
  createMemberZaloTag,
  deleteMemberZaloTag,
  getMemberZaloOlderMessages,
  getMemberZaloConversation,
  reactToMemberZaloMessage,
  sendMemberZaloMessage,
  setMemberConversationTags,
  undoMemberZaloMessage,
  updateMemberZaloTag,
} from "@/services/organizationsService";
import { useImagePreview, usePasteImage } from "@/app/workspace/facebook/inbox/clipboard-image";
import type { ZaloToolTab } from "./zalo-conversation-tools";
import { isConfirmedZaloAction, assertConfirmedZaloSend, isCurrentGroupSender, isMatchingSenderProfile, mergeZaloMessagePages } from "./zalo-inbox-state";
import type { PhaseACapabilities } from "./zalo-phase-a";
import { mergeUploadResult, validateZaloUpload, type BackendFileStatus, type QueuedZaloFile } from "./zalo-phase-a-state";
import {
  accountBlockedSendMessage,
  canAttemptSend,
  formatBytes,
  isDemoZaloAccount,
  MAX_ATTACHMENT_BYTES,
  mergeMessages,
  needsManualReconnect,
  normalizeConversationConnection,
  toZaloConversation,
  OLDER_PAGE_SIZE,
  readableMessageText,
  senderDisplayName,
  type ContactProfile,
  type GroupMembersResponse,
  type GroupSender,
  type SenderTarget,
  type ZaloAccount,
  type ZaloBackfillResult,
  type ZaloContactCard,
  type ZaloContactSearchResult,
  type ZaloConversation,
  type ZaloConversationProfile,
  type ZaloMention,
  type ZaloMessage,
  type ZaloTag,
} from "./zalo-inbox-types";

export type ConversationUpdater = (previous: ZaloConversation) => ZaloConversation;

export type UseZaloThreadControllerOptions = {
  conversationId: string | null;
  /** Provided by ZaloInboxDashboard when it owns the conversation list; omit in adapters like /omnichannel. */
  externalConversation?: ZaloConversation | null;
  /** Incrementing signal from an outer SSE stream (e.g. /omnichannel unified SSE) to merge new messages. */
  refreshSignal?: number;
  /** Set when an org admin inspects another member's inbox. */
  orgId?: string | null;
  viewAsUserId?: string | null;
  accounts?: ZaloAccount[];
  conversationsForContactLookup?: ZaloConversation[];
  phaseA?: PhaseACapabilities | null;
  detailsOpen: boolean;
  threadSearchOpen: boolean;
  /** Updates a conversation in the parent list (if parent owns `conversations`). */
  onUpdateConversation?: (conversationId: string, updater: ConversationUpdater) => void;
  /** Called after sending/refreshing updates the conversation from server. */
  onConversationFetched?: (conversation: ZaloConversation) => void;
  onDeleteTagFromFilter?: (tagId: string) => void;
  onSelectExistingConversation?: (conversation: ZaloConversation) => void | Promise<void>;
  onOpenSyncedConversation?: (conversationId: string, notice?: string) => void | Promise<void>;
  onOpenContactSearch?: (prefill: {
    accountId?: string | null;
    phone?: string;
    error?: string | null;
  }) => void;
  onReconnectCompleted?: () => void | Promise<void>;
  onError?: (message: string | null) => void;
  onOpenDetailsPanel?: () => void;
};

export function useZaloThreadController({
  conversationId,
  externalConversation,
  refreshSignal,
  orgId = null,
  viewAsUserId = null,
  accounts = [],
  conversationsForContactLookup = [],
  phaseA: externalPhaseA,
  detailsOpen,
  threadSearchOpen,
  onUpdateConversation,
  onConversationFetched,
  onDeleteTagFromFilter,
  onSelectExistingConversation,
  onOpenSyncedConversation,
  onOpenContactSearch,
  onReconnectCompleted,
  onError,
  onOpenDetailsPanel,
}: UseZaloThreadControllerOptions) {
  const tz = useTranslations("inbox.zalo");
  const isExternalManaged = externalConversation !== undefined;
  const [ownedConversation, setOwnedConversation] = useState<ZaloConversation | null>(null);
  const [threadLoadError, setThreadLoadError] = useState<string | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [threadLoading, setThreadLoading] = useState(false);

  const conversation = isExternalManaged ? externalConversation : ownedConversation;
  const activeConversationId = conversation?.conversationId ?? conversationId;
  const effectiveViewedAsUserId = conversation?.viewedAsUserId ?? viewAsUserId ?? null;
  const isViewingOthers = Boolean(effectiveViewedAsUserId);

  const [internalPhaseA, setInternalPhaseA] = useState<PhaseACapabilities | null>(null);
  const [internalPhaseAError, setInternalPhaseAError] = useState<string | null>(null);
  const phaseA = externalPhaseA !== undefined ? externalPhaseA : internalPhaseA;

  const [draft, setDraft] = useState("");
  const [draftMentions, setDraftMentions] = useState<ZaloMention[]>([]);
  const [attachment, setAttachment] = useState<File | null>(null);
  const [sending, setSending] = useState(false);
  const sendInFlightRef = useRef(false);
  const [pinsVersion, setPinsVersion] = useState(0);
  const [pinsState, setPinsState] = useState<{ conversationId: string; ids: string[] }>({
    conversationId: "",
    ids: [],
  });
  const [phaseANotice, setPhaseANotice] = useState<string | null>(null);
  const [fileQueues, setFileQueues] = useState<Record<string, QueuedZaloFile[]>>({});
  const [fileSendingConversationId, setFileSendingConversationId] = useState<string | null>(null);
  const fileSendLock = useRef(false);
  const [reactingId, setReactingId] = useState<string | null>(null);
  const [undoingId, setUndoingId] = useState<string | null>(null);
  const [reactionPickerFor, setReactionPickerFor] = useState<string | null>(null);
  const [reactionDetailsFor, setReactionDetailsFor] = useState<string | null>(null);
  const [replyTarget, setReplyTarget] = useState<{
    conversationId: string;
    message: ZaloMessage;
  } | null>(null);
  const [quoteJumpingId, setQuoteJumpingId] = useState<string | null>(null);
  const [messageSelection, setMessageSelection] = useState<{
    conversationId: string;
    ids: string[];
  } | null>(null);
  const [batchAction, setBatchAction] = useState<{
    conversationId: string;
    type: "forward" | "ONLY_ME";
    messages: ZaloMessage[];
  } | null>(null);
  const sendAttemptRef = useRef<{ key: string; attachment: File | null; requestId: string } | null>(
    null,
  );
  const replyAttemptRef = useRef<{ key: string; requestId: string } | null>(null);
  const reactionAttemptRef = useRef<{ key: string; requestId: string } | null>(null);
  const [addMemberOpen, setAddMemberOpen] = useState(false);
  const [messagingContact, setMessagingContact] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [reconnectingAccountId, setReconnectingAccountId] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [exhaustedThreads, setExhaustedThreads] = useState<Set<string>>(new Set());

  const [tags, setTags] = useState<ZaloTag[]>([]);
  const [tagDraft, setTagDraft] = useState("");
  const [tagBusy, setTagBusy] = useState(false);
  const [colorPickerTagId, setColorPickerTagId] = useState<string | null>(null);
  const colorPickerAnchorRef = useRef<HTMLElement>(null);
  const tagBarRef = useRef<HTMLDivElement | null>(null);

  const [profileState, setProfileState] = useState<{
    conversationId: string;
    data: ZaloConversationProfile;
  } | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [senderTarget, setSenderTarget] = useState<SenderTarget | null>(null);
  const [senderResult, setSenderResult] = useState<{
    key: string;
    data: ContactProfile | null;
    error: string | null;
  } | null>(null);
  const [membersResult, setMembersResult] = useState<GroupMembersResponse | null>(null);
  const [membersPendingId, setMembersPendingId] = useState<string | null>(null);

  const messagesContainerRef = useRef<HTMLDivElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const activeIdRef = useRef<string | null>(conversationId);
  const conversationRef = useRef<ZaloConversation | null>(conversation);
  const loadingOlderRef = useRef(false);
  const backfillCursorRef = useRef<Map<string, string | null>>(new Map());
  const loadOlderMessagesRef = useRef<(target: ZaloConversation) => void>(() => undefined);
  const searchJumpRef = useRef<{ conversationId: string; messageId: string } | null>(null);
  const [toolsTab, setToolsTab] = useState<ZaloToolTab | "home">("home");

  useEffect(() => {
    activeIdRef.current = conversationId;
  }, [conversationId]);

  useEffect(() => {
    conversationRef.current = conversation;
  }, [conversation]);

  // Fetch capabilities if the caller (e.g. Omnichannel adapter) didn't pass them.
  useEffect(() => {
    if (externalPhaseA !== undefined || isViewingOthers) return;
    const controller = new AbortController();
    apiFetch<{
      phaseA: PhaseACapabilities;
      features?: Pick<PhaseACapabilities, "reply" | "reaction">;
      phaseC2?: Pick<PhaseACapabilities, "reminders">;
    }>("inbox/zalo/capabilities", { signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted) {
          setInternalPhaseA(
            result.phaseA ? { ...result.phaseA, ...result.features, ...result.phaseC2 } : null,
          );
          setInternalPhaseAError(
            result.phaseA ? null : tz("theServerHasNotReportedWhichMessageActions"),
          );
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setInternalPhaseA(null);
          setInternalPhaseAError(tz("couldNotLoadMessageCapabilitiesSomeActionsAre"));
        }
      });
    return () => controller.abort();
  }, [externalPhaseA, isViewingOthers, tz]);

  const applyUpdate = useCallback(
    (targetConversationId: string, updater: ConversationUpdater) => {
      onUpdateConversation?.(targetConversationId, updater);
      setOwnedConversation((previous) =>
        previous && previous.conversationId === targetConversationId ? updater(previous) : previous,
      );
    },
    [onUpdateConversation],
  );

  const refreshActiveConversation = useCallback(
    async (targetConversationId: string, signal?: AbortSignal) => {
      const incoming = effectiveViewedAsUserId && orgId
        ? toZaloConversation(await getMemberZaloConversation(orgId, effectiveViewedAsUserId, targetConversationId), effectiveViewedAsUserId)
        : normalizeConversationConnection(await apiFetch<ZaloConversation>(
            `inbox/zalo/conversations/${encodeURIComponent(targetConversationId)}`,
            { signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(12_000)]) : AbortSignal.timeout(12_000) },
          ));
      if (signal?.aborted || activeIdRef.current !== targetConversationId) return null;
      onConversationFetched?.(incoming);
      setOwnedConversation((previous) => {
        if (activeIdRef.current !== targetConversationId) return previous;
        const existing = previous?.conversationId === targetConversationId ? previous : undefined;
        return {
          ...incoming,
          viewedAsUserId: existing?.viewedAsUserId,
          messages: mergeMessages(existing?.messages ?? [], incoming.messages),
        };
      });
      return incoming;
    },
    [onConversationFetched, effectiveViewedAsUserId, orgId],
  );

  // Standalone fetch for adapters where `externalConversation` is not passed.
  useEffect(() => {
    if (isExternalManaged) return;
    if (!conversationId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clearing standalone thread state when selection clears
      setOwnedConversation(null);
      setThreadLoading(false);
      return;
    }
    const controller = new AbortController();
    setOwnedConversation((previous) =>
      previous?.conversationId === conversationId ? previous : null,
    );
    setThreadLoadError(null);
    setThreadLoading(true);
    void refreshActiveConversation(conversationId, controller.signal)
      .catch((error) => {
        if (!controller.signal.aborted) {
          if (error instanceof ApiError && [403, 404].includes(error.status)) {
            setOwnedConversation(null);
            setThreadLoadError(tz("conversationUnavailable"));
          } else {
            setThreadLoadError(error instanceof Error ? error.message : tz("couldNotLoadZaloConversations2"));
          }
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setThreadLoading(false);
      });
    return () => controller.abort();
  }, [conversationId, isExternalManaged, loadAttempt, refreshActiveConversation, tz]);

  // React to parent SSE refreshSignal in standalone/adapter mode without discarding older loaded pages.
  const prevRefreshSignalRef = useRef(refreshSignal);
  useEffect(() => {
    if (refreshSignal === undefined || refreshSignal === prevRefreshSignalRef.current) return;
    prevRefreshSignalRef.current = refreshSignal;
    if (!conversationId || isExternalManaged) return;
    const controller = new AbortController();
    void refreshActiveConversation(conversationId, controller.signal).catch(() => undefined);
    return () => controller.abort();
  }, [conversationId, isExternalManaged, refreshActiveConversation, refreshSignal]);

  const clearAttachment = useCallback(() => {
    setAttachment(null);
  }, []);

  const focusComposer = useCallback(() => {
    requestAnimationFrame(() => composerRef.current?.focus({ preventScroll: true }));
  }, []);

  const queueSearchJump = useCallback((targetConversationId: string, messageId: string) => {
    searchJumpRef.current = { conversationId: targetConversationId, messageId };
  }, []);

  // Reset all transient thread state whenever the active conversation changes.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- isolate transient state between conversations
    setDraft("");
    setDraftMentions([]);
    setAttachment(null);
    setReplyTarget(null);
    setSendError(null);
    setPhaseANotice(null);
    setAddMemberOpen(false);
    setReactionPickerFor(null);
    setReactionDetailsFor(null);
    setColorPickerTagId(null);
    setSenderTarget(null);
    setMembersResult(null);
    setMessageSelection(null);
    setBatchAction(null);
    if (conversationId) focusComposer();
  }, [conversationId, focusComposer]);

  useEffect(() => {
    if (!colorPickerTagId) return;
    function handlePointerDown(event: MouseEvent) {
      if (!tagBarRef.current?.contains(event.target as Node)) setColorPickerTagId(null);
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setColorPickerTagId(null);
    }
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [colorPickerTagId]);

  const attachmentPreview = useImagePreview(attachment);

  const acceptAttachment = useCallback(
    (file: File) => {
      const maxBytes = phaseA?.multiFileSend?.maxFileBytes ?? MAX_ATTACHMENT_BYTES;
      if (file.size > maxBytes) {
        setSendError(tz("fileExceedsTheCurrentSendingLimit", { value1: formatBytes(maxBytes) ?? `${maxBytes} B` }));
        return false;
      }
      setSendError(null);
      setAttachment(file);
      return true;
    },
    [phaseA?.multiFileSend?.maxFileBytes, tz],
  );

  usePasteImage(Boolean(conversationId) && !sending && !isViewingOthers, acceptAttachment);

  // Scroll to bottom when opening a thread or receiving a new tail message.
  useEffect(() => {
    if (!conversation || threadSearchOpen) return;
    bottomRef.current?.scrollIntoView({ block: "end" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversation?.conversationId, conversation?.messageCount]);

  const selectedAccountId = conversation?.account.accountId ?? null;
  const selectedGroupId = conversation?.threadType === "GROUP" ? conversation.threadId : null;
  const activeSender = isCurrentGroupSender(senderTarget, conversation) ? senderTarget : null;
  const senderKey = activeSender
    ? `${activeSender.sourceAccountId}:${activeSender.groupId}:${activeSender.userId}`
    : null;

  const openMemberProfile = useCallback(
    (member: GroupSender) => {
      const current = conversationRef.current;
      if (!current || current.threadType !== "GROUP" || !member.userId) return;
      setSenderResult(null);
      setSenderTarget({
        ...member,
        sourceAccountId: current.account.accountId,
        conversationId: current.conversationId,
        groupId: current.threadId,
      });
      onOpenDetailsPanel?.();
    },
    [onOpenDetailsPanel],
  );

  useEffect(() => {
    if (!detailsOpen || !activeSender || !senderKey || isViewingOthers) return;
    const controller = new AbortController();
    const target = activeSender;
    const key = senderKey;
    apiFetch<ContactProfile>(
      `integrations/zalo-personal/accounts/${encodeURIComponent(target.sourceAccountId)}/contacts/${encodeURIComponent(target.userId)}/profile`,
      { signal: controller.signal },
    )
      .then((data) => {
        if (!isMatchingSenderProfile(target, data)) {
          throw new Error(tz("profileDoesNotMatchTheSenderOrSource"));
        }
        if (!controller.signal.aborted) setSenderResult({ key, data, error: null });
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          setSenderResult({
            key,
            data: null,
            error: error instanceof Error ? error.message : tz("profileUnavailable"),
          });
        }
      });
    return () => controller.abort();
  }, [activeSender, detailsOpen, isViewingOthers, senderKey, tz]);

  useEffect(() => {
    if (activeSender || isViewingOthers || !activeConversationId || !selectedGroupId) return;
    const controller = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading belongs to this group's roster request
    setMembersPendingId(activeConversationId);
    apiFetch<GroupMembersResponse>(
      `inbox/zalo/conversations/${encodeURIComponent(activeConversationId)}/members`,
      { signal: controller.signal },
    )
      .then((data) => {
        if (
          !controller.signal.aborted &&
          data.conversationId === activeConversationId &&
          data.sourceAccountId === selectedAccountId &&
          data.groupId === selectedGroupId
        ) {
          setMembersResult(data);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (!controller.signal.aborted) setMembersPendingId(null);
      });
    return () => controller.abort();
  }, [activeConversationId, activeSender, isViewingOthers, selectedAccountId, selectedGroupId]);

  useEffect(() => {
    if (!detailsOpen || !activeConversationId || isViewingOthers || activeSender) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- panel state must not leak across selection/read-only mode changes
      setProfileLoading(false);
      setProfileError(null);
      setProfileState(null);
      return;
    }

    const controller = new AbortController();
    const targetId = activeConversationId;
    setProfileLoading(true);
    setProfileError(null);
    setProfileState(null);

    apiFetch<ZaloConversationProfile>(
      `inbox/zalo/conversations/${encodeURIComponent(targetId)}/profile`,
      { signal: controller.signal },
    )
      .then((data) => {
        if (!controller.signal.aborted) setProfileState({ conversationId: targetId, data });
      })
      .catch((caughtError) => {
        if (controller.signal.aborted) return;
        setProfileError(
          caughtError instanceof Error ? caughtError.message : tz("couldNotLoadTheZaloProfile"),
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) setProfileLoading(false);
      });

    return () => controller.abort();
  }, [activeConversationId, activeSender, detailsOpen, isViewingOthers, tz]);

  // Reload tag catalogue whenever the active nick changes.
  useEffect(() => {
    if (!selectedAccountId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clearing stale tags for the previous thread
      setTags([]);
      return;
    }
    if (isViewingOthers && (!effectiveViewedAsUserId || !orgId)) {
      setTags([]);
      return;
    }
    let cancelled = false;
    const request =
      effectiveViewedAsUserId && orgId
        ? import("@/services/organizationsService").then(({ listMemberZaloTags }) =>
            listMemberZaloTags(orgId, effectiveViewedAsUserId, selectedAccountId),
          )
        : apiFetch<ZaloTag[]>(`inbox/zalo/tags?accountId=${selectedAccountId}`);
    request
      .then((result) => {
        if (!cancelled) setTags(result);
      })
      .catch(() => {
        if (!cancelled) setTags([]);
      });
    return () => {
      cancelled = true;
    };
  }, [effectiveViewedAsUserId, isViewingOthers, orgId, selectedAccountId]);

  const applyConversationTags = useCallback(
    async (targetConversationId: string, tagIds: string[]) => {
      setTagBusy(true);
      setSendError(null);
      try {
        if (effectiveViewedAsUserId && orgId) {
          await setMemberConversationTags(orgId, effectiveViewedAsUserId, targetConversationId, tagIds);
        } else {
          await apiFetch(`inbox/zalo/conversations/${targetConversationId}/tags`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ tags: tagIds }),
          });
        }
        applyUpdate(targetConversationId, (item) => ({
          ...item,
          tags: tags.filter((tag) => tagIds.includes(tag.id)),
        }));
      } catch (caughtError) {
        setSendError(caughtError instanceof Error ? caughtError.message : tz("couldNotUpdateTags"));
      } finally {
        setTagBusy(false);
      }
    },
    [applyUpdate, effectiveViewedAsUserId, orgId, tags, tz],
  );

  const handleCreateTag = useCallback(async () => {
    const name = tagDraft.trim();
    if (!name || !selectedAccountId || !conversation) return;
    setTagBusy(true);
    setSendError(null);
    try {
      const created =
        effectiveViewedAsUserId && orgId
          ? await createMemberZaloTag(orgId, effectiveViewedAsUserId, {
              accountId: selectedAccountId,
              name,
            })
          : await apiFetch<ZaloTag>("inbox/zalo/tags", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ accountId: selectedAccountId, name }),
            });
      setTags((previous) => [...previous, created]);
      setTagDraft("");
      const nextTagIds = [...conversation.tags.map((tag) => tag.id), created.id];
      if (effectiveViewedAsUserId && orgId) {
        await setMemberConversationTags(orgId, effectiveViewedAsUserId, conversation.conversationId, nextTagIds);
      } else {
        await apiFetch(`inbox/zalo/conversations/${conversation.conversationId}/tags`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ tags: nextTagIds }),
        });
      }
      applyUpdate(conversation.conversationId, (item) => ({
        ...item,
        tags: [...item.tags, created],
      }));
    } catch (caughtError) {
      setSendError(caughtError instanceof Error ? caughtError.message : tz("couldnTCreateTheTag"));
    } finally {
      setTagBusy(false);
    }
  }, [applyUpdate, conversation, effectiveViewedAsUserId, orgId, selectedAccountId, tagDraft, tz]);

  const handleChangeTagColor = useCallback(
    async (tagId: string, color: string) => {
      setColorPickerTagId(null);
      setTagBusy(true);
      setSendError(null);
      try {
        const updated =
          effectiveViewedAsUserId && orgId
            ? await updateMemberZaloTag(orgId, effectiveViewedAsUserId, tagId, { color })
            : await apiFetch<ZaloTag>(`inbox/zalo/tags/${tagId}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ color }),
              });
        setTags((previous) => previous.map((tag) => (tag.id === tagId ? updated : tag)));
        if (conversation) {
          applyUpdate(conversation.conversationId, (item) => ({
            ...item,
            tags: item.tags.map((tag) => (tag.id === tagId ? updated : tag)),
          }));
        }
      } catch (caughtError) {
        setSendError(caughtError instanceof Error ? caughtError.message : tz("couldNotChangeTheTagColor"));
      } finally {
        setTagBusy(false);
      }
    },
    [applyUpdate, conversation, effectiveViewedAsUserId, orgId, tz],
  );

  const handleDeleteTag = useCallback(
    async (tag: ZaloTag) => {
      if (
        !window.confirm(
          tz("deleteTagFromAllConversationsUsingIt", { value1: tag.name }),
        )
      ) {
        return;
      }
      setColorPickerTagId(null);
      setTagBusy(true);
      setSendError(null);
      try {
        if (effectiveViewedAsUserId && orgId) {
          await deleteMemberZaloTag(orgId, effectiveViewedAsUserId, tag.id);
        } else {
          await apiFetch(`inbox/zalo/tags/${tag.id}`, { method: "DELETE" });
        }
        setTags((previous) => previous.filter((item) => item.id !== tag.id));
        onDeleteTagFromFilter?.(tag.id);
        if (conversation) {
          applyUpdate(conversation.conversationId, (item) => ({
            ...item,
            tags: item.tags.filter((existing) => existing.id !== tag.id),
          }));
        }
      } catch (caughtError) {
        setSendError(caughtError instanceof Error ? caughtError.message : tz("couldNotDeleteTheTag"));
      } finally {
        setTagBusy(false);
      }
    },
    [applyUpdate, conversation, effectiveViewedAsUserId, onDeleteTagFromFilter, orgId, tz],
  );

  const handleReconnectAccount = useCallback(
    async (accountId: string) => {
      if (reconnectingAccountId) return;
      setReconnectingAccountId(accountId);
      setSendError(null);
      try {
        const account = await reconnectZaloPersonalAccount(accountId);
        if (!account.connected) {
          setSendError(tz("scanTheQrCodeAgainInSettingsTo"));
          return;
        }
        await onReconnectCompleted?.();
        if (activeIdRef.current) {
          await refreshActiveConversation(activeIdRef.current).catch(() => undefined);
        }
      } catch (caughtError) {
        setSendError(getZaloPersonalErrorMessage(caughtError));
      } finally {
        setReconnectingAccountId(null);
      }
    },
    [onReconnectCompleted, reconnectingAccountId, refreshActiveConversation, tz],
  );

  const selectingMessages =
    messageSelection?.conversationId === conversation?.conversationId && Boolean(messageSelection);
  const selectedMessages =
    conversation?.messages.filter(
      (message) =>
        selectingMessages &&
        messageSelection?.ids.includes(message.messageId) &&
        !message.undoneAt &&
        !message.pending,
    ) ?? [];

  const toggleMessageSelection = useCallback(
    (messageId: string) => {
      const current = conversationRef.current;
      if (!current) return;
      const targetId = current.conversationId;
      setMessageSelection((prev) => {
        const ids = prev?.conversationId === targetId ? prev.ids : [];
        return {
          conversationId: targetId,
          ids: ids.includes(messageId) ? ids.filter((id) => id !== messageId) : [...ids, messageId],
        };
      });
    },
    [],
  );

  const queueZaloFiles = useCallback(
    (files: File[]) => {
      const currentConv = conversationRef.current;
      const limits = phaseA?.multiFileSend;
      if (!currentConv || isViewingOthers || currentConv.account.status !== "connected" || !limits?.supported) {
        setSendError(tz("multipleFileSendingIsUnavailableOrTheAccount"));
        return;
      }
      if (fileSendingConversationId === currentConv.conversationId) return;
      const current = (fileQueues[currentConv.conversationId] ?? []).filter(
        (entry) => entry.status !== "success",
      );
      const error = validateZaloUpload([...current.map((entry) => entry.file), ...files], limits);
      if (error) {
        setSendError(error);
        return;
      }
      setFileQueues((previous) => ({
        ...previous,
        [currentConv.conversationId]: [
          ...(previous[currentConv.conversationId] ?? []).filter((entry) => entry.status !== "success"),
          ...files.map((file) => ({ id: crypto.randomUUID(), file, status: "pending" as const })),
        ],
      }));
      setSendError(null);
    },
    [fileQueues, fileSendingConversationId, isViewingOthers, phaseA?.multiFileSend, tz],
  );

  const removeQueuedFile = useCallback(
    (id: string) => {
      if (!activeConversationId) return;
      setFileQueues((previous) => ({
        ...previous,
        [activeConversationId]: (previous[activeConversationId] ?? []).filter(
          (entry) => entry.id !== id,
        ),
      }));
    },
    [activeConversationId],
  );

  const sendFileEntries = useCallback(
    async (targetConv: ZaloConversation, entries: QueuedZaloFile[]) => {
      if (
        !entries.length ||
        fileSendLock.current ||
        fileSendingConversationId ||
        isViewingOthers ||
        targetConv.account.status !== "connected"
      ) {
        return;
      }
      const limits = phaseA?.multiFileSend;
      if (!limits?.supported) {
        setSendError(tz("theServerDoesNotSupportSendingMultipleFiles"));
        return;
      }
      const invalid = validateZaloUpload(
        entries.map((entry) => entry.file),
        limits,
      );
      if (invalid) {
        setSendError(invalid);
        return;
      }
      const targetId = targetConv.conversationId;
      const ids = entries.map((entry) => entry.id);
      const requestId = crypto.randomUUID();
      fileSendLock.current = true;
      setFileSendingConversationId(targetId);
      setFileQueues((previous) => ({
        ...previous,
        [targetId]: (previous[targetId] ?? []).map((entry) => {
          const batchIndex = ids.indexOf(entry.id);
          return batchIndex < 0 ? entry : { ...entry, status: "sending", requestId, batchIndex };
        }),
      }));
      setSendError(null);
      const form = new FormData();
      form.set("conversationId", targetId);
      form.set("requestId", requestId);
      form.set("confirm", "true");
      entries.forEach((entry) => form.append("files", entry.file));
      type FileActionResult = { sourceAccountId?: string; files?: BackendFileStatus[] };
      let result: FileActionResult | null = null;
      let failure: string | null = null;
      let pollBusy = false;
      let finished = false;
      const pollController = new AbortController();
      const poll = setInterval(() => {
        if (pollBusy || finished) return;
        pollBusy = true;
        apiFetch<{ result?: FileActionResult }>(`inbox/zalo/actions/${requestId}`, {
          signal: pollController.signal,
        })
          .then((action) => {
            if (finished || action.result?.sourceAccountId !== targetConv.account.accountId) return;
            const progress = action.result.files;
            setFileQueues((previous) => ({
              ...previous,
              [targetId]: (previous[targetId] ?? []).map((entry) => {
                const index = ids.indexOf(entry.id);
                const file = progress?.find((item) => item.index === index);
                if (index < 0 || !file) return entry;
                return file.status === "SUCCESS" || file.status === "FAILED" || file.status === "UNCERTAIN"
                  ? mergeUploadResult([entry], ids, progress)[0]
                  : { ...entry, status: file.phase === "uploading" ? "uploading" : "sending" };
              }),
            }));
          })
          .catch(() => undefined)
          .finally(() => {
            pollBusy = false;
          });
      }, 1500);
      try {
        result = await apiFetch<FileActionResult>("/api/zalo/inbox/files", {
          method: "POST",
          body: form,
          signal: AbortSignal.timeout(150_000),
        });
      } catch (caught) {
        failure = caught instanceof Error ? caught.message : tz("couldNotConfirmTheFileTransfer");
        try {
          const status = await apiFetch<{ result?: FileActionResult | null }>(
            `inbox/zalo/actions/${requestId}`,
            { signal: AbortSignal.timeout(10_000) },
          );
          result = status.result ?? null;
        } catch {
          /* Unknown outcome: never automatically retry. */
        }
        if (!result && caught instanceof ApiError && [400, 422].includes(caught.status)) {
          result = {
            sourceAccountId: targetConv.account.accountId,
            files: entries.map((_, index) => ({
              index,
              status: "FAILED",
              messageId: null,
              errorCode: "VALIDATION_REJECTED",
            })),
          };
        }
      } finally {
        finished = true;
        clearInterval(poll);
        pollController.abort();
        fileSendLock.current = false;
      }
      if (result && result.sourceAccountId !== targetConv.account.accountId) {
        failure = tz("fileAccountMismatch");
        result = null;
      }
      const settled = mergeUploadResult(
        entries.map((entry, batchIndex) => ({ ...entry, requestId, batchIndex })),
        ids,
        result?.files,
      );
      setFileQueues((previous) => ({
        ...previous,
        [targetId]: (previous[targetId] ?? []).map(
          (entry) => settled.find((item) => item.id === entry.id) ?? entry,
        ),
      }));
      if (activeIdRef.current === targetId) {
        setSendError(failure);
        setPhaseANotice(
          result?.files?.every((file) => file.status === "SUCCESS")
            ? tz("zaloConfirmedAllFiles")
            : tz("someFilesAreUnconfirmedCheckEachFileS"),
        );
      }
      setFileSendingConversationId(null);
      if (result?.files?.some((file) => file.status === "SUCCESS")) {
        void refreshActiveConversation(targetId);
      }
      focusComposer();
    },
    [fileSendingConversationId, focusComposer, isViewingOthers, phaseA?.multiFileSend, refreshActiveConversation, tz],
  );

  const checkFileStatus = useCallback(
    async (targetConv: ZaloConversation, id: string) => {
      const current = fileQueues[targetConv.conversationId] ?? [];
      const entry = current.find(
        (item) => item.id === id && item.status === "uncertain" && item.requestId,
      );
      if (!entry?.requestId) return;
      try {
        const action = await apiFetch<{
          result?: { sourceAccountId?: string; files?: BackendFileStatus[] };
        }>(`inbox/zalo/actions/${entry.requestId}`);
        if (action.result?.sourceAccountId !== targetConv.account.accountId) {
          throw new Error(tz("sourceAccountDoesNotMatch"));
        }
        const batch = current.filter((item) => item.requestId === entry.requestId);
        const ids = Array.from(
          { length: Math.max(...batch.map((item) => item.batchIndex ?? 0)) + 1 },
          (_, index) => batch.find((item) => item.batchIndex === index)?.id ?? "removed",
        );
        const settled = mergeUploadResult(batch, ids, action.result.files);
        setFileQueues((previous) => ({
          ...previous,
          [targetConv.conversationId]: (previous[targetConv.conversationId] ?? []).map(
            (item) => settled.find((next) => next.id === item.id) ?? item,
          ),
        }));
      } catch (caught) {
        if (activeIdRef.current === targetConv.conversationId) {
          setSendError(
            caught instanceof Error ? caught.message : tz("statusUnavailableFilesWereNotSentAgain"),
          );
        }
      }
    },
    [fileQueues, tz],
  );

  const jumpToMessage = useCallback(
    async (messageId: string) => {
      const currentConv = conversationRef.current;
      if (!currentConv) return false;
      const scroll = () => {
        const node = document.getElementById(`zalo-message-${messageId}`);
        node?.scrollIntoView({ behavior: "smooth", block: "center" });
        document
          .querySelectorAll("[data-search-highlight]")
          .forEach((element) => element.removeAttribute("data-search-highlight"));
        node?.setAttribute("data-search-highlight", "true");
        node?.focus({ preventScroll: true });
      };
      if (currentConv.messages.some((message) => message.messageId === messageId)) {
        scroll();
        return true;
      }
      if (isViewingOthers) {
        onError?.(tz("theOriginalMessageIsOutsideTheHistoryLoaded"));
        return false;
      }
      try {
        const context = await apiFetch<{
          conversationId: string;
          sourceAccountId: string;
          messages: ZaloMessage[];
        }>(
          `inbox/zalo/conversations/${encodeURIComponent(currentConv.conversationId)}/messages/${encodeURIComponent(messageId)}/context`,
        );
        if (activeIdRef.current !== currentConv.conversationId) return false;
        if (
          context.conversationId !== currentConv.conversationId ||
          context.sourceAccountId !== currentConv.account.accountId
        ) {
          throw new Error(tz("messageContextDoesNotMatchTheAccount"));
        }
        if (!context.messages.some((message) => message.messageId === messageId)) {
          throw new Error(tz("theMessageIsOutsideTheAvailableHistory"));
        }
        applyUpdate(context.conversationId, (item) => ({
          ...item,
          messages: [
            ...new Map(
              [...item.messages, ...context.messages].map((message) => [message.messageId, message]),
            ).values(),
          ].sort((a, b) => a.sentAt.localeCompare(b.sentAt)),
        }));
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() =>
            requestAnimationFrame(() => {
              scroll();
              resolve();
            }),
          ),
        );
        return true;
      } catch (error) {
        if (activeIdRef.current === currentConv.conversationId) {
          onError?.(error instanceof Error ? error.message : tz("originalMessageUnavailable"));
        }
        return false;
      }
    },
    [applyUpdate, isViewingOthers, onError, tz],
  );

  useEffect(() => {
    const target = searchJumpRef.current;
    if (!target || conversation?.conversationId !== target.conversationId) return;
    searchJumpRef.current = null;
    void jumpToMessage(target.messageId);
  }, [conversation, jumpToMessage]);

  const jumpToQuotedMessage = useCallback(
    async (message: ZaloMessage) => {
      const currentConv = conversationRef.current;
      const quote = message.quotedMessage;
      if (!currentConv || !quote?.msgId || quoteJumpingId) return;
      const matches = (item: ZaloMessage) =>
        item.id === String(quote.msgId) &&
        (!quote.uidFrom || (item.senderId ?? item.from.id) === quote.uidFrom);
      const loaded = currentConv.messages.find(matches);
      if (loaded) {
        await jumpToMessage(loaded.messageId);
        return;
      }
      if (isViewingOthers) {
        onError?.(tz("theQuotedMessageIsOutsideTheHistoryLoaded"));
        return;
      }
      setQuoteJumpingId(message.messageId);
      try {
        let oldest = currentConv.messages[0]?.sentAt;
        const history: ZaloMessage[] = [];
        for (let page = 0; oldest && page < 10; page++) {
          const data = await apiFetch<{ messages: ZaloMessage[]; hasMore: boolean }>(
            `inbox/zalo/conversations/${encodeURIComponent(currentConv.conversationId)}/messages?${new URLSearchParams({ before: oldest, limit: "100" })}`,
          );
          if (activeIdRef.current !== currentConv.conversationId) return;
          history.push(...data.messages);
          const original = data.messages.find(matches);
          if (original) {
            applyUpdate(currentConv.conversationId, (item) => ({
              ...item,
              messages: mergeZaloMessagePages(item.messages, history),
            }));
            requestAnimationFrame(() =>
              requestAnimationFrame(() => {
                const node = document.getElementById(`zalo-message-${original.messageId}`);
                node?.scrollIntoView({ behavior: "smooth", block: "center" });
                node?.focus({ preventScroll: true });
              }),
            );
            return;
          }
          const next = data.messages[0]?.sentAt;
          if (!data.hasMore || !next || next >= oldest) break;
          oldest = next;
        }
        onError?.(
          tz("theOriginalMessageWasNotFoundInThe"),
        );
      } catch (error) {
        if (activeIdRef.current === currentConv.conversationId) {
          onError?.(error instanceof Error ? error.message : tz("couldNotLoadTheOriginalMessage"));
        }
      } finally {
        setQuoteJumpingId(null);
      }
    },
    [applyUpdate, isViewingOthers, jumpToMessage, onError, quoteJumpingId, tz],
  );

  const onPhaseARecalled = useCallback(
    (messageId: string, mode: "EVERYONE" | "ONLY_ME", undoneAt?: string) => {
      if (!activeConversationId) return;
      applyUpdate(activeConversationId, (item) => ({
        ...item,
        messages:
          mode === "ONLY_ME"
            ? item.messages.filter((msg) => msg.messageId !== messageId)
            : item.messages.map((msg) =>
                msg.messageId === messageId ? { ...msg, undoneAt: undoneAt ?? msg.undoneAt } : msg,
              ),
      }));
    },
    [activeConversationId, applyUpdate],
  );

  const handleSend = useCallback(async () => {
    const currentConv = conversationRef.current;
    const submittedDraft = draft;
    const submittedAttachment = attachment;
    const text = submittedDraft.trim();
    const leadingTrim = submittedDraft.length - submittedDraft.trimStart().length;
    const submittedMentions = draftMentions
      .map((mention) => ({ ...mention, pos: mention.pos - leadingTrim }))
      .filter(
        (mention) =>
          mention.pos >= 0 &&
          mention.pos + mention.len <= text.length &&
          text.charAt(mention.pos) === "@",
      );
    const quote =
      replyTarget && replyTarget.conversationId === currentConv?.conversationId
        ? currentConv.messages.find((message) => message.messageId === replyTarget.message.messageId) ??
          replyTarget.message
        : null;
    if (!currentConv || (!text && !submittedAttachment) || sending || sendInFlightRef.current) {
      focusComposer();
      return;
    }

    const targetViewedAsUserId = currentConv.viewedAsUserId ?? viewAsUserId ?? null;
    if (targetViewedAsUserId && (!orgId || quote)) {
      setSendError(tz("couldNotSendZaloMessage"));
      return;
    }

    if (
      !canAttemptSend(currentConv.account.status) &&
      reconnectingAccountId !== currentConv.account.accountId
    ) {
      setSendError(accountBlockedSendMessage(currentConv.account.status));
      focusComposer();
      return;
    }

    if (
      quote &&
      (submittedAttachment || !text || text.length > 4000 || !quote.canQuote || quote.undoneAt)
    ) {
      setSendError(
        tz("repliesRequireValidQuoteMetadataAndSupportUp"),
      );
      return;
    }

    sendInFlightRef.current = true;
    const targetId = currentConv.conversationId;
    setSending(true);
    setSendError(null);
    setDraft("");
    setDraftMentions([]);
    clearAttachment();
    focusComposer();

    let init: RequestInit;
    const sendKey = JSON.stringify([
      currentConv.conversationId,
      currentConv.account.accountId,
      currentConv.threadId,
      text,
      submittedMentions,
    ]);
    if (
      !quote &&
      (sendAttemptRef.current?.key !== sendKey ||
        sendAttemptRef.current.attachment !== submittedAttachment)
    ) {
      sendAttemptRef.current = {
        key: sendKey,
        attachment: submittedAttachment,
        requestId: crypto.randomUUID(),
      };
    }
    if (quote) {
      const key = JSON.stringify([currentConv.conversationId, quote.messageId, text]);
      if (replyAttemptRef.current?.key !== key) {
        replyAttemptRef.current = { key, requestId: crypto.randomUUID() };
      }
      init = {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId: replyAttemptRef.current.requestId, message: text }),
      };
    } else if (submittedAttachment) {
      const form = new FormData();
      form.set("requestId", sendAttemptRef.current!.requestId);
      form.set("accountId", currentConv.account.accountId);
      form.set("threadId", currentConv.threadId);
      if (text) form.set("message", text);
      form.set("file", submittedAttachment);
      init = { method: "POST", body: form };
    } else {
      init = {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requestId: sendAttemptRef.current!.requestId,
          accountId: currentConv.account.accountId,
          threadId: currentConv.threadId,
          message: text,
          ...(submittedMentions.length ? { mentions: submittedMentions } : {}),
        }),
      };
    }

    const optimisticId = `pending-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    let optimisticShown = false;

    const showOptimisticMessage = () => {
      if (optimisticShown || quote) return;
      optimisticShown = true;
      applyUpdate(targetId, (item) => ({
        ...item,
        messages: [
          ...item.messages,
          {
            id: optimisticId,
            messageId: optimisticId,
            message: text || null,
            messageType: submittedAttachment ? "chat.attachment" : "webchat",
            attachment: null,
            sentAt: new Date().toISOString(),
            undoneAt: null,
            from: { id: null, name: null },
            isFromSelf: true,
            reactions: [],
            pending: true,
          },
        ],
      }));
    };

    const removeOptimisticMessage = () => {
      if (!optimisticShown) return;
      applyUpdate(targetId, (item) => ({
        ...item,
        messages: item.messages.filter((msg) => msg.id !== optimisticId),
      }));
    };

    showOptimisticMessage();

    try {
      if (quote) {
        const result = await apiFetch<{ sent: boolean; messageId: string }>(
          `inbox/zalo/messages/${encodeURIComponent(quote.messageId)}/reply`,
          init,
        );
        if (!isConfirmedZaloAction(result, "reply")) {
          throw new Error(tz("theServerHasNotConfirmedTheReplyIt"));
        }
        replyAttemptRef.current = null;
        if (activeIdRef.current === targetId) setReplyTarget(null);
      } else if (targetViewedAsUserId && orgId) {
        const result = await sendMemberZaloMessage(orgId, targetViewedAsUserId, {
          accountId: currentConv.account.accountId,
          threadId: currentConv.threadId,
          message: text || undefined,
          file: submittedAttachment ?? undefined,
        });
        if (result.sent !== true) throw new Error(tz("couldNotSendZaloMessage"));
      } else {
        const result = await apiFetch<{ status?: string }>("inbox/zalo/messages", init);
        if (result.status === "FAILED") sendAttemptRef.current = null;
        assertConfirmedZaloSend(result);
      }
      sendAttemptRef.current = null;
      removeOptimisticMessage();
      // A confirmed send stays confirmed even if reloading its timeline fails.
      await refreshActiveConversation(targetId).catch(() => {
        if (activeIdRef.current === targetId) onError?.(tz("sentRefreshFailed"));
      });
    } catch (caughtError) {
      removeOptimisticMessage();
      if (activeIdRef.current === targetId) {
        setSendError(
          caughtError instanceof Error ? caughtError.message : tz("couldNotSendZaloMessage"),
        );
        if (submittedDraft.trim()) {
          const prefixLength = submittedDraft.length + 1;
          setDraftMentions((current) => [
            ...draftMentions,
            ...current.map((mention) => ({ ...mention, pos: mention.pos + prefixLength })),
          ]);
          setDraft((current) => (current ? `${submittedDraft}\n${current}` : submittedDraft));
        }
        if (submittedAttachment) {
          setAttachment((current) => current ?? submittedAttachment);
        }
      }
    } finally {
      sendInFlightRef.current = false;
      setSending(false);
      if (activeIdRef.current === targetId) focusComposer();
    }
  }, [applyUpdate, attachment, clearAttachment, draft, draftMentions, focusComposer, orgId, reconnectingAccountId, refreshActiveConversation, replyTarget, sending, tz, viewAsUserId, onError]);

  const handleUndo = useCallback(
    async (message: ZaloMessage) => {
      if (undoingId || message.undoneAt || !activeConversationId) return;
      setUndoingId(message.messageId);
      setSendError(null);
      try {
        const result =
          effectiveViewedAsUserId && orgId
            ? await undoMemberZaloMessage(orgId, effectiveViewedAsUserId, message.messageId)
            : await apiFetch<{ undoneAt: string }>(`inbox/zalo/messages/${message.messageId}/undo`, {
                method: "POST",
              });
        applyUpdate(activeConversationId, (item) => ({
          ...item,
          messages: item.messages.map((msg) =>
            msg.messageId === message.messageId ? { ...msg, undoneAt: result.undoneAt } : msg,
          ),
        }));
      } catch (caughtError) {
        setSendError(
          caughtError instanceof Error ? caughtError.message : tz("couldNotRecallTheMessage"),
        );
      } finally {
        setUndoingId(null);
      }
    },
    [activeConversationId, applyUpdate, effectiveViewedAsUserId, orgId, tz, undoingId],
  );

  const handleReact = useCallback(
    async (message: ZaloMessage, icon: string) => {
      const currentConv = conversationRef.current;
      if (reactingId || !currentConv || !canAttemptSend(currentConv.account.status)) return;
      setReactionPickerFor(null);
      const selfIcon = message.reactions.find((item) => item.isFromSelf)?.icon;
      const nextIcon = selfIcon === icon ? "" : icon;
      const key = JSON.stringify([message.messageId, nextIcon]);
      if (reactionAttemptRef.current?.key !== key) {
        reactionAttemptRef.current = { key, requestId: crypto.randomUUID() };
      }

      setReactingId(message.messageId);
      setSendError(null);
      try {
        if (effectiveViewedAsUserId && orgId) {
          await reactToMemberZaloMessage(orgId, effectiveViewedAsUserId, message.messageId, nextIcon);
        } else {
          const result = await apiFetch<{ icon: string }>(
            `inbox/zalo/messages/${message.messageId}/reaction`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                icon: nextIcon,
                requestId: reactionAttemptRef.current.requestId,
              }),
            },
          );
          if (!isConfirmedZaloAction(result, "reaction", nextIcon)) {
            throw new Error(tz("theServerHasNotConfirmedTheReaction"));
          }
        }
        reactionAttemptRef.current = null;
        applyUpdate(currentConv.conversationId, (item) => ({
          ...item,
          messages: item.messages.map((msg) =>
            msg.messageId === message.messageId
              ? {
                  ...msg,
                  reactions: nextIcon
                    ? [
                        ...msg.reactions.filter((r) => !r.isFromSelf),
                        {
                          icon: nextIcon,
                          senderId: null,
                          senderName: null,
                          isFromSelf: true,
                        },
                      ]
                    : msg.reactions.filter((r) => !r.isFromSelf),
                }
              : msg,
          ),
        }));
      } catch (caughtError) {
        if (activeIdRef.current === currentConv.conversationId) {
          setSendError(
            caughtError instanceof Error ? caughtError.message : tz("couldNotReactToTheMessage"),
          );
        }
      } finally {
        setReactingId(null);
      }
    },
    [applyUpdate, effectiveViewedAsUserId, orgId, reactingId, tz],
  );

  const openDirectChatFromCard = useCallback(
    async (accountId: string, userId: string, displayName?: string | null) => {
      const created = await apiFetch<ZaloConversation>("inbox/zalo/conversations/direct", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          accountId,
          userId,
          displayName: displayName ?? undefined,
        }),
        signal: AbortSignal.timeout(15_000),
      });
      await onOpenSyncedConversation?.(
        created.conversationId,
        tz("conversationOpenedYouCanSendAFirstMessage"),
      );
    },
    [onOpenSyncedConversation, tz],
  );

  const messageContact = useCallback(
    (card: ZaloContactCard) => {
      const threadFor = (userId: string | null) =>
        userId
          ? conversationsForContactLookup.find(
              (item) => item.threadType === "USER" && item.threadId === userId,
            )
          : undefined;

      const known = threadFor(card.userId);
      if (known && onSelectExistingConversation) {
        void onSelectExistingConversation(known);
        return;
      }
      if (!card.phone) {
        onOpenContactSearch?.({
          phone: "",
          error: tz("thisContactCardDoesNotContainAPhone"),
        });
        return;
      }

      const accountId =
        conversationRef.current?.account.accountId ??
        accounts.find((item) => item.connected)?.accountId;
      if (!accountId) {
        onOpenContactSearch?.({
          phone: card.phone,
          error: tz("noZaloAccountIsConnected"),
        });
        return;
      }

      setMessagingContact(true);
      void (async () => {
        try {
          const result = await apiFetch<ZaloContactSearchResult>(
            `inbox/zalo/contacts/search?accountId=${encodeURIComponent(accountId)}&phoneNumber=${encodeURIComponent(card.phone!)}`,
          );
          const thread = threadFor(result.userId);
          if (thread && onSelectExistingConversation) {
            await onSelectExistingConversation(thread);
            return;
          }
          await openDirectChatFromCard(accountId, result.userId, result.displayName);
        } catch (caughtError) {
          onOpenContactSearch?.({
            accountId,
            phone: card.phone!,
            error:
              caughtError instanceof Error
                ? caughtError.message
                : tz("noZaloUserWasFoundWithThisPhone"),
          });
        } finally {
          setMessagingContact(false);
        }
      })();
    },
    [accounts, conversationsForContactLookup, onOpenContactSearch, onSelectExistingConversation, openDirectChatFromCard, tz],
  );

  const loadOlderMessages = useCallback(
    async (targetConv: ZaloConversation) => {
      if (loadingOlderRef.current) return;
      if (exhaustedThreads.has(targetConv.conversationId)) return;

      const container = messagesContainerRef.current;
      const previousHeight = container?.scrollHeight ?? 0;
      const previousTop = container?.scrollTop ?? 0;
      loadingOlderRef.current = true;
      setLoadingOlder(true);
      onError?.(null);
      let continueBackfill = false;
      try {
        let backfill: ZaloBackfillResult | null = null;
        let backfillError: string | null = null;
        let sourceConversation = targetConv;

        if (!targetConv.viewedAsUserId) {
          try {
            backfill = await apiFetch<ZaloBackfillResult>(
              `inbox/zalo/conversations/${encodeURIComponent(targetConv.conversationId)}/backfill`,
              { method: "POST" },
            );
          } catch (caughtError) {
            backfillError =
              caughtError instanceof Error
                ? caughtError.message
                : tz("couldNotSyncMoreZaloHistory");
          }
          if ((backfill?.messagesSynced ?? 0) > 0 || targetConv.messages.length === 0) {
            sourceConversation =
              (await refreshActiveConversation(targetConv.conversationId)) ?? targetConv;
          }
        }

        const oldest = sourceConversation.messages[0] ?? targetConv.messages[0];
        if (!oldest) {
          if (!targetConv.viewedAsUserId && backfill !== null && !backfill.hasMore) {
            setExhaustedThreads((previous) => new Set(previous).add(targetConv.conversationId));
          }
          if (backfillError) {
            onError?.(tz("couldNotSyncMoreZaloHistory2", { value1: backfillError }));
          }
          return;
        }

        const rawResult =
          targetConv.viewedAsUserId && orgId
            ? await getMemberZaloOlderMessages(
                orgId,
                targetConv.viewedAsUserId,
                targetConv.conversationId,
                oldest.sentAt,
                OLDER_PAGE_SIZE,
              )
            : await apiFetch<{ messages: ZaloMessage[]; hasMore: boolean }>(
                `inbox/zalo/conversations/${targetConv.conversationId}/messages?${new URLSearchParams({
                  before: oldest.sentAt,
                  limit: String(OLDER_PAGE_SIZE),
                }).toString()}`,
              );

        const result = {
          ...rawResult,
          messages: rawResult.messages as unknown as ZaloMessage[],
        };
        const backendConfirmedEnd = targetConv.viewedAsUserId
          ? !result.hasMore
          : backfill !== null && !backfill.hasMore && !result.hasMore;
        if (backendConfirmedEnd) {
          setExhaustedThreads((previous) => new Set(previous).add(targetConv.conversationId));
        }
        if (result.messages.length > 0) {
          applyUpdate(targetConv.conversationId, (item) => ({
            ...item,
            messages: mergeMessages(item.messages, result.messages),
          }));
          requestAnimationFrame(() => {
            if (activeIdRef.current !== targetConv.conversationId) return;
            const currentContainer = messagesContainerRef.current;
            if (!currentContainer) return;
            currentContainer.scrollTop =
              previousTop + currentContainer.scrollHeight - previousHeight;
          });
        } else if (backfill?.hasMore) {
          const priorCursor = backfillCursorRef.current.get(targetConv.conversationId);
          const cursorMoved = backfill.nextCursor !== priorCursor;
          backfillCursorRef.current.set(targetConv.conversationId, backfill.nextCursor);
          continueBackfill = cursorMoved;
        }
        if (backfillError) {
          onError?.(tz("couldNotSyncMoreZaloHistory2", { value1: backfillError }));
        }
      } catch {
        onError?.(tz("couldNotLoadOlderMessages"));
      } finally {
        loadingOlderRef.current = false;
        setLoadingOlder(false);
      }

      if (continueBackfill && activeIdRef.current === targetConv.conversationId) {
        window.setTimeout(() => {
          const latest = conversationRef.current;
          if (latest && latest.conversationId === targetConv.conversationId) {
            loadOlderMessagesRef.current(latest);
          }
        }, 0);
      }
    },
    [applyUpdate, exhaustedThreads, onError, orgId, refreshActiveConversation, tz],
  );

  useEffect(() => {
    loadOlderMessagesRef.current = (target) => {
      void loadOlderMessages(target);
    };
  }, [loadOlderMessages]);

  const handleMessagesScroll = useCallback(() => {
    const container = messagesContainerRef.current;
    const current = conversationRef.current;
    if (!container || !current || loadingOlderRef.current) return;
    if (container.scrollTop > 40) return;
    void loadOlderMessages(current);
  }, [loadOlderMessages]);

  const replyPreviewLabel = useMemo(() => {
    if (!conversation || replyTarget?.conversationId !== conversation.conversationId) return null;
    return {
      sender: senderDisplayName(replyTarget.message, conversation),
      text: readableMessageText(replyTarget.message) || tz("attachmentPreview"),
    };
  }, [conversation, replyTarget, tz]);

  return {
    conversation,
    threadLoading,
    threadLoadError,
    retryThreadLoad: () => setLoadAttempt((value) => value + 1),
    applyUpdate,
    isViewingOthers,
    phaseA,
    phaseAError: externalPhaseA !== undefined ? null : internalPhaseAError,
    refreshActiveConversation,
    draft,
    setDraft,
    draftMentions,
    setDraftMentions,
    attachment,
    attachmentPreview,
    acceptAttachment,
    clearAttachment,
    sending,
    sendError,
    setSendError,
    pinsVersion,
    setPinsVersion,
    pinsState,
    setPinsState,
    phaseANotice,
    setPhaseANotice,
    fileQueues,
    fileSendingConversationId,
    queueZaloFiles,
    removeQueuedFile,
    sendFileEntries,
    checkFileStatus,
    reactingId,
    undoingId,
    reactionPickerFor,
    setReactionPickerFor,
    reactionDetailsFor,
    setReactionDetailsFor,
    replyTarget,
    setReplyTarget,
    replyPreviewLabel,
    quoteJumpingId,
    messageSelection,
    setMessageSelection,
    selectingMessages,
    selectedMessages,
    toggleMessageSelection,
    batchAction,
    setBatchAction,
    addMemberOpen,
    setAddMemberOpen,
    messagingContact,
    messageContact,
    reconnectingAccountId,
    handleReconnectAccount,
    loadingOlder,
    exhaustedThreads,
    loadOlderMessages,
    handleMessagesScroll,
    tags,
    tagDraft,
    setTagDraft,
    tagBusy,
    colorPickerTagId,
    setColorPickerTagId,
    colorPickerAnchorRef,
    tagBarRef,
    applyConversationTags,
    handleCreateTag,
    handleChangeTagColor,
    handleDeleteTag,
    profileState,
    profileLoading,
    profileError,
    senderTarget,
    setSenderTarget,
    activeSender,
    senderKey,
    senderResult,
    membersResult,
    setMembersResult,
    membersPendingId,
    openMemberProfile,
    messagesContainerRef,
    bottomRef,
    composerRef,
    focusComposer,
    queueSearchJump,
    toolsTab,
    setToolsTab,
    jumpToMessage,
    jumpToQuotedMessage,
    onPhaseARecalled,
    handleSend,
    handleUndo,
    handleReact,
    isDemoAccount: isDemoZaloAccount,
    needsReconnect: needsManualReconnect,
  };
}

export type ZaloThreadController = ReturnType<typeof useZaloThreadController>;
