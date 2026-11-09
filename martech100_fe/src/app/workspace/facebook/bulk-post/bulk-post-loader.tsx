"use client";

import { useEffect, useState } from "react";
import { getAvailablePages, type AvailablePage } from "@/services/pageAccessService";
import { ApiError } from "@/lib/api-client";
import { BulkPostComposer } from "./bulk-post-composer";

export function BulkPostLoader() {
  const [pages, setPages] = useState<AvailablePage[]>([]);
  const [loadError, setLoadError] = useState<string | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    getAvailablePages()
      .then((loaded) => {
        if (!cancelled) setPages(loaded);
      })
      .catch((error) => {
        if (!cancelled) {
          setLoadError(
            error instanceof ApiError || error instanceof Error
              ? error.message
              : "Không tải được danh sách Fanpage.",
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return <BulkPostComposer pages={pages} loadError={loadError} />;
}
