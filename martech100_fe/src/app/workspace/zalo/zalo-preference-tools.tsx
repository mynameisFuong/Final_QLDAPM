"use client";

import { useTranslations } from "next-intl";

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
  const tz = useTranslations("inbox.zaloTools");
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
      <p className="text-sm">{tz("personalPreferencesApplyInMartech100SelectTheOption")}</p>
      {nativeSupported && (
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={native}
            disabled={action.pending}
            onChange={(event) => setNative(event.target.checked)}
          />{" "}{tz("syncMuteAndPinChangesToZalo")}</label>
      )}
      {resource.data && (
        <fieldset className="grid gap-3" disabled={action.pending}>
          <ToolField label={tz("muteDuration")}>
            <select
              className={toolInput}
              value={duration}
              onChange={(event) => setDuration(Number(event.target.value))}
            >
              <option value={3600}>{tz("1Hour")}</option>
              <option value={28800}>{tz("8Hours")}</option>
              <option value={86400}>{tz("1Day")}</option>
              <option value={0}>{tz("untilUnmuted")}</option>
            </select>
          </ToolField>
          <p className="text-sm">
            {resource.data.muted
              ? resource.data.muteUntil ? tz("mutedUntil", { time: new Date(resource.data.muteUntil).toLocaleString() }) : tz("muted", { value1: "" })
              : tz("notificationsOn")}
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
            {resource.data.muted ? tz("unmute") : tz("muteNotifications")}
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
            {resource.data.pinned ? tz("unpinConversation") : tz("pinConversation")}
          </button>
          <button
            type="button"
            className={toolButton}
            onClick={() => void change({ unread: !resource.data!.unread })}
          >
            {resource.data.unread ? tz("markAsRead") : tz("markAsUnread")}
          </button>
        </fieldset>
      )}
      <button
        type="button"
        className={toolButton}
        disabled={resource.loading || action.pending}
        onClick={resource.refresh}
      >{tz("reloadPreferences")}</button>
    </div>
  );
}
