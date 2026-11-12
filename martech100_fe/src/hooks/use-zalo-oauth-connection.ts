"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  disconnectZaloOAuth,
  getZaloOAuthConnection,
  getZaloPersonalErrorMessage,
  startZaloOAuth,
  type ZaloOAuthConnection,
} from "@/services/integrations";

type PendingAction = "loading" | "connecting" | "disconnecting" | null;

function isAbortError(error: unknown) {
  return error instanceof DOMException && error.name === "AbortError";
}

/**
 * The official Zalo Social API connection (OAuth v4 + PKCE).
 *
 * Unlike the unofficial connector there is no QR polling: the browser leaves
 * for Zalo's consent page and comes back to this page with a result query
 * param, which `/integrations` reads.
 */
export function useZaloOAuthConnection() {
  const [connection, setConnection] = useState<ZaloOAuthConnection | null>(
    null,
  );
  const [pendingAction, setPendingAction] = useState<PendingAction>("loading");
  const [error, setError] = useState<string | null>(null);

  const mutationAbortRef = useRef<AbortController | null>(null);

  const loadConnection = useCallback(async (signal?: AbortSignal) => {
    setPendingAction("loading");
    setError(null);

    try {
      const next = await getZaloOAuthConnection(signal);
      if (!signal?.aborted) setConnection(next);
    } catch (caughtError) {
      if (isAbortError(caughtError)) return;
      setConnection(null);
      setError(getZaloPersonalErrorMessage(caughtError));
    } finally {
      if (!signal?.aborted) setPendingAction(null);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load backend connection state after mount
    void loadConnection(controller.signal);
    return () => controller.abort();
  }, [loadConnection]);

  useEffect(() => {
    return () => mutationAbortRef.current?.abort();
  }, []);

  const connect = useCallback(async () => {
    if (mutationAbortRef.current) return;

    const controller = new AbortController();
    mutationAbortRef.current = controller;
    setPendingAction("connecting");
    setError(null);

    try {
      const { authorizationUrl } = await startZaloOAuth(controller.signal);
      // Leaves the app for Zalo's consent screen; the backend callback sends
      // the browser back to /integrations with a result param.
      window.location.href = authorizationUrl;
    } catch (caughtError) {
      if (isAbortError(caughtError)) return;
      setError(getZaloPersonalErrorMessage(caughtError));
      mutationAbortRef.current = null;
      setPendingAction(null);
    }
  }, []);

  const disconnect = useCallback(async () => {
    if (mutationAbortRef.current) return;

    const controller = new AbortController();
    mutationAbortRef.current = controller;
    setPendingAction("disconnecting");
    setError(null);

    try {
      await disconnectZaloOAuth(controller.signal);
      setConnection((previous) =>
        previous ? { ...previous, connected: false } : previous,
      );
    } catch (caughtError) {
      if (isAbortError(caughtError)) return;
      setError(getZaloPersonalErrorMessage(caughtError));
    } finally {
      if (mutationAbortRef.current === controller) {
        mutationAbortRef.current = null;
        setPendingAction(null);
      }
    }
  }, []);

  return {
    connection,
    error,
    pendingAction,
    connect,
    disconnect,
    retry: loadConnection,
  };
}
