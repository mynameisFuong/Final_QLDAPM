"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { ApiError, apiFetch } from "@/lib/api-client";
import { useAuth } from "@/context/AuthContext";
import { normalizeFriendDirectory } from "./zalo-personal-data";
import {
  validateZaloGroupDraft,
  type ZaloToolAccount,
} from "./zalo-contact-tools-state";

export type GroupCandidate = {
  friendId?: string;
  userId: string;
  name: string | null;
  avatarUrl: string | null;
};
type Payload = {
  sourceAccountId: string;
  requestId: string;
  confirm: true;
  name: string;
  memberIds: string[];
};
type Receipt = {
  confirmed: true;
  action: "CREATE";
  sourceAccountId: string;
  groupId: string;
  conversationId: string | null;
  partial?: boolean;
  failedMemberIds?: string[];
  syncStatus?: string;
};
type ActionStatus = "PENDING" | "UNCERTAIN" | "SUCCESS" | "FAILED";
type Attempt = {
  payload: Payload;
  receipt?: Receipt;
  status?: ActionStatus;
  errorCode?: string;
  message?: string;
  retrySafe?: boolean;
  providerCode?: number;
};
type ActionResponse = {
  requestId: string;
  status: ActionStatus;
  result: unknown;
  errorCode?: string;
  message?: string;
  updatedAt?: string;
};
const timeoutMessage =
  "Yêu cầu phản hồi chậm. Mã tác vụ được giữ nguyên; đóng form và kiểm tra lại sau, không tạo lại nhóm.";
function failureMessage(value: unknown) {
  if (!isRecord(value)) return undefined;
  const message = value.message ?? value.error;
  const code =
    typeof value.errorCode === "string"
      ? value.errorCode
      : typeof value.code === "string"
        ? value.code
        : undefined;
  const text =
    typeof message === "string"
      ? message
      : Array.isArray(message)
        ? message.filter((item) => typeof item === "string").join(" ")
        : undefined;
  return text
    ? `${text}${code ? ` [${code}]` : ""}${typeof value.providerCode === "number" ? ` (Zalo: ${value.providerCode})` : ""}`
    : code;
}
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
function receipt(value: unknown, source: string): Receipt | undefined {
  if (
    !isRecord(value) ||
    value.confirmed !== true ||
    value.action !== "CREATE" ||
    value.sourceAccountId !== source ||
    typeof value.groupId !== "string" ||
    !/^[1-9]\d{0,31}$/.test(value.groupId) ||
    (value.conversationId !== null &&
      (typeof value.conversationId !== "string" ||
        !uuid.test(value.conversationId)))
  )
    return;
  return value as Receipt;
}

