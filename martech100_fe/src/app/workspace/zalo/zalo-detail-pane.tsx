"use client";

import { useTranslations } from "next-intl";

import dynamic from "next/dynamic";
import { useState } from "react";
import { CheckCircle2, LogOut, Pin, Search, Settings2, Star, Trash2, UserMinus } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { ZaloAvatar } from "./zalo-avatar";
import { ZaloContextPanel } from "./zalo-context-panel";
import type { ZaloToolTab } from "./zalo-conversation-tools";
import { ZaloCustomerContext } from "./zalo-customer-context";
import { ZaloInfoSection } from "./zalo-info-section";
import { ZaloLeaveGroupDialog } from "./zalo-leave-group-dialog";
import { ZaloSharedMedia } from "./zalo-shared-media";
import { ZaloThreadSearch } from "./zalo-thread-search";
import inboxStyles from "./zalo-inbox.module.css";
import {
  conversationAvatarFallbackUrl,
  conversationAvatarUrl,
  conversationDisplayName,
  formatDate,
  isDemoZaloAccount,
  type ContactProfile,
  type GroupMembersResponse,
  type GroupSender,
  type SenderTarget,
  type ZaloConversation,
  type ZaloConversationProfile,
} from "./zalo-inbox-types";

function ToolsLoading() {
  const tz = useTranslations("inbox.zalo");
  return <p role="status">{tz("loadingTools")}</p>;
}

const ZaloConversationTools = dynamic(() => import("./zalo-conversation-tools"), {
  loading: ToolsLoading,
});

export type ConversationInfoPanelProps = {
  conversation: ZaloConversation;
  profile: ZaloConversationProfile | null;
  loading: boolean;
  error: string | null;
  onClose: () => void;
  sender?: SenderTarget | null;
  contactProfile?: ContactProfile | null;
  groupMembers?: GroupMembersResponse | null;
  membersLoading: boolean;
  onOpenMember: (member: GroupSender) => void;
  readOnly: boolean;
  onJump: (messageId: string) => void;
  onBack: () => void;
  onTogglePin: () => void;
  important: boolean;
  resolved: boolean;
  onToggleImportant: () => void;
  onToggleResolved: () => void;
  onManage: () => void;
  onSearch: () => void;
  onTool: (tab: ZaloToolTab) => void;
  onLeftGroup?: (conversationId: string, groupName: string) => void;
  onDeletedConversation?: (conversationId: string, name: string) => void;
  onUnfriended?: (conversationId: string, name: string) => void;
};

