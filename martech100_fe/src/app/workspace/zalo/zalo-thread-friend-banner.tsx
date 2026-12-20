"use client";

import { useEffect, useState } from "react";
import { Check, UserCheck, UserPlus, X } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import type { ZaloFriendshipStatus } from "./zalo-contact-tools-state";
import type { ZaloConversation } from "./zalo-inbox-types";

const DEFAULT_FRIEND_MESSAGE = "Xin chào, kết bạn với mình nhé!";

type ContactProfileLite = {
  isFriend?: boolean | null;
  isBlocked?: boolean | null;
  friendshipStatus?: ZaloFriendshipStatus;
};

type ReceivedFriendRequestLite = {
  userId: string;
  message?: string | null;
};

/**
 * Zalo Desktop-style friend action bar rendered inside a 1-on-1 chat when the
 * peer is not yet a friend:
 *  - INCOMING_REQUEST: shows "Chấp nhận" + "Từ chối"
 *  - NONE:             shows "Gửi yêu cầu kết bạn tới người này" + "Gửi kết bạn"
 *  - OUTGOING_REQUEST: shows "Đã gửi lời mời kết bạn tới người này"
 *  - FRIEND / GROUP:   hidden
 */
export function ZaloThreadFriendBanner({
  conversation,
  readOnly,
}: {
  conversation: ZaloConversation;
  readOnly: boolean;
}) {
  const accountId = conversation.account.accountId;
  const targetUserId = conversation.threadId;
  const eligible =
    !readOnly &&
    conversation.threadType === "USER" &&
    conversation.account.connected &&
    Boolean(accountId) &&
    Boolean(targetUserId);

  const [status, setStatus] = useState<ZaloFriendshipStatus | null>(null);
  const [busyAction, setBusyAction] = useState<"accept" | "reject" | "send" | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!eligible) return;
    let cancelled = false;

    const loadStatus = async () => {
      // Check live incoming friend requests in parallel with contact profile:
      // Zalo's getUserInfo/profile often returns UNKNOWN or stale cached status
      // for strangers who just sent a request, whereas friend-requests/received
      // is the authoritative live list.
      const [receivedResult, profileResult] = await Promise.allSettled([
        apiFetch<{ requests?: ReceivedFriendRequestLite[] }>(
          `integrations/zalo-personal/accounts/${encodeURIComponent(accountId)}/friend-requests/received`,
        ),
        apiFetch<ContactProfileLite>(
          `integrations/zalo-personal/accounts/${encodeURIComponent(accountId)}/contacts/${encodeURIComponent(targetUserId)}/profile`,
        ),
      ]);
      if (cancelled) return;

      if (receivedResult.status === "fulfilled") {
        const incomingMatch = (receivedResult.value.requests ?? []).some(
          (item) => String(item.userId) === String(targetUserId),
        );
        if (incomingMatch) {
          setStatus("INCOMING_REQUEST");
          return;
        }
      }

      if (profileResult.status === "fulfilled") {
        const profile = profileResult.value;
        if (profile.isBlocked) {
          setStatus(null);
          return;
        }
        if (profile.friendshipStatus && profile.friendshipStatus !== "UNKNOWN") {
          setStatus(profile.friendshipStatus);
        } else if (profile.isFriend === true) {
          setStatus("FRIEND");
        } else if (profile.isFriend === false) {
          setStatus("NONE");
        } else {
          setStatus(null);
        }
        return;
      }

      // Fallback to cached identity friendship flag when live lookup isn't available.
      const cachedIsFriend = conversation.identity?.profile?.isFriend;
      setStatus(cachedIsFriend === false ? "NONE" : null);
    };

    void loadStatus();
    const handleExternalStatus = (event: Event) => {
      const detail = (event as CustomEvent<{ accountId?: string; userId?: string; status?: ZaloFriendshipStatus }>).detail;
      if (detail?.accountId === accountId && detail?.userId === targetUserId && detail.status) {
        setStatus(detail.status);
        setFeedback(null);
      }
    };
    window.addEventListener("zalo:friend-status-changed", handleExternalStatus);
    return () => {
      cancelled = true;
      window.removeEventListener("zalo:friend-status-changed", handleExternalStatus);
    };
  }, [accountId, targetUserId, eligible, conversation.identity?.profile?.isFriend]);

  if (!eligible) return null;
  if (!status || status === "FRIEND" || status === "UNKNOWN") {
    if (!feedback) return null;
    return (
      <div
        role="status"
        className="flex shrink-0 items-center justify-between gap-2 border-b border-emerald-200 bg-emerald-50/90 px-4 py-2 text-xs font-medium text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200 sm:px-5"
      >
        <span className="flex items-center gap-2">
          <Check aria-hidden="true" className="h-4 w-4 shrink-0" />
          {feedback}
        </span>
        <button
          type="button"
          onClick={() => setFeedback(null)}
          className="text-[11px] font-semibold underline hover:no-underline"
        >
          Đóng
        </button>
      </div>
    );
  }

  const handleAccept = async () => {
    if (busyAction) return;
    setBusyAction("accept");
    setError(null);
    try {
      await apiFetch(
        `integrations/zalo-personal/accounts/${encodeURIComponent(accountId)}/contacts/${encodeURIComponent(targetUserId)}/friend-request/accept`,
        { method: "POST" },
      );
      setStatus("FRIEND");
      setFeedback("Đã chấp nhận lời mời kết bạn.");
      window.dispatchEvent(
        new CustomEvent("zalo:friend-requests-changed", { detail: { accountId } }),
      );
    } catch (caughtError) {
      setError(
        caughtError instanceof Error
          ? caughtError.message
          : "Không thể chấp nhận lời mời kết bạn lúc này.",
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleReject = async () => {
    if (busyAction) return;
    setBusyAction("reject");
    setError(null);
    try {
      await apiFetch(
        `integrations/zalo-personal/accounts/${encodeURIComponent(accountId)}/contacts/${encodeURIComponent(targetUserId)}/friend-request/reject`,
        { method: "POST" },
      );
      setStatus("NONE");
      window.dispatchEvent(
        new CustomEvent("zalo:friend-requests-changed", { detail: { accountId } }),
      );
    } catch (caughtError) {
      setError(
        caughtError instanceof Error
          ? caughtError.message
          : "Không thể từ chối lời mời kết bạn lúc này.",
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleSendRequest = async () => {
    if (busyAction) return;
    setBusyAction("send");
    setError(null);
    try {
      await apiFetch(
        `integrations/zalo-personal/accounts/${encodeURIComponent(accountId)}/contacts/${encodeURIComponent(targetUserId)}/friend-request`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ message: DEFAULT_FRIEND_MESSAGE }),
        },
      );
      setStatus("OUTGOING_REQUEST");
    } catch (caughtError) {
      setError(
        caughtError instanceof Error
          ? caughtError.message
          : "Không thể gửi lời mời kết bạn lúc này.",
      );
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div
      className={`shrink-0 border-b px-4 py-2 sm:px-5 ${
        status === "INCOMING_REQUEST"
          ? "border-blue-200 bg-blue-50/85 dark:border-blue-500/30 dark:bg-blue-950/35"
          : "border-[#E8EDF5] bg-white dark:border-[rgba(120,160,220,0.14)] dark:bg-[#0B1628]"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex min-w-0 items-center gap-2 text-[13px] text-[#17243D] dark:text-[#E6EDF7]">
          {status === "INCOMING_REQUEST" ? (
            <>
              <UserCheck
                aria-hidden="true"
                className="h-4 w-4 shrink-0 text-[#0068FF] dark:text-sky-400"
              />
              <span className="truncate font-medium">
                Người này đã gửi lời mời kết bạn tới bạn
              </span>
            </>
          ) : status === "OUTGOING_REQUEST" ? (
            <>
              <UserCheck
                aria-hidden="true"
                className="h-4 w-4 shrink-0 text-[#64748B] dark:text-slate-400"
              />
              <span className="truncate text-[#52627A] dark:text-slate-300">
                Đã gửi yêu cầu kết bạn tới người này
              </span>
            </>
          ) : (
            <>
              <UserPlus
                aria-hidden="true"
                className="h-4 w-4 shrink-0 text-[#52627A] dark:text-slate-400"
              />
              <span className="truncate text-[#17243D] dark:text-slate-200">
                Gửi yêu cầu kết bạn tới người này
              </span>
            </>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {status === "INCOMING_REQUEST" && (
            <>
              <button
                type="button"
                onClick={() => void handleAccept()}
                disabled={Boolean(busyAction)}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#0068FF] px-3 text-xs font-semibold text-white transition hover:bg-[#0057D9] disabled:cursor-not-allowed disabled:opacity-60"
              >
                <Check aria-hidden="true" className="h-3.5 w-3.5" />
                {busyAction === "accept" ? "Đang duyệt…" : "Chấp nhận"}
              </button>
              <button
                type="button"
                onClick={() => void handleReject()}
                disabled={Boolean(busyAction)}
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#D4DFEE] bg-white px-2.5 text-xs font-semibold text-[#52627A] transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <X aria-hidden="true" className="h-3.5 w-3.5" />
                {busyAction === "reject" ? "Đang từ chối…" : "Từ chối"}
              </button>
            </>
          )}

          {status === "NONE" && (
            <button
              type="button"
              onClick={() => void handleSendRequest()}
              disabled={Boolean(busyAction)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#EAEDF0] px-3 text-xs font-semibold text-[#17243D] transition hover:bg-[#DDE3EA] disabled:cursor-not-allowed disabled:opacity-60 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
            >
              {busyAction === "send" ? "Đang gửi…" : "Gửi kết bạn"}
            </button>
          )}

          {status === "OUTGOING_REQUEST" && (
            <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-[#64748B] dark:bg-slate-800 dark:text-slate-400">
              Đã gửi lời mời
            </span>
          )}
        </div>
      </div>

      {error && (
        <p role="alert" className="mt-1.5 text-[11px] font-medium text-rose-600 dark:text-rose-300">
          {error}
        </p>
      )}
    </div>
  );
}
