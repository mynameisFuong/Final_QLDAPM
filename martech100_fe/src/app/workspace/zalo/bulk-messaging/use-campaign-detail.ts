"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useUrlFilterState, positiveNumberFilterCodec } from "@/lib/use-url-filter-state";
import { consumeEventStream } from "@/lib/sse-client";
import {
  getBulkCampaign,
  getBulkRecipients,
  updateBulkCampaign,
  ZALO_BULK_PATH,
  type BulkAction,
  type BulkCampaign,
  type BulkRecipient,
} from "@/services/zaloBulkMessaging";
import { errorMessage, isAuthFailure, isSettled } from "./bulk-utils";
import {
  activityOf,
  asEventData,
  compareEventIds,
  isTerminalEvent,
  needsReconcile,
  normalizeEventId,
  patchRecipients,
  sameRecipients,
  type Activity,
  type CampaignEvent,
} from "./campaign-events";

export type SyncState = "connecting" | "live" | "reconnecting" | "idle";
export type EventListener = (event: CampaignEvent) => void;

type DetailOptions = {
  initial?: BulkCampaign;
  onStatusChange?: (campaign: BulkCampaign) => void;
  onUpdate?: (campaign: BulkCampaign) => void;
};

const RECONCILE_MS = 4_000;
const SETTLE_RECONCILE_MS = 300;
const POLL_INTERVAL_MS = 15_000;
const MAX_RECONNECT_DELAY_MS = 30_000;

