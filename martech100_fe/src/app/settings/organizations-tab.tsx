"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { ApiError } from "@/lib/api-client";
import { useAuth } from "@/context/AuthContext";
import { useOrganization } from "@/context/OrganizationContext";
import { ConfirmDialog } from "./confirm-dialog";
import { Card, ErrorNote, PrimaryButton, SecondaryButton, SuccessNote } from "./ui";
import {
  createOrganization,
  getMemberConnections,
  getMemberZaloConversation,
  inviteOrganizationMember,
  listMemberZaloConversations,
  listMyOrganizationInvites,
  listOrganizationJoinRequests,
  removeOrganizationMember,
  requestToJoinOrganization,
  respondToOrganizationInvite,
  reviewOrganizationJoinRequest,
  updateOrganizationMemberRole,
  type MemberConnections,
  type MemberZaloConversation,
  type OrganizationInvite,
  type OrganizationJoinRequest,
} from "@/services/organizationsService";

function formatDate(value: string) {
  return new Date(value).toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function RoleBadge({ role }: { role: "admin" | "member" }) {
  const t = useTranslations("settings.organizations");
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${
        role === "admin"
          ? "bg-[#EAF2FF] text-[#2563EB] dark:bg-blue-500/15 dark:text-blue-300"
          : "bg-app-muted text-app-ink-muted"
      }`}
    >
      {role === "admin" ? t("role.admin") : t("role.member")}
    </span>
  );
}

/**
 * Shows this member's role *within the current org* (OrganizationMember.role),
 * separate from `RoleBadge`'s `systemRole` (the platform-wide User.role) —
 * the two can disagree (a platform admin can be a plain org MEMBER), which is
 * exactly the case the promote/demote button below exists to fix.
 */
function OrgRoleBadge({ role }: { role: "ADMIN" | "MEMBER" }) {
  const t = useTranslations("settings.organizations");
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${
        role === "ADMIN"
          ? "border-[#BFDBFE] bg-[#EFF6FF] text-[#2563EB] dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-300"
          : "border-[#E5EBF5] bg-white text-app-ink-muted dark:border-slate-700 dark:bg-transparent"
      }`}
    >
      {role === "ADMIN" ? t("role.orgAdmin") : t("role.orgMember")}
    </span>
  );
}

