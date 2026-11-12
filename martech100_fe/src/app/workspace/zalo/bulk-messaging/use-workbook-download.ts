"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { downloadBulkWorkbook } from "@/services/zaloBulkMessaging";
import { errorMessage } from "./bulk-utils";

export function useWorkbookDownload() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const active = useRef<AbortController | null>(null);

  useEffect(() => () => active.current?.abort(), []);

  const download = useCallback(async (path: string, filename: string) => {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setError(null);
    try {
      await downloadBulkWorkbook(path, filename, controller.signal);
    } catch (caught) {
      if (!controller.signal.aborted) setError(errorMessage(caught));
    } finally {
      active.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }, []);

  return { busy, error, download };
}