export function useZaloGroupCreation(
  accounts: ZaloToolAccount[],
  preferredAccountId: string | null,
  onCreated: (id: string, notice?: string) => void | Promise<void>,
  onClose: () => void,
) {
  const ts = useTranslations("workspaceZalo.contactToolsState");
  const { user } = useAuth();
  const storageKey = `martech:zalo:group-create:${user?.id ?? ""}`;
  const [accountId, setAccountId] = useState(
    () =>
      accounts.find((a) => a.accountId === preferredAccountId && a.connected)
        ?.accountId ??
      accounts.find((a) => a.connected)?.accountId ??
      accounts[0]?.accountId ??
      "",
  );
  const [groupName, setGroupName] = useState("");
  const [memberQuery, setMemberQuery] = useState("");
  const [selectedMembers, setSelectedMembers] = useState<GroupCandidate[]>([]);
  const [candidates, setCandidates] = useState<GroupCandidate[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchVersion, setSearchVersion] = useState(0);
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const attemptsRef = useRef<Attempt[]>([]);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);
  const reconciling = useRef(false);
  const pollCounts = useRef(new Map<string, number>());
  const reconcileRef = useRef<((value: Attempt) => Promise<void>) | null>(null);
  const [pollVersion, setPollVersion] = useState(0);
  const mounted = useRef(true);
  const operation = useRef<AbortController | null>(null);
  const memberCache = useRef(new Map<string, GroupCandidate | null>());
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      operation.current?.abort();
    };
  }, []);
  useEffect(() => {
    if (!user?.id) return;
    try {
      const stored: unknown = JSON.parse(
        sessionStorage.getItem(storageKey) ?? "null",
      );
      const restored: Attempt[] = [];
      for (const item of Array.isArray(stored) ? stored : stored ? [stored] : []) {
        if (!isRecord(item) || !isRecord(item.payload)) throw new Error();
        const p = item.payload;
        if (
          typeof p.sourceAccountId !== "string" ||
          !uuid.test(p.sourceAccountId) ||
          typeof p.requestId !== "string" ||
          !uuid.test(p.requestId) ||
          p.confirm !== true ||
          typeof p.name !== "string" ||
          !p.name.trim() ||
          p.name.length > 100 ||
          !Array.isArray(p.memberIds) ||
          p.memberIds.length < 1 ||
          p.memberIds.length > 50 ||
          p.memberIds.some(
            (id) => typeof id !== "string" || !/^[1-9]\d{0,31}$/.test(id),
          )
        )
          throw new Error();
        const payload = p as Payload;
        restored.push({
          payload,
          receipt: receipt(item.receipt, payload.sourceAccountId),
          status:
            item.status === "FAILED" ||
            item.status === "SUCCESS" ||
            item.status === "PENDING"
              ? item.status
              : "UNCERTAIN",
          message:
            typeof item.message === "string" ? item.message : undefined,
          errorCode:
            typeof item.errorCode === "string" ? item.errorCode : undefined,
          retrySafe: item.retrySafe === true,
        });
      }
      attemptsRef.current = restored;
      setAttempts(restored);
      setAttempt(restored[0] ?? null);
      const draft: unknown = JSON.parse(sessionStorage.getItem(storageKey + ":draft") ?? "null");
      if (isRecord(draft) && typeof draft.accountId === "string" && typeof draft.name === "string") {
        setAccountId(draft.accountId);
        setGroupName(draft.name.slice(0, 100));
        if (Array.isArray(draft.members)) {
          const members = draft.members.filter((member): member is GroupCandidate =>
            isRecord(member) && typeof member.userId === "string" && /^[1-9]\d{0,31}$/.test(member.userId) &&
            (member.name === null || typeof member.name === "string") &&
            (member.avatarUrl === null || typeof member.avatarUrl === "string"),
          );
          const unique = [...new Map(members.map((member) => [member.userId, member])).values()].slice(0, 50);
          for (const member of unique) {
            if (member.name?.trim()) memberCache.current.set(`${draft.accountId}:${member.userId}`, member);
          }
          setSelectedMembers(unique);
        }
      }
    } catch {
      setError(
        "Không đọc được trạng thái tạo nhóm đã lưu. Không gửi yêu cầu tạo mới để tránh trùng nhóm.",
      );
      return;
    }
    setReady(true);
  }, [storageKey, user?.id]);

  useEffect(() => {
    if (!ready || accountId || !accounts.length) return;
    setAccountId(accounts.find((item) => item.accountId === preferredAccountId && item.connected)?.accountId ??
      accounts.find((item) => item.connected)?.accountId ?? accounts[0].accountId);
  }, [ready, accountId, accounts, preferredAccountId]);

  useEffect(() => {
    if (!ready) return;
    try {
      sessionStorage.setItem(storageKey + ":draft", JSON.stringify({ accountId, name: groupName, members: selectedMembers }));
    } catch {
      setError("Không lưu được bản nháp. Giữ form mở để tránh mất lựa chọn.");
    }
  }, [ready, storageKey, accountId, groupName, selectedMembers]);

  const account = accounts.find((a) => a.accountId === accountId) ?? null;
  const selectedIds = selectedMembers.map((member) => member.userId);
  const memberKey = selectedIds.join(",");
  const draftRef = useRef({ accountId, name: groupName.trim(), memberKey: [...selectedIds].sort().join(",") });
  useEffect(() => {
    draftRef.current = { accountId, name: groupName.trim(), memberKey: memberKey.split(",").sort().join(",") };
  }, [accountId, groupName, memberKey]);
  useEffect(() => {
    if (!accountId || !memberKey) return;
    const controller = new AbortController();
    const selected = memberKey.split(",");
    setSelectedMembers((current) =>
      current.map(
        (item) =>
          memberCache.current.get(`${accountId}:${item.userId}`) ?? item,
      ),
    );
    const ids = selected.filter(
      (id) => !memberCache.current.has(`${accountId}:${id}`),
    );
    let next = 0;
    const hydrate = async () => {
      while (next < ids.length && !controller.signal.aborted) {
        const id = ids[next++];
        try {
          const params = new URLSearchParams({
            sourceAccountId: accountId,
            q: id,
            page: "1",
            limit: "50",
          });
          const result = await apiFetch<{
            sourceAccountId: string;
            items: GroupCandidate[];
          }>(`inbox/zalo/groups/member-candidates?${params}`, {
            signal: AbortSignal.any([
              controller.signal,
              AbortSignal.timeout(8000),
            ]),
          });
          if (controller.signal.aborted || result.sourceAccountId !== accountId)
            continue;
          const member = result.items.find((item) => item.userId === id);
          memberCache.current.set(`${accountId}:${id}`, member ?? null);
          if (member)
            setSelectedMembers((current) =>
              current.map((item) => (item.userId === id ? member : item)),
            );
        } catch {
          /* Keep selected UID as secondary identity when metadata is unavailable. */
        }
      }
    };
    void Promise.all(Array.from({ length: Math.min(3, ids.length) }, hydrate));
    return () => controller.abort();
  }, [accountId, memberKey]);
  const validationErrors = validateZaloGroupDraft({
    account,
    memberIds: selectedIds,
    groupName,
  }, ts);
  const duplicateAttempt = attempts.find(({ payload, status, retrySafe }) =>
    !(status === "FAILED" && retrySafe) &&
    payload.sourceAccountId === accountId && (
      payload.name.normalize("NFC").trim().toLocaleLowerCase("vi") === groupName.normalize("NFC").trim().toLocaleLowerCase("vi") ||
      [...payload.memberIds].sort().join(",") === [...selectedIds].sort().join(",")
    ),
  );
  useEffect(() => {
    const controller = new AbortController();
    const q = memberQuery.trim();
    setSearchError(null);
    if (!accountId) {
      setCandidates([]);
      setHasMore(false);
      setLoading(false);
      return () => controller.abort();
    }
    setLoading(true);
    if (page === 1) { setCandidates([]); setHasMore(false); }
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams({
        accountId,
        page: String(page),
        limit: "30",
      });
      if (q) params.set("search", q);
      const uidSearch = /^[1-9]\d+$/.test(q);
      if (uidSearch) {
        params.delete("accountId");
        params.delete("search");
        params.set("sourceAccountId", accountId);
        params.set("q", q);
      }
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]);
      void apiFetch<unknown>(`${uidSearch ? "inbox/zalo/groups/member-candidates" : "integrations/zalo-personal/friends"}?${params}`, {
        signal,
      })
        .then(async (response) => {
          if (controller.signal.aborted) return;
          const directory = normalizeFriendDirectory(response);
          let items: GroupCandidate[];
          let more: boolean;
          if (uidSearch) {
            if (!isRecord(response) || response.sourceAccountId !== accountId || !Array.isArray(response.items) || !isRecord(response.pagination))
              throw new Error("Danh bạ không khớp tài khoản Zalo nguồn.");
            items = response.items.filter((item): item is GroupCandidate => isRecord(item) && typeof item.userId === "string" &&
              (item.name === null || typeof item.name === "string") && (item.avatarUrl === null || typeof item.avatarUrl === "string"));
            more = response.pagination.hasMore === true;
          } else {
            const root = isRecord(response) && isRecord(response.data) ? response.data : response;
            if (!isRecord(root) || !Array.isArray(root.items)) throw new Error("API danh bạ trả dữ liệu không hợp lệ.");
            if (directory.friends.length !== root.items.length)
              throw new Error("API danh bạ thiếu UID hoặc tài khoản nguồn hợp lệ.");
            if (directory.friends.some((friend) => friend.accountId !== accountId))
              throw new Error("Danh bạ không khớp tài khoản Zalo nguồn.");
            items = directory.friends.map((friend) => ({ friendId: friend.id, userId: friend.userId,
              name: friend.displayName === "Người dùng Zalo" || friend.displayName === friend.userId ? null : friend.displayName, avatarUrl: friend.avatarUrl }));
            more = directory.page < directory.totalPages;
          }
          for (const member of items) memberCache.current.set(`${accountId}:${member.userId}`, member);
          setSelectedMembers((current) => current.map((member) => items.find((item) => item.userId === member.userId) ?? member));
          setCandidates((current) => [
            ...new Map(
              [...(page === 1 ? [] : current), ...items].map((member) => [
                member.userId,
                member,
              ]),
            ).values(),
          ]);
          setHasMore(more);
          if (!q && page === 1 && !items.length) {
            const sync = await apiFetch<{ accounts: { accountId: string; status: string; errorCode: string | null; lastSuccessAt: string | null }[] }>(
              `integrations/zalo-personal/friends/sync-status?accountId=${encodeURIComponent(accountId)}`, { signal });
            if (controller.signal.aborted) return;
            const state = sync.accounts.find((item) => item.accountId === accountId);
            setSearchError(state
              ? `Danh bạ tài khoản này đang trống. Đồng bộ: ${state.status}${state.errorCode ? ` [${state.errorCode}]` : ""}${state.lastSuccessAt ? `; lần thành công: ${new Date(state.lastSuccessAt).toLocaleString("vi-VN")}` : ""}. Mở Danh bạ để đồng bộ rồi tải lại.`
              : "API không trả trạng thái đồng bộ của tài khoản nguồn. Kiểm tra tài khoản trong Danh bạ.");
          }
        })
        .catch((caught) => {
          if (!controller.signal.aborted)
            setSearchError(
              signal.aborted
                ? "Tải danh bạ quá thời gian chờ. Bấm thử lại; yêu cầu tạo nhóm không bị gửi lại."
                : caught instanceof Error
                ? caught.message
                : "Không tìm được thành viên.",
            );
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, q ? 180 : 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [
    accountId,
    account?.connected,
    memberQuery,
    page,
    searchVersion,
  ]);

  const save = (value: Attempt) => {
    const next = [value, ...attemptsRef.current.filter((item) => item.payload.requestId !== value.payload.requestId)];
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      throw new Error(
        "Không lưu được mã tác vụ trong trình duyệt. Chưa thể tiếp tục an toàn; hãy cho phép lưu trữ phiên.",
      );
    }
    attemptsRef.current = next;
    if (mounted.current) { setAttempts(next); setAttempt(value); }
  };
  const removeAttempt = (requestId: string) => {
    const next = attemptsRef.current.filter((item) => item.payload.requestId !== requestId);
    if (next.length) sessionStorage.setItem(storageKey, JSON.stringify(next));
    else sessionStorage.removeItem(storageKey);
    attemptsRef.current = next;
    if (mounted.current) { setAttempts(next); setAttempt(next[0] ?? null); }
  };
  const finish = async (value: Receipt, requestId: string) => {
    if (!value.conversationId) {
      setError(
        "Zalo đã tạo nhóm nhưng Inbox chưa đồng bộ. Bấm kiểm tra để đồng bộ và mở nhóm; không tạo lại.",
      );
      return;
    }
    if (!mounted.current) return;
    const failures = Array.isArray(value.failedMemberIds)
      ? value.failedMemberIds.length
      : 0;
    await onCreated(
      value.conversationId,
      failures
        ? `Đã tạo nhóm. ${failures} thành viên chưa được Zalo thêm vào nhóm.`
        : value.syncStatus === "METADATA_PENDING"
          ? "Đã tạo nhóm. Thông tin nhóm đang chờ đồng bộ."
          : "Đã tạo nhóm Zalo.",
    );
    if (mounted.current) {
      removeAttempt(requestId);
      onClose();
    }
  };
  const create = async () => {
    if (busyRef.current || duplicateAttempt || !ready || validationErrors.length) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    const next: Attempt = {
      payload: {
        sourceAccountId: accountId,
        requestId: crypto.randomUUID(),
        confirm: true,
        name: groupName.trim(),
        memberIds: selectedIds,
      },
    };
    try {
      save(next); // Reserve the exact payload locally before any provider mutation.
      // Even a non-2xx response can carry a confirmed receipt (the backend
      // keeps it on a local persistence error), so the body is inspected
      // either way instead of treating every thrown ApiError as a failure.
      let data: unknown;
      let failedStatus: number | undefined;
      try {
        data = await apiFetch("inbox/zalo/groups", {
          method: "POST",
          body: JSON.stringify(next.payload),
          signal: AbortSignal.timeout(35_000),
        });
      } catch (fetchError) {
        if (!(fetchError instanceof ApiError)) throw fetchError;
        data = fetchError.body;
        failedStatus = fetchError.status;
      }
      const confirmed = receipt(data, accountId);
      if (confirmed) {
        save({ ...next, receipt: confirmed });
        sessionStorage.removeItem(storageKey + ":draft");
        await finish(confirmed, next.payload.requestId);
        return;
      }
      if (failedStatus !== undefined && [400, 401, 404, 422, 429].includes(failedStatus)) {
        removeAttempt(next.payload.requestId);
      }
      const message = isRecord(data) ? (data.message ?? data.error) : null;
      throw new Error(
        typeof message === "string"
          ? message
          : Array.isArray(message)
            ? message.join(" ")
            : "Backend chưa xác nhận tạo nhóm. Hãy kiểm tra trạng thái, không tạo lại.",
      );
    } catch (caught) {
      if (mounted.current)
        setError(
          caught instanceof Error
            ? caught.message
            : "Không xác định được kết quả tạo nhóm.",
        );
    } finally {
      busyRef.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  const check = async (original = attempt, silent = false) => {
    if (busyRef.current || reconciling.current || !original) return;
    reconciling.current = true;
    if (!silent) { busyRef.current = true; setBusy(true); setError(null); }
    const controller = new AbortController();
    operation.current = controller;
    const deadline = window.setTimeout(() => controller.abort(), 35_000);
    try {
      // Always consult the durable action, including when a local receipt exists.
      let action = await apiFetch<ActionResponse>(
        "inbox/zalo/actions/" + original.payload.requestId,
        { signal: controller.signal },
      );
      if (action.requestId !== original.payload.requestId)
        throw new Error("Mã tác vụ trả về không khớp yêu cầu gốc.");
      if (
        action.errorCode === "LEGACY_ACTION_CONTEXT_MISSING" ||
        (action.status !== "SUCCESS" &&
          action.status !== "FAILED" &&
          !isRecord(action.result))
      ) {
        action = await apiFetch<ActionResponse>(
          "inbox/zalo/groups/reconcile",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(original.payload),
            signal: controller.signal,
          },
        );
      }
      if (
        action.requestId !== original.payload.requestId ||
        !["SUCCESS", "FAILED", "PENDING", "UNCERTAIN"].includes(action.status)
      )
        throw new Error(
          "Backend trả trạng thái tác vụ không hợp lệ. Giữ nguyên mã yêu cầu.",
        );
      if (!mounted.current) return;
      const result = isRecord(action.result) ? action.result : {};
      const confirmed =
        receipt(action.result, original.payload.sourceAccountId) ??
        original.receipt;
      const safe =
        action.status === "FAILED" &&
        result.providerRejected === true &&
        typeof result.providerCode === "number" &&
        result.providerCode !== 0 &&
        result.confirmed !== true &&
        !confirmed &&
        !result.groupId;
      const message =
        failureMessage(action.result) ??
        failureMessage(action) ??
        (action.status === "FAILED"
          ? "Backend báo tác vụ thất bại nhưng chưa đủ bằng chứng an toàn để tạo lại. Kiểm tra lại hoặc liên hệ quản trị."
          : action.status === "PENDING"
            ? "Zalo đang xử lý yêu cầu. Có thể đóng form và kiểm tra lại sau."
            : "Chưa xác minh được nhóm trên Zalo. Có thể đóng form và kiểm tra lại sau; không tạo lại nhóm.");
      const next: Attempt = {
        ...original,
        receipt: confirmed,
        status: action.status,
        retrySafe: safe,
        message,
        errorCode:
          typeof result.errorCode === "string"
            ? result.errorCode
            : typeof result.code === "string"
              ? result.code
              : action.errorCode,
        providerCode:
          typeof result.providerCode === "number"
            ? result.providerCode
            : undefined,
      };
      save(next);
      if (action.status === "SUCCESS" && confirmed?.conversationId) {
        const draft = draftRef.current;
        const matchesDraft = original.payload.sourceAccountId === draft.accountId &&
          original.payload.name === draft.name &&
          [...original.payload.memberIds].sort().join(",") === draft.memberKey;
        if (!silent || matchesDraft) await finish(confirmed, original.payload.requestId);
        return;
      }
      if (!silent) setError(
        action.status === "SUCCESS"
          ? "Zalo xác nhận tác vụ nhưng thiếu dữ liệu mở nhóm hợp lệ. Giữ mã yêu cầu và kiểm tra lại sau."
          : message,
      );
    } catch (caught) {
      if (mounted.current && !silent)
        setError(
          controller.signal.aborted
            ? timeoutMessage
            : caught instanceof ApiError && caught.status === 404
              ? "Chưa tìm thấy tác vụ trên Backend. Giữ nguyên mã yêu cầu để đối soát; không tự tạo lại nhóm."
              : caught instanceof Error
                ? caught.message
                : "Không kiểm tra được trạng thái nhóm.",
        );
    } finally {
      clearTimeout(deadline);
      if (operation.current === controller) operation.current = null;
      reconciling.current = false;
      if (!silent) {
        busyRef.current = false;
        if (mounted.current) setBusy(false);
      }
    }
  };
  useEffect(() => { reconcileRef.current = (value) => check(value, true); });
  useEffect(() => {
    if (!ready || busy) return;
    const target = attempts.find((item) =>
      !(item.status === "FAILED" && item.retrySafe) &&
      !(item.status === "SUCCESS" && item.receipt?.conversationId &&
        (item.payload.sourceAccountId !== accountId || item.payload.name !== groupName.trim() ||
          [...item.payload.memberIds].sort().join(",") !== memberKey.split(",").sort().join(","))) &&
      (pollCounts.current.get(item.payload.requestId) ?? 0) < 4,
    );
    if (!target) return;
    const count = pollCounts.current.get(target.payload.requestId) ?? 0;
    const timer = window.setTimeout(async () => {
      if (!busyRef.current && !reconciling.current) {
        pollCounts.current.set(target.payload.requestId, count + 1);
        await reconcileRef.current?.(target);
      }
      if (mounted.current) setPollVersion((value) => value + 1);
    }, [1500, 6000, 15000, 30000][count]);
    return () => clearTimeout(timer);
  }, [ready, attempts, busy, pollVersion, accountId, groupName, memberKey]);
  useEffect(() => {
    const resume = () => {
      if (document.visibilityState !== "visible") return;
      pollCounts.current.clear();
      setPollVersion((value) => value + 1);
    };
    window.addEventListener("focus", resume);
    return () => window.removeEventListener("focus", resume);
  }, []);
  const prepareRetry = () => {
    if (
      busyRef.current ||
      attempt?.status !== "FAILED" ||
      !attempt.retrySafe ||
      attempt.receipt
    )
      return;
    try {
      // Archive the verified rejection; a new UUID is allocated only on the next explicit Create click.
      sessionStorage.setItem(
        storageKey + ":last-failed",
        JSON.stringify(attempt),
      );
      setAccountId(attempt.payload.sourceAccountId);
      setGroupName(attempt.payload.name);
      setSelectedMembers(attempt.payload.memberIds.map((userId) => memberCache.current.get(`${attempt.payload.sourceAccountId}:${userId}`) ?? { userId, name: null, avatarUrl: null }));
      removeAttempt(attempt.payload.requestId);
      setError(
        "Zalo đã xác nhận từ chối yêu cầu cũ. Kiểm tra thành viên/quyền tài khoản trước khi bấm tạo yêu cầu mới.",
      );
    } catch {
      setError(
        "Không lưu được trạng thái thất bại. Chưa thể tạo yêu cầu mới an toàn.",
      );
    }
  };
  return {
    accountId,
    account,
    groupName,
    setGroupName,
    memberQuery,
    selectedIds,
    selectedMembers,
    candidates,
    hasMore,
    loading,
    searchError,
    busy,
    error,
    attempt,
    attempts,
    duplicateAttempt,
    selectAttempt: (requestId: string) => {
      if (!busyRef.current) { setAttempt(attempts.find((item) => item.payload.requestId === requestId) ?? null); setError(null); }
    },
    ready,
    validationErrors,
    create,
    check,
    prepareRetry,
    retrySearch: () => setSearchVersion((v) => v + 1),
    loadMore: () => {
      if (!loading && hasMore && !searchError) setPage((p) => p + 1);
    },
    search: (value: string) => {
      setMemberQuery(value);
      setPage(1);
    },
    changeAccount: (value: string) => {
      if (!busyRef.current) {
        setAccountId(value);
        setSelectedMembers([]);
        setMemberQuery("");
        setPage(1);
        setCandidates([]);
        setError(null);
      }
    },
    toggleMember: (member: GroupCandidate) => {
      if (!busyRef.current)
        setSelectedMembers((current) =>
          current.some((item) => item.userId === member.userId)
            ? current.filter((item) => item.userId !== member.userId)
            : current.length < 50
              ? [...current, member]
              : current,
        );
    },
  };
}
