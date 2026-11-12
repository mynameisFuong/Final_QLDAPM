"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import {
  connectZaloPersonal,
  disconnectZaloPersonalAccount,
  getZaloPersonalAccount,
  getZaloPersonalErrorMessage,
  listZaloPersonalAccounts,
  reconnectZaloPersonalAccount,
  refreshZaloPersonalAccount,
  type ZaloPersonalAccount,
  type ZaloPersonalConnectChallenge,
} from "@/services/integrations";

export type ZaloQrModalState =
  | "closed"
  | "loading"
  | "waiting"
  | "confirming"
  | "expired"
  | "error";

type PendingAction = "loading" | "connecting" | null;

export type ZaloPersonalToast = { message: string; tone: "success" | "error" };

const POLL_INTERVAL_MS = 2_000;
const SUCCESS_TOAST_MS = 4_000;
/**
 * The list only ever loaded once on mount otherwise, so a nick the backend
 * silently reconnected on its own (event-driven, no cron) kept showing its
 * old "error"/"expired" badge until something forced a reload. This keeps
 * the card honest without the QR modal's tight 2s polling — only while the
 * modal itself is closed, since it already polls the one account it cares
 * about.
 */
const BACKGROUND_REFRESH_MS = 20_000;

function isAbortError(error: unknown) {
  return error instanceof DOMException && error.name === "AbortError";
}

function getRemainingSeconds(expiresAt: string) {
  return Math.max(0, Math.ceil((Date.parse(expiresAt) - Date.now()) / 1_000));
}

/**
 * Drives the list of linked Zalo nicks and the QR flow that adds one more.
 *
 * Each QR challenge carries its own `accountId`, so adding a second nick
 * polls only that nick's row and never disturbs the ones already connected.
 */