export function useCampaignDetail(
  campaignId: string,
  { initial, onStatusChange, onUpdate }: DetailOptions = {},
) {
  const [campaign, setCampaign] = useState<BulkCampaign | null>(
    initial ?? null,
  );
  const [recipients, setRecipients] = useState<BulkRecipient[]>([]);
  const [page, setPage] = useUrlFilterState("recipientPage", 1, positiveNumberFilterCodec);
  const [total, setTotal] = useState(0);
  const [resultsLoading, setResultsLoading] = useState(true);
  const [resultsError, setResultsError] = useState<string | null>(null);
  const [sync, setSync] = useState<SyncState>("connecting");
  const [activity, setActivity] = useState<Activity | null>(null);
  const [revision, setRevision] = useState(0);
  const [recipientVersion, setRecipientVersion] = useState(0);
  const [previewVersion, setPreviewVersion] = useState(0);
  const latest = useRef<BulkCampaign | null>(initial ?? null);
  const rows = useRef<BulkRecipient[]>([]);
  const counted = useRef(new Set<string>());
  const listeners = useRef(new Set<EventListener>());
  const statusListener = useRef(onStatusChange);
  const updateListener = useRef(onUpdate);
  const reconcileTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const reconcileAt = useRef(0);
  const reconcileMessages = useRef(false);

  useEffect(() => {
    statusListener.current = onStatusChange;
    updateListener.current = onUpdate;
  });

  const commitRows = useCallback((next: BulkRecipient[]) => {
    rows.current = next;
    setRecipients(next);
  }, []);

  const reconcile = useCallback((delay: number, messages = false) => {
    reconcileMessages.current ||= messages;
    const due = Date.now() + delay;
    if (reconcileTimer.current && due >= reconcileAt.current) return;
    clearTimeout(reconcileTimer.current);
    reconcileAt.current = due;
    reconcileTimer.current = setTimeout(() => {
      reconcileTimer.current = undefined;
      const withMessages = reconcileMessages.current;
      reconcileMessages.current = false;
      setRecipientVersion((value) => value + 1);
      if (withMessages) setPreviewVersion((value) => value + 1);
    }, delay);
  }, []);

  useEffect(() => () => clearTimeout(reconcileTimer.current), []);

  const subscribe = useCallback((listener: EventListener) => {
    listeners.current.add(listener);
    return () => {
      listeners.current.delete(listener);
    };
  }, []);

  const apply = useCallback(
    (next: BulkCampaign) => {
      if (next.id !== campaignId) return false;
      const previous = latest.current;
      if (previous && previous.revision > next.revision) return false;
      if (
        previous &&
        previous.revision === next.revision &&
        previous.lastEventId === next.lastEventId
      )
        return false;
      const value = previous
        ? { ...next, messageOrder: previous.messageOrder }
        : next;
      latest.current = value;
      setCampaign(value);
      if (previous?.status !== value.status) statusListener.current?.(value);
      updateListener.current?.(value);
      return true;
    },
    [campaignId],
  );

  useEffect(() => {
    const controller = new AbortController();
    let stream: AbortController | undefined;
    let reconnect: ReturnType<typeof setTimeout> | undefined;
    let cursor: string | undefined;
    let connected = false;
    let opened = false;
    let refreshing = false;
    let finalized = false;
    let failures = 0;
    let stopped = false;

    const settled = () => !!latest.current && isSettled(latest.current);

    const accept = (next: BulkCampaign) => {
      apply(next);
      if (settled() && !finalized) {
        finalized = true;
        stream?.abort();
        clearTimeout(reconnect);
        clearInterval(poll);
        setSync("idle");
        setActivity(null);
        reconcile(SETTLE_RECONCILE_MS, true);
      }
    };

    const handleEvent = (event: CampaignEvent) => {
      const next = patchRecipients(rows.current, event, counted.current);
      if (next) commitRows(next);
      const current = activityOf(event);
      if (current !== undefined) setActivity(current);
      listeners.current.forEach((listener) => listener(event));
      if (isTerminalEvent(event)) reconcile(SETTLE_RECONCILE_MS, true);
      else if (needsReconcile(event)) reconcile(RECONCILE_MS);
    };

    async function refresh(followUp = true) {
      if (refreshing || stopped || controller.signal.aborted || document.hidden)
        return;
      refreshing = true;
      try {
        const next = await getBulkCampaign(campaignId, controller.signal);
        if (controller.signal.aborted) return;
        accept(next);
        setResultsError(null);
        if (followUp) reconcile(1_000);
      } catch (caught) {
        if (!controller.signal.aborted) {
          setResultsError(errorMessage(caught));
          if (isAuthFailure(caught)) {
            stopped = true;
            stream?.abort();
          }
        }
      } finally {
        refreshing = false;
      }
    }

    async function connect() {
      if (
        stopped ||
        stream ||
        controller.signal.aborted ||
        document.hidden ||
        settled()
      )
        return;
      const connection = new AbortController();
      stream = connection;
      setSync(failures ? "reconnecting" : "connecting");
      try {
        await consumeEventStream(
          `${ZALO_BULK_PATH}/${campaignId}/events${cursor ? `?after=${cursor}` : ""}`,
          {
            signal: AbortSignal.any([controller.signal, connection.signal]),
            onOpen: () => {
              connected = true;
              setSync("live");
              if (opened) reconcile(SETTLE_RECONCILE_MS, true);
              opened = true;
            },
            onEvent: (event) => {
              failures = 0;
              if (event.type === "heartbeat") return;
              if (event.type === "snapshot") {
                const next = event.data as BulkCampaign;
                if (
                  next?.id !== campaignId ||
                  !Number.isInteger(next.revision)
                )
                  return;
                accept(next);
                cursor ??= normalizeEventId(next.lastEventId) ?? undefined;
                return;
              }
              const id = normalizeEventId(event.id);
              if (id) {
                if (cursor && compareEventIds(id, cursor) <= 0) return;
                cursor = id;
              }
              handleEvent({ type: event.type, data: asEventData(event.data) });
            },
          },
        );
      } catch (caught) {
        if (
          !controller.signal.aborted &&
          !connection.signal.aborted &&
          isAuthFailure(caught)
        ) {
          stopped = true;
          setResultsError(errorMessage(caught));
        }
      } finally {
        connected = false;
        if (stream === connection) stream = undefined;
      }
      if (controller.signal.aborted || document.hidden || settled() || stopped)
        return;
      setSync("reconnecting");
      reconnect = setTimeout(
        () => {
          reconnect = undefined;
          void connect();
        },
        Math.min(MAX_RECONNECT_DELAY_MS, 1500 * 2 ** Math.min(failures++, 4)) +
          Math.random() * 500,
      );
    }

    const onVisibility = () => {
      clearTimeout(reconnect);
      reconnect = undefined;
      if (document.hidden) {
        stream?.abort();
        setSync("idle");
      } else {
        void refresh();
        void connect();
      }
    };

    void refresh(false);
    void connect();
    const poll = setInterval(() => {
      if (!connected && !settled()) void refresh();
    }, POLL_INTERVAL_MS);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("online", onVisibility);
    return () => {
      controller.abort();
      stream?.abort();
      clearTimeout(reconnect);
      clearInterval(poll);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("online", onVisibility);
    };
  }, [campaignId, revision, apply, commitRows, reconcile]);

  useEffect(() => {
    const controller = new AbortController();
    void getBulkRecipients(campaignId, page, controller.signal)
      .then((listed) => {
        if (controller.signal.aborted) return;
        counted.current.clear();
        if (!sameRecipients(rows.current, listed.items))
          commitRows(listed.items);
        setTotal(listed.total);
        setResultsLoading(false);
        setResultsError(null);
      })
      .catch((caught) => {
        if (!controller.signal.aborted) {
          setResultsError(errorMessage(caught));
          setResultsLoading(false);
        }
      });
    return () => controller.abort();
  }, [campaignId, page, recipientVersion, commitRows]);

  const changePage = useCallback(
    (next: number) => {
      if (next === page) return;
      setResultsLoading(true);
      commitRows([]);
      setPage(next);
    },
    [page, commitRows],
  );

  const refreshRecipients = useCallback(
    () => reconcile(SETTLE_RECONCILE_MS, true),
    [reconcile],
  );

  const reload = useCallback(() => setRevision((value) => value + 1), []);

  const retry = useCallback(() => {
    setResultsError(null);
    setResultsLoading(true);
    setRevision((value) => value + 1);
    setRecipientVersion((value) => value + 1);
  }, []);

  return {
    campaign,
    apply,
    recipients,
    page,
    setPage: changePage,
    total,
    resultsLoading,
    resultsError,
    previewVersion,
    sync,
    activity,
    subscribe,
    retry,
    reload,
    refreshRecipients,
  };
}

