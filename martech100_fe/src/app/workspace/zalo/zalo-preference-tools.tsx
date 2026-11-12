"use client";

import { useState } from "react";
import { useToolAction, useToolResource } from "./zalo-tools-api";
import {
  ToolFeedback,
  ToolField,
  toolButton,
  toolInput,
} from "./zalo-tools-ui";

type Preferences = {
  muted: boolean;
  pinned: boolean;
  unread: boolean;
  muteUntil: string | null;
};

export function ZaloPreferenceTools({
  conversationId,
  nativeSupported,
  onChanged,
}: {
  conversationId: string;
  nativeSupported: boolean;
  onChanged: () => void;
}) {
  const resource = useToolResource<Preferences>(
    `conversations/${conversationId}/preferences`,
  );
  const action = useToolAction(conversationId);
  const [duration, setDuration] = useState(3600);
  const [native, setNative] = useState(false);
  const change = async (body: Record<string, unknown>) => {
    if (
      await action.run(
        `conversations/${conversationId}/preferences`,
        body,
        "PATCH",
      )
    ) {
      resource.refresh();
      onChanged();
    }
  };
  return (
    <div className="grid gap-4">
      <ToolFeedback
        loading={resource.loading}
        error={resource.error}
        action={action}
      />
      <p className="text-sm">
        Cài đặt riêng cho bạn trong MARTECH100. Chỉ đồng bộ tắt thông báo/ghim
        lên Zalo khi bạn chọn bên dưới.
      </p>
      {nativeSupported && (
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={native}
            disabled={action.pending}
            onChange={(event) => setNative(event.target.checked)}
          />{" "}
          Đồng bộ thay đổi tắt thông báo/ghim lên Zalo
        </label>
      )}
      {resource.data && (
        <fieldset className="grid gap-3" disabled={action.pending}>
          <ToolField label="Thời gian tắt thông báo">
            <select
              className={toolInput}
              value={duration}
              onChange={(event) => setDuration(Number(event.target.value))}
            >
              <option value={3600}>1 giờ</option>
              <option value={28800}>8 giờ</option>
              <option value={86400}>1 ngày</option>
              <option value={0}>Đến khi bật lại</option>
            </select>
          </ToolField>
          <p className="text-sm">
            {resource.data.muted
              ? `Đang tắt thông báo${resource.data.muteUntil ? ` đến ${new Date(resource.data.muteUntil).toLocaleString("vi-VN")}` : ""}`
              : "Thông báo đang bật"}
          </p>
          <button
            type="button"
            className={toolButton}
            onClick={() =>
              void change({
                muted: !resource.data!.muted,
                syncToZalo: native,
                ...(!resource.data!.muted && duration
                  ? { durationSeconds: duration }
                  : {}),
              })
            }
          >
            {resource.data.muted ? "Bật lại thông báo" : "Tắt thông báo"}
          </button>
          <button
            type="button"
            className={toolButton}
            onClick={() =>
              void change({
                pinned: !resource.data!.pinned,
                syncToZalo: native,
              })
            }
          >
            {resource.data.pinned ? "Bỏ ghim hội thoại" : "Ghim hội thoại"}
          </button>
          <button
            type="button"
            className={toolButton}
            onClick={() => void change({ unread: !resource.data!.unread })}
          >
            {resource.data.unread ? "Đánh dấu đã đọc" : "Đánh dấu chưa đọc"}
          </button>
        </fieldset>
      )}
      <button
        type="button"
        className={toolButton}
        disabled={resource.loading || action.pending}
        onClick={resource.refresh}
      >
        Tải lại cài đặt
      </button>
    </div>
  );
}