export function useZaloPersonalConnection() {
  const t = useTranslations("workspaceZalo.personalConnection");
  const [accounts, setAccounts] = useState<ZaloPersonalAccount[]>([]);
  const [limit, setLimit] = useState(0);
  const [pendingAction, setPendingAction] = useState<PendingAction>("loading");
  const [disconnectingId, setDisconnectingId] = useState<string | null>(null);
  const [reconnectingId, setReconnectingId] = useState<string | null>(null);
  const [refreshingId, setRefreshingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalState, setModalState] = useState<ZaloQrModalState>("closed");
  const [modalError, setModalError] = useState<string | null>(null);
  const [challenge, setChallenge] =
    useState<ZaloPersonalConnectChallenge | null>(null);
  const [secondsRemaining, setSecondsRemaining] = useState(0);
  const [toast, setToast] = useState<ZaloPersonalToast | null>(null);

  const modalOpenRef = useRef(false);
  const mutationAbortRef = useRef<AbortController | null>(null);
  const pollAbortRef = useRef<AbortController | null>(null);
  const cleanupAbortRef = useRef<AbortController | null>(null);

  const stopPolling = useCallback(() => {
    pollAbortRef.current?.abort();
    pollAbortRef.current = null;
  }, []);

  const loadAccounts = useCallback(async (signal?: AbortSignal) => {
    setPendingAction("loading");
    setError(null);

    try {
      const result = await listZaloPersonalAccounts(signal);
      if (signal?.aborted) return;
      setAccounts(result.accounts);
      setLimit(result.limit);
    } catch (caughtError) {
      if (isAbortError(caughtError)) return;
      setAccounts([]);
      setError(getZaloPersonalErrorMessage(caughtError));
    } finally {
      if (!signal?.aborted) setPendingAction(null);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load backend connection state after mount
    void loadAccounts(controller.signal);
    return () => controller.abort();
  }, [loadAccounts]);

  // Quietly re-fetches the list so a nick the backend already reconnected on
  // its own shows up as connected without the user reloading the page.
  // Never touches `pendingAction`/`error` — a background tick failing or a
  // list that hasn't changed should never flicker the card.
  const refreshAccountsSilently = useCallback(async (signal?: AbortSignal) => {
    try {
      const result = await listZaloPersonalAccounts(signal);
      if (signal?.aborted) return;
      setAccounts(result.accounts);
      setLimit(result.limit);
    } catch (caughtError) {
      if (isAbortError(caughtError)) return;
    }
  }, []);

  useEffect(() => {
    if (isModalOpen) return;

    const controller = new AbortController();
    const interval = window.setInterval(() => {
      void refreshAccountsSilently(controller.signal);
    }, BACKGROUND_REFRESH_MS);
    return () => {
      window.clearInterval(interval);
      controller.abort();
    };
  }, [isModalOpen, refreshAccountsSilently]);

  useEffect(() => {
    return () => {
      mutationAbortRef.current?.abort();
      pollAbortRef.current?.abort();
      cleanupAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timeout = window.setTimeout(() => setToast(null), SUCCESS_TOAST_MS);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  const closeModalState = useCallback(() => {
    modalOpenRef.current = false;
    stopPolling();
    setIsModalOpen(false);
    setModalState("closed");
    setModalError(null);
    setChallenge(null);
    setSecondsRemaining(0);
  }, [stopPolling]);

  /**
   * Drops a nick row whose QR was never completed. Unlike the old
   * single-connection flow this cannot disturb a working nick: the row was
   * created for this challenge alone.
   */
  const discardPendingAccount = useCallback(
    (accountId: string) => {
      const controller = new AbortController();
      cleanupAbortRef.current?.abort();
      cleanupAbortRef.current = controller;
      void disconnectZaloPersonalAccount(accountId, controller.signal)
        .catch(() => undefined)
        .finally(() => {
          if (cleanupAbortRef.current === controller) {
            cleanupAbortRef.current = null;
          }
          void loadAccounts();
        });
    },
    [loadAccounts],
  );

  const requestChallenge = useCallback(
    async (previousAccountId?: string) => {
      if (mutationAbortRef.current) return;

      stopPolling();
      cleanupAbortRef.current?.abort();
      modalOpenRef.current = true;
      setIsModalOpen(true);
      setModalState("loading");
      setModalError(null);
      setChallenge(null);
      setSecondsRemaining(0);
      setPendingAction("connecting");
      setError(null);

      const controller = new AbortController();
      mutationAbortRef.current = controller;

      try {
        // A retry replaces an abandoned attempt; clear it first so it does
        // not keep occupying the one-pending-challenge slot.
        if (previousAccountId) {
          await disconnectZaloPersonalAccount(
            previousAccountId,
            controller.signal,
          ).catch(() => undefined);
        }

        const nextChallenge = await connectZaloPersonal(controller.signal);
        if (controller.signal.aborted) return;

        if (!modalOpenRef.current) {
          discardPendingAccount(nextChallenge.accountId);
          return;
        }

        setChallenge(nextChallenge);
        setSecondsRemaining(getRemainingSeconds(nextChallenge.expiresAt));
        setModalState("waiting");
      } catch (caughtError) {
        if (isAbortError(caughtError)) return;
        if (modalOpenRef.current) {
          setChallenge(null);
          setSecondsRemaining(0);
          setModalError(getZaloPersonalErrorMessage(caughtError));
          setModalState("error");
        }
      } finally {
        if (mutationAbortRef.current === controller) {
          mutationAbortRef.current = null;
          setPendingAction(null);
        }
      }
    },
    [discardPendingAccount, stopPolling],
  );

  const addAccount = useCallback(
    () => requestChallenge(undefined),
    [requestChallenge],
  );
  const retryQr = useCallback(
    () => requestChallenge(challenge?.accountId),
    [challenge?.accountId, requestChallenge],
  );

  useEffect(() => {
    if (!isModalOpen || !challenge) return;

    const controller = new AbortController();
    pollAbortRef.current = controller;
    let timeout: number | undefined;

    const poll = async () => {
      try {
        const account = await getZaloPersonalAccount(
          challenge.accountId,
          controller.signal,
        );
        if (controller.signal.aborted) return;

        if (account.connected) {
          closeModalState();
          setToast({
            message: t("connectedSuccess", {
              name: account.displayName ?? t("defaultNickName"),
            }),
            tone: "success",
          });
          void loadAccounts();
          return;
        }

        if (account.status === "expired") {
          setChallenge(null);
          setSecondsRemaining(0);
          setModalState("expired");
          return;
        }

        if (account.status === "error" || account.status === "disconnected") {
          setChallenge(null);
          setSecondsRemaining(0);
          setModalError(t("connectError"));
          setModalState("error");
          return;
        }

        setModalState(
          account.status === "connecting" || account.status === "reconnecting"
            ? "confirming"
            : "waiting",
        );
        timeout = window.setTimeout(poll, POLL_INTERVAL_MS);
      } catch (caughtError) {
        if (isAbortError(caughtError)) return;
        setChallenge(null);
        setSecondsRemaining(0);
        setModalError(getZaloPersonalErrorMessage(caughtError));
        setModalState("error");
      }
    };

    timeout = window.setTimeout(poll, POLL_INTERVAL_MS);
    return () => {
      if (timeout !== undefined) window.clearTimeout(timeout);
      controller.abort();
      if (pollAbortRef.current === controller) pollAbortRef.current = null;
    };
  }, [challenge, closeModalState, isModalOpen, loadAccounts, t]);

  useEffect(() => {
    if (!isModalOpen || !challenge) return;

    const updateCountdown = () => {
      const remaining = getRemainingSeconds(challenge.expiresAt);
      setSecondsRemaining(remaining);
      if (remaining === 0) {
        stopPolling();
        setChallenge(null);
        setModalState("expired");
      }
    };

    updateCountdown();
    const interval = window.setInterval(updateCountdown, 1_000);
    return () => window.clearInterval(interval);
  }, [challenge, isModalOpen, stopPolling]);

  const closeModal = useCallback(() => {
    const abandonedAccountId =
      modalState === "waiting" ||
      modalState === "confirming" ||
      modalState === "expired"
        ? challenge?.accountId
        : undefined;

    closeModalState();
    if (abandonedAccountId && !mutationAbortRef.current) {
      discardPendingAccount(abandonedAccountId);
    } else {
      void loadAccounts();
    }
  }, [
    challenge?.accountId,
    closeModalState,
    discardPendingAccount,
    loadAccounts,
    modalState,
  ]);

  const disconnectAccount = useCallback(
    async (accountId: string) => {
      if (disconnectingId) return;

      setDisconnectingId(accountId);
      setError(null);
      const controller = new AbortController();

      try {
        await disconnectZaloPersonalAccount(accountId, controller.signal);
        setAccounts((previous) =>
          previous.filter((account) => account.accountId !== accountId),
        );
        setToast({ message: t("disconnectedSuccess"), tone: "success" });
      } catch (caughtError) {
        if (isAbortError(caughtError)) return;
        setError(getZaloPersonalErrorMessage(caughtError));
      } finally {
        setDisconnectingId(null);
      }
    },
    [disconnectingId, t],
  );

  const reconnectAccount = useCallback(
    async (accountId: string) => {
      if (reconnectingId) return;

      setReconnectingId(accountId);
      setError(null);
      const controller = new AbortController();

      try {
        const account = await reconnectZaloPersonalAccount(
          accountId,
          controller.signal,
        );
        setAccounts((previous) =>
          previous.map((existing) =>
            existing.accountId === accountId ? account : existing,
          ),
        );
        setToast(
          account.connected
            ? {
                message: t("reconnectedSuccess", { name: account.displayName ?? t("defaultNickName") }),
                tone: "success",
              }
            : { message: t("reconnectFailed"), tone: "error" },
        );
      } catch (caughtError) {
        if (isAbortError(caughtError)) return;
        setError(getZaloPersonalErrorMessage(caughtError));
      } finally {
        setReconnectingId(null);
      }
    },
    [reconnectingId, t],
  );

  const refreshAccount = useCallback(
    async (accountId: string) => {
      if (refreshingId) return;

      setRefreshingId(accountId);
      setError(null);
      const controller = new AbortController();

      try {
        const account = await refreshZaloPersonalAccount(
          accountId,
          controller.signal,
        );
        setAccounts((previous) =>
          previous.map((existing) =>
            existing.accountId === accountId ? account : existing,
          ),
        );
        setToast({
          message: t("refreshedSuccess", { name: account.displayName ?? t("defaultNickName") }),
          tone: "success",
        });
      } catch (caughtError) {
        if (isAbortError(caughtError)) return;
        setError(getZaloPersonalErrorMessage(caughtError));
      } finally {
        setRefreshingId(null);
      }
    },
    [refreshingId, t],
  );

  return {
    accounts,
    limit,
    error,
    pendingAction,
    disconnectingId,
    reconnectingId,
    refreshingId,
    canAddAccount:
      accounts.filter((account) => account.connected).length < limit,
    addAccount,
    disconnectAccount,
    reconnectAccount,
    refreshAccount,
    retry: loadAccounts,
    qrModal: {
      isOpen: isModalOpen,
      state: modalState,
      challenge,
      secondsRemaining,
      error: modalError,
      close: closeModal,
      retry: retryQr,
    },
    toast,
  };
}
