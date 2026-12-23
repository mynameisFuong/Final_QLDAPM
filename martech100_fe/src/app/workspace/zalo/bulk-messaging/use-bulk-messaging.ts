"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  importBulkCampaign,
  listBulkCampaigns,
  updateBulkCampaign,
  type BulkCampaign,
  type ImportResult,
} from "@/services/zaloBulkMessaging";
import { ACTIVE_STATUSES, RETIRED_STATUSES } from "./bulk-history-model";
import { errorMessage } from "./bulk-utils";
import { useBulkAccounts } from "./use-bulk-accounts";

export type CreateInput = {
  file: File;
  name: string;
  intervalMs: number;
  accountIds: string[];
};

export type Notice = { message: string; showHistory?: boolean };

export function importNotice({ campaign, deduplicated, skipped, images }: ImportResult) {
  if (deduplicated)
    return "Đã mở chiến dịch có nội dung trùng khớp. Kiểm tra trạng thái trước khi thao tác.";
  const parts = [`${campaign.total.toLocaleString("vi-VN")} khách`];
  if (images?.references)
    parts.push(`${images.references.toLocaleString("vi-VN")} ảnh (${images.unique.toLocaleString("vi-VN")} ảnh khác nhau)`);
  if (skipped?.count)
    parts.push(`bỏ qua ${skipped.count.toLocaleString("vi-VN")} dòng (${skipped.duplicates} trùng, ${skipped.invalid} SĐT sai)`);
  return `Đã nhập Excel: ${parts.join(" · ")}. Xem trước nội dung rồi bấm Gửi chiến dịch khi sẵn sàng.`;
}

export function useBulkMessaging() {
  const accounts = useBulkAccounts();
  const [active, setActive] = useState<BulkCampaign | null>(null);
  const [formKey, setFormKey] = useState(0);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [unfinished, setUnfinished] = useState(0);
  const [refresh, setRefresh] = useState(0);
  const retired = useRef(new Set<string>());
  const lifetime = useRef<AbortController | null>(null);
  const importRequest = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    return () => controller.abort();
  }, []);

  const activeId = active?.id;

  useEffect(() => {
    const controller = new AbortController();
    listBulkCampaigns(1, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        setUnfinished(
          result.items.filter(
            (item) =>
              ACTIVE_STATUSES.includes(item.status) &&
              !retired.current.has(item.id),
          ).length,
        );
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [activeId, formKey, refresh]);

  const reloadAccounts = accounts.reload;

  const retire = useCallback(
    (campaign: BulkCampaign, message: string) => {
      retired.current.add(campaign.id);
      setActive(null);
      setFormKey((value) => value + 1);
      setError(null);
      setNotice({ message, showHistory: true });
      setRefresh((value) => value + 1);
      void reloadAccounts();
    },
    [reloadAccounts],
  );

  const createCampaign = useCallback(
    async (input: CreateInput) => {
      if (importRequest.current || !input.accountIds.length) return;
      importRequest.current = true;
      const signal = lifetime.current?.signal;
      setImporting(true);
      setError(null);
      setNotice(null);
      try {
        const form = new FormData();
        form.set("file", input.file);
        form.set("requestId", crypto.randomUUID());
        form.set("accountIds", JSON.stringify(input.accountIds));
        form.set("name", input.name.trim());
        form.set("intervalMs", String(input.intervalMs));
        const result = await importBulkCampaign(form, signal, accounts.orgId);
        if (signal?.aborted) return;
        if (RETIRED_STATUSES.includes(result.campaign.status)) {
          retire(
            result.campaign,
            result.deduplicated
              ? `Chiến dịch “${result.campaign.name}” có nội dung trùng khớp đã kết thúc; xem kết quả trong Lịch sử.`
              : `Excel không có nội dung gửi nên chiến dịch “${result.campaign.name}” được lưu thẳng vào Lịch sử.`,
          );
          return;
        }
        setActive(result.campaign);
        setNotice({ message: importNotice(result) });
      } catch (caught) {
        if (!signal?.aborted) setError(errorMessage(caught));
      } finally {
        importRequest.current = false;
        if (!signal?.aborted) setImporting(false);
      }
    },
    [retire, accounts.orgId],
  );

  const cancelActive = useCallback(() => {
    if (!active) return;
    const { id, name } = active;
    retire(active, `Đã hủy chiến dịch “${name}”.`);
    updateBulkCampaign(id, "cancel")
      .catch((caught) => {
        retired.current.delete(id);
        setNotice(null);
        setError(
          `Không thể hủy chiến dịch “${name}”: ${errorMessage(caught)} Mở Lịch sử để thử lại.`,
        );
      })
      .finally(() => {
        setRefresh((value) => value + 1);
        void reloadAccounts();
      });
  }, [active, reloadAccounts, retire]);

  const handleStatusChange = useCallback(
    (campaign: BulkCampaign) => {
      if (campaign.id !== activeId || !RETIRED_STATUSES.includes(campaign.status))
        return;
      retire(
        campaign,
        campaign.status === "COMPLETED"
          ? `Chiến dịch “${campaign.name}” đã hoàn tất: ${campaign.counts.SUCCESS ?? 0}/${campaign.total} khách thành công.`
          : `Chiến dịch “${campaign.name}” đã được hủy.`,
      );
    },
    [activeId, retire],
  );

  return {
    accounts,
    active,
    formKey,
    importing,
    error,
    notice,
    unfinished,
    createCampaign,
    cancelActive,
    handleStatusChange,
  };
}