export type CampaignDetailState = ReturnType<typeof useCampaignDetail>;

export function useCampaignControls({
  campaign,
  apply,
  refreshRecipients,
  reload,
}: Pick<
  CampaignDetailState,
  "campaign" | "apply" | "refreshRecipients" | "reload"
>) {
  const [busy, setBusy] = useState<BulkAction | null>(null);
  const [error, setError] = useState<string | null>(null);
  const request = useRef<AbortController | null>(null);

  useEffect(() => () => request.current?.abort(), []);

  const run = useCallback(
    async (action: BulkAction) => {
      if (
        !campaign ||
        (request.current && !["pause", "cancel"].includes(action))
      )
        return;
      request.current?.abort();
      const controller = new AbortController();
      request.current = controller;
      setBusy(action);
      setError(null);
      try {
        const next = await updateBulkCampaign(
          campaign.id,
          action,
          controller.signal,
        );
        if (controller.signal.aborted) return;
        apply(next);
        refreshRecipients();
      } catch (caught) {
        if (!controller.signal.aborted) {
          setError(errorMessage(caught));
          reload();
        }
      } finally {
        if (request.current === controller) {
          request.current = null;
          setBusy(null);
        }
      }
    },
    [campaign, apply, refreshRecipients, reload],
  );

  return { busy, error, run };
}