export function ConversationInfoPanel({
  conversation,
  profile,
  loading,
  error,
  onClose,
  sender,
  contactProfile,
  groupMembers,
  membersLoading,
  onOpenMember,
  readOnly,
  onJump,
  onBack,
  onTogglePin,
  important,
  resolved,
  onToggleImportant,
  onToggleResolved,
  onManage,
  onSearch,
  onTool,
  onLeftGroup,
  onDeletedConversation,
  onUnfriended,
}: ConversationInfoPanelProps) {
  const tz = useTranslations("inbox.zalo");
  const [memberSearch, setMemberSearch] = useState("");
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [confirmAction, setConfirmAction] = useState<"deleteChat" | "unfriend" | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const cachedProfile = conversation.identity?.profile ?? null;
  const details = sender
    ? contactProfile
      ? {
          ...contactProfile,
          phoneNumber: contactProfile.phone,
          avatarUrl: contactProfile.avatarUrl ?? contactProfile.avatar,
          coverUrl: contactProfile.coverUrl ?? contactProfile.cover,
          group: null,
        }
      : null
    : profile?.profile ?? cachedProfile;
  const group = details?.group ?? null;
  const isGroup = !sender && conversation.threadType === "GROUP";
  const memberCount =
    groupMembers?.totalMembers ?? conversation.groupMetadata?.memberCount ?? group?.totalMembers ?? null;
  const members = groupMembers?.members ?? group?.members ?? [];
  const name = sender
    ? contactProfile?.displayName ?? sender.displayName ?? tz("zaloUser")
    : conversationDisplayName(conversation);
  const avatarUrl =
    (isGroup ? conversation.groupMetadata?.avatarUrl ?? group?.avatarUrl : details?.avatarUrl) ??
    (sender ? sender.avatarUrl : conversationAvatarUrl(conversation));
  const avatarFallbackUrl =
    (isGroup
      ? conversation.groupMetadata?.avatarFallbackUrl ?? group?.avatarFallbackUrl
      : details?.avatarFallbackUrl) ?? (sender ? null : conversationAvatarFallbackUrl(conversation));
  const tags = sender ? contactProfile?.tags ?? [] : conversation.tags;

  return (
    <ZaloContextPanel
      title={
        sender
          ? tz("zaloMemberProfile")
          : isGroup
            ? tz("zaloGroupDetails")
            : tz("zaloCustomerDetails")
      }
      onClose={onClose}
      onBack={sender ? onBack : undefined}
    >
      <div
        className={`${inboxStyles.detailsBody} min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto [overflow-wrap:anywhere]`}
      >
        {details?.coverUrl && (
          // eslint-disable-next-line @next/next/no-img-element -- cover comes from the backend profile response
          <img
            key={details.coverUrl}
            src={details.coverUrl}
            alt={tz("profileCoverPhoto")}
            referrerPolicy="no-referrer"
            onError={(event) => {
              event.currentTarget.hidden = true;
            }}
            className="mb-4 h-28 w-full rounded-xl object-cover"
          />
        )}
        <div className="flex flex-col items-center text-center">
          <ZaloAvatar name={name} url={avatarUrl} fallbackUrl={avatarFallbackUrl} size={16} />
          <h2 className="mt-3 max-w-full break-words text-base font-semibold text-[#17243D] dark:text-[#E6EDF7]">
            {name}
          </h2>
          <p className="mt-1 text-[11px] text-[#71819A] dark:text-[#A3B1C6]">
            {sender ? tz("messageSender") : isGroup ? tz("zaloGroup") : tz("individualConversations")} ·{" "}
            {conversation.account.name ?? tz("zaloAccount")}
          </p>
          {sender && (
            <button
              type="button"
              onClick={onBack}
              className="mt-2 text-xs text-[#0068FF] hover:underline dark:text-[#7CC0FF]"
            >{tz("groupDetails")} {conversationDisplayName(conversation)}
            </button>
          )}
          {conversation.account.status !== "connected" && !isDemoZaloAccount(conversation.account.name) && (
            <span className="mt-2 rounded-full bg-amber-100 px-2.5 py-1 text-[10px] font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-200">
              {tz(`accountStatus.${conversation.account.status}`)}
            </span>
          )}
        </div>

        {!sender && (
          <div className={inboxStyles.profileActions}>
            <button type="button" onClick={onTogglePin} aria-pressed={Boolean(conversation.pinnedAt)}>
              <span>
                <Pin size={19} fill={conversation.pinnedAt ? "currentColor" : "none"} />
              </span>
              {conversation.pinnedAt ? tz("unpin") : tz("pinConversation")}
            </button>
            <button type="button" onClick={onToggleImportant} aria-pressed={important}>
              <span>
                <Star size={19} fill={important ? "currentColor" : "none"} />
              </span>
              {important ? tz("removeFromImportant") : tz("important")}
            </button>
            <button type="button" onClick={onToggleResolved} aria-pressed={resolved}>
              <span>
                <CheckCircle2 size={19} />
              </span>
              {resolved ? tz("resolved") : tz("markAsResolved2")}
            </button>
          </div>
        )}

        {!sender && (
          <ZaloInfoSection title={tz("conversationTools")} defaultOpen>
            <div className={inboxStyles.contextActions}>
              <button type="button" onClick={onSearch}>
                <Search size={18} />{tz("findMessages")}</button>
              {!readOnly && (
                <>
                  <button type="button" onClick={() => onTool("preferences")}>
                    <Settings2 size={18} />{tz("notificationAndPinSettings")}</button>
                  {isGroup && (
                    <button type="button" onClick={() => onTool("group")}>{tz("manageGroup")}</button>
                  )}
                  <button type="button" onClick={onManage}>{tz("allConversationTools")}</button>
                </>
              )}
            </div>
          </ZaloInfoSection>
        )}

        {loading && (
          <div className="mt-6 space-y-2" aria-label={tz("loadingConversationDetails")}>
            {[1, 2, 3].map((item) => (
              <div key={item} className="h-10 animate-pulse rounded-xl bg-[#F4F7FC] dark:bg-[#111F35]" />
            ))}
          </div>
        )}

        {!loading && error && (
          <div className="mt-6 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] leading-5 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
            {sender
              ? tz("profileUnavailableShowingTheAvailableGroupMemberInformation")
              : tz("couldNotLoadTheProfileShowingTheAvailable")}
          </div>
        )}

        {!loading && isGroup && (
          <div className="mt-6 space-y-4">
            <ZaloInfoSection title={tz("groupInformation")}>
              {group?.description && (
                <p className="mt-2 text-[12px] leading-5 text-[#52627A] dark:text-[#A3B1C6]">
                  {group.description}
                </p>
              )}
              {memberCount !== null && (
                <p className="mt-2 text-[12px] text-[#354B6B] dark:text-[#E6EDF7]">
                  {memberCount} {tz("members")}</p>
              )}
              {conversation.groupMetadata?.syncedAt && (
                <p className="mt-1 text-[10px] text-[#8290A8] dark:text-[#B8C7DC]">{tz("metadataUpdated")} {formatDate(conversation.groupMetadata.syncedAt)}
                </p>
              )}
            </ZaloInfoSection>

            {members.length > 0 ? (
              <ZaloInfoSection
                title={tz("members2", { value1: memberCount === null ? "" : ` (${memberCount})` })}
                defaultOpen={false}
              >
                {groupMembers?.completeness === "PARTIAL" && (
                  <p className="mb-2 text-[10px] text-[#71819A] dark:text-[#A3B1C6]">{tz("theSyncedListIsIncomplete")}</p>
                )}
                <ul className="space-y-2">
                  <li>
                    <input
                      aria-label={tz("searchGroupMembers")}
                      placeholder={tz("findMember")}
                      value={memberSearch}
                      onChange={(event) => setMemberSearch(event.target.value)}
                      className="mb-2 w-full rounded-xl border border-[#E3E9F3] bg-[#F4F7FC] p-2 text-xs text-[#17243D] outline-none focus:border-[#0068FF] dark:border-[rgba(120,160,220,0.16)] dark:bg-[#111F35] dark:text-[#E6EDF7]"
                    />
                  </li>
                  {members
                    .filter((member) =>
                      (member.displayName ?? member.userId)
                        .toLocaleLowerCase("vi")
                        .includes(memberSearch.trim().toLocaleLowerCase("vi")),
                    )
                    .map((member) => {
                      const memberName = member.displayName ?? tz("zaloUser");
                      return (
                        <li key={member.userId}>
                          <button
                            type="button"
                            onClick={() =>
                              onOpenMember({ ...member, sourceAccountId: conversation.account.accountId })
                            }
                            className="flex w-full items-center gap-2.5 rounded-xl border border-[#E3E9F3] bg-[#F4F7FC] p-2.5 text-left transition hover:border-[#C9D8EE] dark:border-[rgba(120,160,220,0.12)] dark:bg-[#111F35] dark:hover:border-[rgba(120,160,220,0.28)]"
                          >
                            <ZaloAvatar name={memberName} url={member.avatarUrl} size={9} />
                            <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-[#354B6B] dark:text-[#E6EDF7]">
                              {memberName}
                            </span>
                            {"isAdmin" in member && member.isAdmin && (
                              <span className="rounded-full bg-[#E8F2FF] px-2 py-0.5 text-[9px] font-semibold text-[#0068FF] dark:bg-[#0068FF]/20 dark:text-[#7CC0FF]">{tz("admins")}</span>
                            )}
                          </button>
                        </li>
                      );
                    })}
                </ul>
              </ZaloInfoSection>
            ) : (
              <p className="rounded-xl border border-[#E3E9F3] bg-[#F4F7FC] px-3 py-2 text-[11px] leading-5 text-[#71819A] dark:border-[rgba(120,160,220,0.12)] dark:bg-[#111F35] dark:text-[#A3B1C6]">
                {membersLoading
                  ? tz("loadingMembers")
                  : tz("noSyncedMembersYet")}
              </p>
            )}
          </div>
        )}

        {!loading && !isGroup && (
          <div className="mt-6 space-y-4">
            <ZaloInfoSection title={tz("personalInformation")}>
              <dl className="mt-3 space-y-2.5 text-[12px]">
                {details?.phoneNumber && (
                  <div className="flex justify-between gap-3">
                    <dt className="text-[#8290A8] dark:text-[#B8C7DC]">{tz("phone")}</dt>
                    <dd className="text-right font-medium text-[#354B6B] dark:text-[#E6EDF7]">
                      {details.phoneNumber}
                    </dd>
                  </div>
                )}
                {details?.dateOfBirthText && (
                  <div className="flex justify-between gap-3">
                    <dt className="text-[#8290A8] dark:text-[#B8C7DC]">{tz("dateOfBirth")}</dt>
                    <dd className="text-right font-medium text-[#354B6B] dark:text-[#E6EDF7]">
                      {details.dateOfBirthText}
                    </dd>
                  </div>
                )}
                {details?.isFriend !== null && details?.isFriend !== undefined && (
                  <div className="flex justify-between gap-3">
                    <dt className="text-[#8290A8] dark:text-[#B8C7DC]">{tz("relationship")}</dt>
                    <dd className="text-right font-medium text-[#354B6B] dark:text-[#E6EDF7]">
                      {details.isFriend ? tz("friendsOnZalo") : tz("notFriendsYet")}
                    </dd>
                  </div>
                )}
              </dl>
              {details?.status && (
                <p className="mt-3 border-t border-[#E8EDF5] pt-3 text-[12px] leading-5 text-[#52627A] dark:border-[rgba(120,160,220,0.12)] dark:text-[#A3B1C6]">
                  {details.status}
                </p>
              )}
              {!details?.phoneNumber &&
                !details?.dateOfBirthText &&
                details?.isFriend == null &&
                !details?.status && (
                  <p className="mt-3 text-[11px] leading-5 text-[#71819A] dark:text-[#A3B1C6]">{tz("noAdditionalCustomerInformationIsAvailableForThis")}</p>
                )}
            </ZaloInfoSection>
          </div>
        )}

        {!sender && !isGroup && (
          <ZaloCustomerContext
            key={`crm:${conversation.conversationId}`}
            conversationId={conversation.conversationId}
            readOnly={readOnly}
          />
        )}
        {!sender && (
          <ZaloInfoSection title={tz("conversationBoard")}>
            <div className={inboxStyles.contextActions}>
              {readOnly ? (
                <p>{tz("theBoardIsUnavailableWhenViewingAMember")}</p>
              ) : (
                <>
                  <button type="button" onClick={() => onTool("reminders")}>{tz("reminders")}</button>
                  {isGroup && (
                    <button type="button" onClick={() => onTool("polls")}>{tz("groupPolls")}</button>
                  )}
                </>
              )}
            </div>
          </ZaloInfoSection>
        )}
        {!sender && (
          <>
            <ZaloSharedMedia
              key={`${conversation.conversationId}:media`}
              conversationId={conversation.conversationId}
              accountId={conversation.account.accountId}
              readOnly={readOnly}
              onJump={onJump}
              initialBucket="images"
            />
            <ZaloSharedMedia
              key={`${conversation.conversationId}:files`}
              conversationId={conversation.conversationId}
              accountId={conversation.account.accountId}
              readOnly={readOnly}
              onJump={onJump}
              initialBucket="files"
            />
          </>
        )}
        <ZaloInfoSection title={tz("crmTags")}>
          {tags.length > 0 ? (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {tags.map((tag) => (
                <span
                  key={tag.id}
                  className="rounded-full px-2.5 py-1 text-[10px] font-semibold text-white"
                  style={{ backgroundColor: tag.color }}
                >
                  {tag.name}
                </span>
              ))}
            </div>
          ) : (
            <p className="mt-2 text-[11px] text-[#71819A] dark:text-[#A3B1C6]">{tz("noCrmTagsYet")}</p>
          )}
        </ZaloInfoSection>

        {!sender && !readOnly && (
          <div className="mt-5 space-y-2.5 border-t border-[#E8EDF5] pt-4 dark:border-[rgba(120,160,220,0.12)]">
            {!isGroup && (
              <button
                type="button"
                disabled={!conversation.account.connected}
                onClick={() => {
                  setActionError(null);
                  setConfirmAction("unfriend");
                }}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-amber-200 bg-amber-50/80 px-3.5 py-2.5 text-[12.5px] font-semibold text-amber-700 transition hover:bg-amber-100/80 disabled:cursor-not-allowed disabled:opacity-50 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300 dark:hover:bg-amber-500/20"
              >
                <UserMinus className="h-4 w-4" aria-hidden="true" />
                <span>Hủy kết bạn</span>
              </button>
            )}
            {onDeletedConversation && (
              <button
                type="button"
                onClick={() => {
                  setActionError(null);
                  setConfirmAction("deleteChat");
                }}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-rose-200 bg-white px-3.5 py-2.5 text-[12.5px] font-semibold text-rose-600 transition hover:bg-rose-50 dark:border-rose-500/30 dark:bg-slate-900/50 dark:text-rose-300 dark:hover:bg-rose-500/15"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                <span>Xóa cuộc trò chuyện</span>
              </button>
            )}
            {isGroup && onLeftGroup && (
              <>
                <button
                  type="button"
                  disabled={!conversation.account.connected}
                  onClick={() => setLeaveOpen(true)}
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-[12.5px] font-semibold text-rose-600 transition hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300 dark:hover:bg-rose-500/20"
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  <span>{tz("leaveGroup")}</span>
                </button>
                {!conversation.account.connected && (
                  <p className="mt-1 text-center text-[11px] leading-4 text-[#71819A] dark:text-[#A3B1C6]">
                    {tz("leaveGroupOfflineHint")}
                  </p>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {confirmAction && !sender && !readOnly && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-[2px]"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !actionBusy) setConfirmAction(null);
          }}
        >
          <section
            role="alertdialog"
            aria-modal="true"
            className="w-full max-w-sm rounded-2xl border border-[#E3E9F3] bg-white p-5 shadow-2xl dark:border-[rgba(120,160,220,0.16)] dark:bg-[#0B1628]"
          >
            <h3 className="text-base font-bold text-[#17243D] dark:text-white">
              {confirmAction === "deleteChat"
                ? "Xóa cuộc trò chuyện?"
                : "Hủy kết bạn Zalo?"}
            </h3>
            <p className="mt-1.5 text-xs leading-5 text-[#52627A] dark:text-slate-300">
              {confirmAction === "deleteChat"
                ? `Toàn bộ lịch sử trò chuyện với "${name}" sẽ bị xóa khỏi danh sách và đồng bộ xóa trên Zalo.`
                : `Bạn có chắc muốn hủy kết bạn với "${name}" không?`}
            </p>
            {actionError && (
              <p role="alert" className="mt-2.5 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-950/30 dark:text-rose-300">
                {actionError}
              </p>
            )}
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => setConfirmAction(null)}
                className="h-9 rounded-xl border border-[#DCE4F0] bg-white px-3.5 text-xs font-semibold text-[#52627A] transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={actionBusy}
                onClick={async () => {
                  setActionBusy(true);
                  setActionError(null);
                  try {
                    if (confirmAction === "deleteChat") {
                      await apiFetch(
                        `inbox/zalo/conversations/${encodeURIComponent(conversation.conversationId)}`,
                        { method: "DELETE" },
                      );
                      setConfirmAction(null);
                      onDeletedConversation?.(conversation.conversationId, name);
                    } else {
                      await apiFetch(
                        `integrations/zalo-personal/accounts/${encodeURIComponent(conversation.account.accountId)}/friends/${encodeURIComponent(conversation.threadId)}`,
                        { method: "DELETE" },
                      );
                      setConfirmAction(null);
                      window.dispatchEvent(
                        new CustomEvent("zalo:friend-status-changed", {
                          detail: {
                            accountId: conversation.account.accountId,
                            userId: conversation.threadId,
                            status: "NONE",
                          },
                        }),
                      );
                      onUnfriended?.(conversation.conversationId, name);
                    }
                  } catch (caughtError) {
                    setActionError(
                      caughtError instanceof Error
                        ? caughtError.message
                        : confirmAction === "deleteChat"
                          ? "Không thể xóa cuộc trò chuyện lúc này."
                          : "Không thể hủy kết bạn lúc này.",
                    );
                  } finally {
                    setActionBusy(false);
                  }
                }}
                className="h-9 rounded-xl bg-rose-600 px-3.5 text-xs font-semibold text-white transition hover:bg-rose-700 disabled:opacity-60"
              >
                {actionBusy
                  ? "Đang xử lý…"
                  : confirmAction === "deleteChat"
                    ? "Xóa cuộc trò chuyện"
                    : "Xác nhận hủy kết bạn"}
              </button>
            </div>
          </section>
        </div>
      )}

      {leaveOpen && isGroup && !readOnly && onLeftGroup && (
        <ZaloLeaveGroupDialog
          conversationId={conversation.conversationId}
          groupName={name}
          onClose={() => setLeaveOpen(false)}
          onLeft={(leftConversationId) => onLeftGroup(leftConversationId, name)}
        />
      )}
    </ZaloContextPanel>
  );
}

export type ZaloDetailPaneProps = {
  conversation: ZaloConversation | null;
  readOnly: boolean;
  detailsOpen: boolean;
  threadSearchOpen: boolean;
  toolsConversationId: string | null;
  toolsTab: ZaloToolTab | "home";
  profile: ZaloConversationProfile | null;
  profileLoading: boolean;
  profileError: string | null;
  activeSender: SenderTarget | null;
  senderResult: { key: string; data: ContactProfile | null; error: string | null } | null;
  senderKey: string | null;
  groupMembers: GroupMembersResponse | null;
  membersLoading: boolean;
  important: boolean;
  resolved: boolean;
  onCloseTools: () => void;
  onCloseSearch: () => void;
  onCloseDetails: () => void;
  onSwitchToSearch: () => void;
  onOpenTools: (tab: ZaloToolTab | "home") => void;
  onOpenFromTools: (conversationId: string, messageId?: string | null) => void;
  onChangedFromTools: () => void;
  onJump: (messageId: string) => Promise<void | boolean>;
  onOpenMember: (member: GroupSender) => void;
  onBackSender: () => void;
  onTogglePin: () => void;
  onToggleImportant: () => void;
  onToggleResolved: () => void;
  onLeftGroup?: (conversationId: string, groupName: string) => void;
  onDeletedConversation?: (conversationId: string, name: string) => void;
  onUnfriended?: (conversationId: string, name: string) => void;
};

export function ZaloDetailPane({
  conversation,
  readOnly,
  detailsOpen,
  threadSearchOpen,
  toolsConversationId,
  toolsTab,
  profile,
  profileLoading,
  profileError,
  activeSender,
  senderResult,
  senderKey,
  groupMembers,
  membersLoading,
  important,
  resolved,
  onCloseTools,
  onCloseSearch,
  onCloseDetails,
  onSwitchToSearch,
  onOpenTools,
  onOpenFromTools,
  onChangedFromTools,
  onJump,
  onOpenMember,
  onBackSender,
  onTogglePin,
  onToggleImportant,
  onToggleResolved,
  onLeftGroup,
  onDeletedConversation,
  onUnfriended,
}: ZaloDetailPaneProps) {
  const tz = useTranslations("inbox.zalo");
  if (!conversation) return null;

  if (toolsConversationId === conversation.conversationId && !threadSearchOpen && !readOnly) {
    return (
      <ZaloConversationTools
        key={`tools:${conversation.conversationId}:${toolsTab}`}
        initialTab={toolsTab}
        conversationId={conversation.conversationId}
        accountId={conversation.account.accountId}
        groupName={conversationDisplayName(conversation)}
        isGroup={conversation.threadType === "GROUP"}
        connected={Boolean(conversation.account.connected)}
        onClose={onCloseTools}
        onSearch={onSwitchToSearch}
        onOpen={onOpenFromTools}
        onChanged={onChangedFromTools}
        onLeftGroup={onLeftGroup}
      />
    );
  }

  if (threadSearchOpen) {
    return (
      <ZaloThreadSearch
        key={`search:${conversation.conversationId}`}
        conversationId={conversation.conversationId}
        readOnly={readOnly}
        isGroup={conversation.threadType === "GROUP"}
        messages={conversation.messages}
        onJump={onJump}
        onClose={onCloseSearch}
      />
    );
  }

  if (detailsOpen) {
    return (
      <ConversationInfoPanel
        key={`${conversation.conversationId}:${conversation.viewedAsUserId ?? "self"}:${senderKey ?? "conversation"}`}
        conversation={conversation}
        profile={!readOnly ? profile : null}
        sender={activeSender}
        contactProfile={!readOnly && senderResult?.key === senderKey ? senderResult?.data : null}
        groupMembers={groupMembers?.conversationId === conversation.conversationId ? groupMembers : null}
        membersLoading={membersLoading}
        onOpenMember={onOpenMember}
        readOnly={readOnly}
        onJump={(messageId) => void onJump(messageId)}
        onBack={onBackSender}
        onTogglePin={onTogglePin}
        important={important}
        resolved={resolved}
        onToggleImportant={onToggleImportant}
        onToggleResolved={onToggleResolved}
        onSearch={onSwitchToSearch}
        onManage={() => onOpenTools("home")}
        onTool={(tab) => onOpenTools(tab)}
        onLeftGroup={onLeftGroup}
        onDeletedConversation={onDeletedConversation}
        onUnfriended={onUnfriended}
        loading={activeSender ? !readOnly && senderResult?.key !== senderKey : profileLoading}
        error={
          activeSender
            ? readOnly
              ? tz("profilesAreUnavailableInReadOnlyMode")
              : senderResult?.key === senderKey
                ? senderResult.error
                : null
            : profileError
        }
        onClose={onCloseDetails}
      />
    );
  }

  return null;
}