function MemberConnectionsPanel({ connections, platform }: { connections: MemberConnections; platform: "all" | "youtube" }) {
  const t = useTranslations("settings.organizations.connections");
  const { facebook, zalo, youtube, tiktok } = connections;
  return (
    <div className={`mt-2 grid gap-3 rounded-xl border border-[#E5EBF5] bg-[#F8FAFD] p-3.5 text-[12.5px] dark:border-slate-800 dark:bg-white/[0.03] ${platform === "all" ? "sm:grid-cols-2" : ""}`}>
      {platform === "all" && (<>

      <div>
        <p className="mb-1 font-semibold text-[#354B6B] dark:text-slate-300">Facebook</p>
        {facebook.connected ? (
          <p className="text-app-ink-muted">
            {facebook.name ?? t("linked")}
            {facebook.isExpired && (
              <span className="ml-1.5 font-semibold text-rose-600 dark:text-rose-400">
                {t("expiredSuffix")}
              </span>
            )}
          </p>
        ) : (
          <p className="text-app-ink-muted">{t("notLinked")}</p>
        )}
      </div>
      <div>
        <p className="mb-1 font-semibold text-[#354B6B] dark:text-slate-300">Zalo</p>
        {zalo.accounts.length > 0 ? (
          <ul className="space-y-1">
            {zalo.accounts.map((account) => (
              <li key={account.accountId} className="text-app-ink-muted">
                {account.displayName ?? t("nickDefault")} — {account.status}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-app-ink-muted">{t("noNicks")}</p>
        )}
      </div>
      <div>
        <p className="mb-1 font-semibold text-[#354B6B] dark:text-slate-300">TikTok</p>
        {tiktok?.length ? (
          <ul className="space-y-1">
            {tiktok.map((channel) => (
              <li key={channel.id} className="text-app-ink-muted">
                {channel.displayName}{channel.publicUsername && ` · @${channel.publicUsername}`}
              </li>
            ))}
          </ul>
        ) : <p className="text-app-ink-muted">{t("noChannels")}</p>}
      </div>
      </>)}
        <div>
          <p className="mb-1 font-semibold text-[#354B6B] dark:text-slate-300">YouTube</p>
          {youtube?.length ? (
            <ul className="space-y-1">
              {youtube.map((channel) => <li key={channel.channelId} className="text-app-ink-muted">{channel.title} · {channel.channelId}</li>)}
            </ul>
          ) : <p className="text-app-ink-muted">{t("noChannels")}</p>}
        </div>
    </div>
  );
}

function formatMessageTime(value: string) {
  return new Date(value).toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Read-only Zalo conversation + message viewer for an org admin inspecting another member's inbox. */
function MemberZaloInbox({ orgId, userId }: { orgId: string; userId: string }) {
  const t = useTranslations("settings.organizations.zaloInbox");
  const tc = useTranslations("common");
  const [conversations, setConversations] = useState<MemberZaloConversation[] | null>(null);
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState<string | null>(null);

  const [selected, setSelected] = useState<MemberZaloConversation | null>(null);
  const [loadingConversation, setLoadingConversation] = useState(false);
  const [conversationError, setConversationError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch on mount
    setLoadingList(true);
    setListError(null);
    listMemberZaloConversations(orgId, userId)
      .then((result) => {
        if (!cancelled) setConversations(result.conversations);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setListError(err instanceof ApiError ? err.message : t("loadError"));
      })
      .finally(() => {
        if (!cancelled) setLoadingList(false);
      });
    return () => {
      cancelled = true;
    };
  }, [orgId, userId, t]);

  async function openConversation(conversationId: string) {
    setLoadingConversation(true);
    setConversationError(null);
    try {
      setSelected(await getMemberZaloConversation(orgId, userId, conversationId));
    } catch (err) {
      setConversationError(
        err instanceof ApiError ? err.message : t("messageLoadError"),
      );
    } finally {
      setLoadingConversation(false);
    }
  }

  if (loadingList) {
    return <p className="mt-2 text-[12.5px] text-app-ink-muted">{t("loading")}</p>;
  }
  if (listError) {
    return (
      <div className="mt-2">
        <ErrorNote>{listError}</ErrorNote>
      </div>
    );
  }
  if (!conversations || conversations.length === 0) {
    return <p className="mt-2 text-[12.5px] text-app-ink-muted">{t("empty")}</p>;
  }

  return (
    <div className="mt-2 grid gap-3 rounded-xl border border-[#E5EBF5] bg-[#F8FAFD] p-3.5 text-[12.5px] dark:border-slate-800 dark:bg-white/[0.03] sm:grid-cols-2">
      <ul className="max-h-72 space-y-1 overflow-y-auto">
        {conversations.map((conversation) => (
          <li key={conversation.conversationId}>
            <button
              type="button"
              onClick={() => void openConversation(conversation.conversationId)}
              className={`w-full rounded-lg px-2.5 py-2 text-left transition hover:bg-[#F1F5FB] dark:hover:bg-white/5 ${
                selected?.conversationId === conversation.conversationId
                  ? "bg-[#EAF2FF] dark:bg-blue-500/10"
                  : ""
              }`}
            >
              <p className="font-semibold text-[#354B6B] dark:text-slate-300">
                {conversation.name ?? t("defaultName")}
                {conversation.unreadCount > 0 && (
                  <span className="ml-1.5 text-rose-600 dark:text-rose-400">
                    ({conversation.unreadCount})
                  </span>
                )}
              </p>
              <p className="truncate text-app-ink-muted">{conversation.lastMessage ?? ""}</p>
            </button>
          </li>
        ))}
      </ul>

      <div className="max-h-72 overflow-y-auto rounded-lg border border-[#E5EBF5] bg-white p-2 dark:border-slate-800 dark:bg-[#0B1120]">
        {loadingConversation ? (
          <p className="text-app-ink-muted">{tc("loading")}</p>
        ) : conversationError ? (
          <ErrorNote>{conversationError}</ErrorNote>
        ) : !selected ? (
          <p className="text-app-ink-muted">{t("selectPrompt")}</p>
        ) : (
          <ul className="space-y-2">
            {selected.messages.map((message) => (
              <li key={message.messageId} className={message.isFromSelf ? "text-right" : ""}>
                <p
                  className={`inline-block max-w-[85%] rounded-lg px-2.5 py-1.5 ${
                    message.isFromSelf
                      ? "bg-[#EAF2FF] text-[#17243D] dark:bg-blue-500/15 dark:text-slate-100"
                      : "bg-[#F1F5FB] text-[#354B6B] dark:bg-white/5 dark:text-slate-300"
                  }`}
                >
                  {message.undoneAt ? (
                    <span className="italic text-app-ink-muted">{t("recalled")}</span>
                  ) : (
                    message.message ?? <span className="italic text-app-ink-muted">{t("attachment")}</span>
                  )}
                </p>
                <p className="mt-0.5 text-[11px] text-app-ink-muted">
                  {formatMessageTime(message.sentAt)}
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/** Every org the user belongs to, with a button to switch which one the panel below manages. */
function MyOrganizationsList() {
  const t = useTranslations("settings.organizations.myOrganizations");
  const { organizations, activeOrg, setActiveOrgId } = useOrganization();
  if (organizations.length === 0) return null;

  return (
    <Card>
      <h3 className="mb-3 text-[14px] font-bold text-[#17243D] dark:text-slate-100">
        {t("title", { count: organizations.length })}
      </h3>
      <ul className="space-y-2">
        {organizations.map((entry) => {
          const isActive = entry.organization.id === activeOrg?.organization.id;
          return (
            <li
              key={entry.organization.id}
              className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2.5 ${
                isActive
                  ? "border-[#BFDBFE] bg-[#EFF6FF] dark:border-blue-500/30 dark:bg-blue-500/10"
                  : "border-[#E5EBF5] dark:border-slate-800"
              }`}
            >
              <div className="flex items-center gap-2">
                <span className="text-[13px] font-semibold text-[#17243D] dark:text-slate-100">
                  {entry.organization.name}
                </span>
                <OrgRoleBadge role={entry.role} />
              </div>
              {isActive ? (
                <span className="text-[12px] font-semibold text-[#2563EB] dark:text-blue-300">
                  {t("managing")}
                </span>
              ) : (
                <SecondaryButton onClick={() => setActiveOrgId(entry.organization.id)}>
                  {t("switchTo")}
                </SecondaryButton>
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

export function OrganizationsTab({ platform = "all", requestedOrg, requestId }: {
  platform?: "all" | "youtube";
  requestedOrg?: string | null;
  requestId?: string | null;
}) {
  const t = useTranslations("settings.organizations");
  const tc = useTranslations("common");
  const { user } = useAuth();
  const { organizations, activeOrg: org, loading: orgsLoading, refresh, setActiveOrgId } = useOrganization();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [orgName, setOrgName] = useState("");
  const [joinOrgId, setJoinOrgId] = useState("");
  const [creating, setCreating] = useState(false);
  const [joining, setJoining] = useState(false);

  const [newMemberUsername, setNewMemberUsername] = useState("");
  const [addingMember, setAddingMember] = useState(false);

  const [joinRequests, setJoinRequests] = useState<OrganizationJoinRequest[]>([]);

  const [reviewingId, setReviewingId] = useState<string | null>(null);

  const [expandedMemberId, setExpandedMemberId] = useState<string | null>(null);
  const [memberConnections, setMemberConnections] = useState<MemberConnections | null>(null);
  const [loadingConnections, setLoadingConnections] = useState(false);

  const [expandedZaloMemberId, setExpandedZaloMemberId] = useState<string | null>(null);

  const [removeTarget, setRemoveTarget] = useState<{ userId: string; username: string } | null>(null);
  const [removing, setRemoving] = useState(false);

  const [updatingRoleUserId, setUpdatingRoleUserId] = useState<string | null>(null);

  // Invites can arrive for an additional org even while already in one or
  // more others, so this is fetched independently of `org`.
  const [myInvites, setMyInvites] = useState<OrganizationInvite[]>([]);
  const [respondingInviteId, setRespondingInviteId] = useState<string | null>(null);

  const loadInvites = useCallback(async () => {
    try {
      setMyInvites(await listMyOrganizationInvites());
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("invitesLoadError"));
    }
  }, [t]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch on mount
    void loadInvites();
  }, [loadInvites]);

  useEffect(() => {
    if (requestedOrg && requestId && organizations.some(
      (entry) => entry.organization.id === requestedOrg && entry.role === "ADMIN",
    )) setActiveOrgId(requestedOrg);
  }, [requestedOrg, requestId, organizations, setActiveOrgId]);

  useEffect(() => {
    if (requestId && org?.organization.id === requestedOrg && joinRequests.some((r) => r.requestId === requestId)) {
      document.getElementById(`join-${requestId}`)?.scrollIntoView({ block: "center" });
    }
  }, [requestId, requestedOrg, org, joinRequests]);

  // The join-request queue belongs to whichever org is currently active —
  // reload it every time the admin switches orgs.
  useEffect(() => {
    if (!org || org.role !== "ADMIN") {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clearing stale requests for the previous org, not loading data
      setJoinRequests([]);
      return;
    }
    let cancelled = false;
    listOrganizationJoinRequests(org.organization.id)
      .then((result) => {
        if (!cancelled) setJoinRequests(result);
      })
      .catch(() => {
        if (!cancelled) setJoinRequests([]);
      });
    return () => {
      cancelled = true;
    };
  }, [org, requestId]);

  async function handleCreate(event: React.FormEvent) {
    event.preventDefault();
    setCreating(true);
    setError(null);
    try {
      const result = await createOrganization(orgName.trim());
      await refresh();
      setActiveOrgId(result.organization.id);
      setOrgName("");
      setNotice(t("createSuccess"));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("createError"));
    } finally {
      setCreating(false);
    }
  }

  async function handleJoinRequest(event?: React.FormEvent) {
    event?.preventDefault();
    setJoining(true);
    setError(null);
    try {
      await requestToJoinOrganization(joinOrgId.trim());
      setJoinOrgId("");
      setNotice(t("joinRequestSuccess"));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("joinRequestError"));
    } finally {
      setJoining(false);
    }
  }

  async function handleAddMember(event: React.FormEvent) {
    event.preventDefault();
    if (!org) return;
    setAddingMember(true);
    setError(null);
    try {
      await inviteOrganizationMember(org.organization.id, newMemberUsername.trim());
      setNewMemberUsername("");
      setNotice(t("inviteSentSuccess"));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("inviteSentError"));
    } finally {
      setAddingMember(false);
    }
  }

  async function handleRespondInvite(inviteId: string, accept: boolean, orgId: string) {
    setRespondingInviteId(inviteId);
    setError(null);
    try {
      await respondToOrganizationInvite(inviteId, accept);
      setMyInvites((prev) => prev.filter((invite) => invite.inviteId !== inviteId));
      if (accept) {
        await refresh();
        setActiveOrgId(orgId);
        setNotice(t("joinedSuccess"));
      } else {
        setNotice(t("declinedInvite"));
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("inviteRespondError"));
    } finally {
      setRespondingInviteId(null);
    }
  }

  async function handleReview(requestId: string, approve: boolean) {
    if (!org) return;
    setReviewingId(requestId);
    setError(null);
    try {
      await reviewOrganizationJoinRequest(org.organization.id, requestId, approve);
      setJoinRequests((prev) => prev.filter((request) => request.requestId !== requestId));
      if (approve) {
        await refresh();
        setNotice(t("memberAddedSuccess"));
      } else {
        setNotice(t("requestDeclined"));
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("reviewError"));
    } finally {
      setReviewingId(null);
    }
  }

  async function toggleConnections(memberUserId: string) {
    if (!org) return;
    if (expandedMemberId === memberUserId) {
      setExpandedMemberId(null);
      setMemberConnections(null);
      return;
    }
    setExpandedMemberId(memberUserId);
    setMemberConnections(null);
    setLoadingConnections(true);
    setError(null);
    try {
      setMemberConnections(await getMemberConnections(org.organization.id, memberUserId));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("connectionsLoadError"));
    } finally {
      setLoadingConnections(false);
    }
  }

  async function handleUpdateRole(userId: string, role: "ADMIN" | "MEMBER") {
    if (!org) return;
    setUpdatingRoleUserId(userId);
    setError(null);
    try {
      await updateOrganizationMemberRole(org.organization.id, userId, role);
      await refresh();
      setNotice(role === "ADMIN" ? t("promoteSuccess") : t("demoteSuccess"));
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : role === "ADMIN"
            ? t("promoteError")
            : t("demoteError"),
      );
    } finally {
      setUpdatingRoleUserId(null);
    }
  }

  async function handleRemoveConfirmed() {
    if (!org || !removeTarget) return;
    setRemoving(true);
    setError(null);
    try {
      await removeOrganizationMember(org.organization.id, removeTarget.userId);
      await refresh();
      setNotice(t("memberRemovedSuccess"));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("memberRemoveError"));
    } finally {
      setRemoving(false);
      setRemoveTarget(null);
    }
  }

  const isAdmin = org?.role === "ADMIN";

  return (
    <div className="space-y-4">
      <p className="text-[13px] leading-5 text-app-ink-muted">
        {t("intro")}
      </p>
      {error && <ErrorNote>{error}</ErrorNote>}
      {notice && <SuccessNote>{notice}</SuccessNote>}

      {orgsLoading && (
        <p className="text-[13px] text-app-ink-muted">{tc("loading")}</p>
      )}

      {myInvites.length > 0 && (
        <Card>
          <h3 className="mb-3 text-[14px] font-bold text-[#17243D] dark:text-slate-100">
            {t("invitesTitle")}
          </h3>
          <ul className="space-y-2">
            {myInvites.map((invite) => (
              <li
                key={invite.inviteId}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E5EBF5] px-3 py-2 data-[highlight=true]:ring-2 data-[highlight=true]:ring-blue-500 dark:border-slate-800"
              >
                <span className="text-[13px] text-[#354B6B] dark:text-slate-300">
                  <span className="font-semibold">{invite.orgName}</span>
                  {invite.invitedBy && t("invitedBySuffix", { name: invite.invitedBy })}
                </span>
                <div className="flex gap-2">
                  <PrimaryButton
                    onClick={() => void handleRespondInvite(invite.inviteId, true, invite.orgId)}
                    disabled={respondingInviteId === invite.inviteId}
                  >
                    {t("accept")}
                  </PrimaryButton>
                  <SecondaryButton
                    destructive
                    onClick={() => void handleRespondInvite(invite.inviteId, false, invite.orgId)}
                    disabled={respondingInviteId === invite.inviteId}
                  >
                    {t("decline")}
                  </SecondaryButton>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <MyOrganizationsList />

      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <h3 className="mb-3 text-[14px] font-bold text-[#17243D] dark:text-slate-100">
            {organizations.length > 0 ? t("createCardTitleOther") : t("createCardTitleNew")}
          </h3>
          <form onSubmit={handleCreate} className="space-y-3">
            <input
              aria-label={t("orgNamePlaceholder")}
              value={orgName}
              onChange={(event) => setOrgName(event.target.value)}
              placeholder={t("orgNamePlaceholder")}
              required
              className="h-10 w-full rounded-xl border border-[#E5EBF5] px-3 text-[13px] outline-none focus:border-app-primary focus-visible:ring-2 focus-visible:ring-app-primary/30 dark:border-slate-700 dark:bg-transparent dark:text-slate-100"
            />
            <PrimaryButton type="submit" disabled={creating}>
              {creating ? t("creating") : t("createSubmit")}
            </PrimaryButton>
          </form>
        </Card>
        <Card>
          <h3 className="mb-3 text-[14px] font-bold text-[#17243D] dark:text-slate-100">
            {t("joinCardTitle")}
          </h3>
          <p className="mb-3 text-[12.5px] text-app-ink-muted">
            {t("joinCardDescription")}
          </p>
          <form onSubmit={handleJoinRequest} className="space-y-3">
            <input
              aria-label={t("joinIdPlaceholder")}
              value={joinOrgId}
              onChange={(event) => setJoinOrgId(event.target.value)}
              placeholder={t("joinIdPlaceholder")}
              required
              className="h-10 w-full rounded-xl border border-[#E5EBF5] px-3 text-[13px] outline-none focus:border-app-primary focus-visible:ring-2 focus-visible:ring-app-primary/30 dark:border-slate-700 dark:bg-transparent dark:text-slate-100"
            />
            <PrimaryButton type="submit" disabled={joining}>
              {joining ? t("sending") : t("joinSubmit")}
            </PrimaryButton>
          </form>
        </Card>
      </div>

      {org && (
        <div className="space-y-4">
          <Card>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-[14px] font-bold text-[#17243D] dark:text-slate-100">
                  {t("managingOrg", { name: org.organization.name })}
                </h3>
                <p className="mt-1 flex flex-wrap items-center gap-2 text-[12px] text-app-ink-muted">
                  <span>{t("orgIdLabel")}</span>
                  <code className="rounded-lg border border-app-border bg-app-muted px-2 py-0.5 font-mono text-[11.5px] text-app-ink">
                    {org.organization.id}
                  </code>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(org.organization.id);
                    }}
                    aria-label="Sao chép ID tổ chức"
                    title="Sao chép ID tổ chức"
                    className="inline-flex h-6 items-center rounded-md border border-app-border bg-app-surface px-2 text-[11px] font-semibold text-app-ink-muted transition hover:border-app-primary hover:text-app-primary-ink"
                  >
                    Sao chép
                  </button>
                </p>
              </div>
              <RoleBadge role={org.systemRole} />
            </div>
          </Card>

          {isAdmin && (
            <Card>
              <h3 className="mb-3 text-[13px] font-bold text-[#17243D] dark:text-slate-100">
                {t("inviteMemberTitle")}
              </h3>
              <p className="mb-3 text-[12.5px] text-app-ink-muted">
                {t("inviteMemberDescription")}
              </p>
              <form onSubmit={handleAddMember} className="flex flex-wrap gap-2">
                <input
                  aria-label={t("usernamePlaceholder")}
                  value={newMemberUsername}
                  onChange={(event) => setNewMemberUsername(event.target.value)}
                  placeholder={t("usernamePlaceholder")}
                  required
                  className="h-10 flex-1 min-w-[180px] rounded-xl border border-[#E5EBF5] px-3 text-[13px] outline-none focus:border-app-primary focus-visible:ring-2 focus-visible:ring-app-primary/30 dark:border-slate-700 dark:bg-transparent dark:text-slate-100"
                />
                <PrimaryButton type="submit" disabled={addingMember}>
                  {addingMember ? t("sending") : t("sendInviteSubmit")}
                </PrimaryButton>
              </form>

              {joinRequests.length > 0 && (
                <div className="mt-5 border-t border-[#EDF1F7] pt-4 dark:border-slate-800">
                  <h3 className="mb-3 text-[13px] font-bold text-[#17243D] dark:text-slate-100">
                    {t("pendingJoinRequestsTitle")}
                  </h3>
                  <ul className="space-y-2">
                    {joinRequests.map((request) => (
                      <li
                        key={request.requestId}
                        id={`join-${request.requestId}`}
                        data-highlight={request.requestId === requestId}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E5EBF5] px-3 py-2 data-[highlight=true]:ring-2 data-[highlight=true]:ring-blue-500 dark:border-slate-800"
                      >
                        <span className="text-[13px] text-[#354B6B] dark:text-slate-300">
                          {request.username ?? request.userId}{" "}
                          <span className="text-app-ink-muted">— {formatDate(request.requestedAt)}</span>
                        </span>
                        <div className="flex flex-wrap gap-2">
                          <PrimaryButton
                            onClick={() => void handleReview(request.requestId, true)}
                            disabled={reviewingId === request.requestId}
                          >
                            {t("accept")}
                          </PrimaryButton>
                          <SecondaryButton
                            destructive
                            onClick={() => void handleReview(request.requestId, false)}
                            disabled={reviewingId === request.requestId}
                          >
                            {t("decline")}
                          </SecondaryButton>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </Card>
          )}

          <Card>
            <h3 className="mb-3 text-[13px] font-bold text-[#17243D] dark:text-slate-100">
              {t("membersTitle", { count: org.members.length })}
            </h3>
            <ul className="divide-y divide-[#EDF1F7] dark:divide-slate-800">
              {org.members.map((member) => {
                const isSelf = member.userId === user?.id;
                const orgAdminCount = org.members.filter((m) => m.role === "ADMIN").length;
                const isLastOrgAdmin = member.role === "ADMIN" && orgAdminCount <= 1;
                return (
                <li key={member.userId} className="py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-[13px] font-semibold text-[#17243D] dark:text-slate-100">
                        {member.username ?? member.userId}
                      </span>
                      <RoleBadge role={member.systemRole} />
                      <OrgRoleBadge role={member.role} />
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {isAdmin && (member.role === "ADMIN" || org.organization.createdBy === user?.id) && (
                        <SecondaryButton
                          onClick={() =>
                            void handleUpdateRole(member.userId, member.role === "ADMIN" ? "MEMBER" : "ADMIN")
                          }
                          disabled={isSelf || org.organization.createdBy === member.userId || updatingRoleUserId === member.userId || isLastOrgAdmin}
                          title={isSelf ? t("cannotDemoteSelf") : undefined}
                        >
                          {updatingRoleUserId === member.userId
                            ? t("sending")
                            : member.role === "ADMIN"
                              ? t("demoteToMember")
                              : t("promoteToAdmin")}
                        </SecondaryButton>
                      )}
                      {isAdmin && (
                        <SecondaryButton onClick={() => void toggleConnections(member.userId)}>
                          {expandedMemberId === member.userId ? (platform === "youtube" ? t("hideYoutubeChannels") : t("hideConnections")) : (platform === "youtube" ? t("showYoutubeChannels") : t("showConnections"))}
                        </SecondaryButton>
                      )}
                      {isAdmin && platform !== "youtube" && !isSelf && (
                        <Link
                          href={`/workspace/zalo?member=${encodeURIComponent(member.userId)}`}
                          className="rounded-xl bg-app-primary px-3 py-2 text-[13px] font-semibold text-white hover:opacity-90"
                        >
                          {t("openInbox")}
                        </Link>
                      )}
                      {isAdmin && platform !== "youtube" && (
                        <SecondaryButton
                          onClick={() =>
                            setExpandedZaloMemberId((current) =>
                              current === member.userId ? null : member.userId,
                            )
                          }
                        >
                          {expandedZaloMemberId === member.userId ? t("hideZaloMessages") : t("showZaloMessages")}
                        </SecondaryButton>
                      )}
                      {isAdmin && !isSelf && member.userId !== org.organization.createdBy && (
                        <SecondaryButton
                          destructive
                          onClick={() =>
                            setRemoveTarget({ userId: member.userId, username: member.username ?? member.userId })
                          }
                        >
                          {t("removeMember")}
                        </SecondaryButton>
                      )}
                    </div>
                  </div>
                  {expandedMemberId === member.userId && (
                    loadingConnections ? (
                      <p className="mt-2 text-[12.5px] text-app-ink-muted">{tc("loading")}</p>
                    ) : memberConnections ? (
                      <MemberConnectionsPanel connections={memberConnections} platform={platform} />
                    ) : null
                  )}
                  {expandedZaloMemberId === member.userId && (
                    <MemberZaloInbox
                      key={member.userId}
                      orgId={org.organization.id}
                      userId={member.userId}
                    />
                  )}
                </li>
                );
              })}
            </ul>
          </Card>
        </div>
      )}

      <ConfirmDialog
        open={removeTarget !== null}
        title={t("removeDialogTitle")}
        description={t("removeDialogDescription", { name: removeTarget?.username ?? "" })}
        confirmLabel={t("removeDialogConfirm")}
        destructive
        busy={removing}
        onConfirm={() => void handleRemoveConfirmed()}
        onCancel={() => setRemoveTarget(null)}
      />
    </div>
  );
}
