"use client";

import { useState } from "react";
import { ZaloContextPanel } from "./zalo-context-panel";
import {
  Search,
  Settings2,
  Mic,
  Users,
  ListChecks,
  CalendarClock,
  ChevronRight,
} from "lucide-react";
import styles from "./zalo-context-panel.module.css";
import { ZaloGroupTools, type ToolGroup } from "./zalo-group-tools";
import { ZaloPollTools, ZaloReminderTools } from "./zalo-collaboration-tools";
import { ZaloPreferenceTools } from "./zalo-preference-tools";
import { ZaloVoiceTools } from "./zalo-voice-tools";
import { ZaloSearchTools } from "./zalo-search-tools";
import { useToolResource } from "./zalo-tools-api";
import { ToolFeedback } from "./zalo-tools-ui";

type Capability = { supported: boolean };
type Capabilities = {
  features?: { voice?: Capability; groupManagement?: Capability };
  phaseC1?: { preferences?: Capability; nativeMutePin?: Capability };
  phaseC2?: { polls?: Capability; reminders?: Capability };
};
export type ZaloToolTab =
  "search" | "preferences" | "voice" | "group" | "polls" | "reminders";
type Tab = ZaloToolTab | "home";

/** Only mounted on demand, isolated from the existing message/composer state. */
export default function ZaloConversationTools({
  conversationId,
  accountId,
  isGroup,
  connected,
  onClose,
  onChanged,
  onOpen,
  onSearch,
  initialTab = "home",
}: {
  conversationId: string;
  accountId: string;
  isGroup: boolean;
  connected: boolean;
  onClose: () => void;
  onChanged: () => void;
  onOpen: (conversationId: string, messageId?: string | null) => void;
  onSearch: () => void;
  initialTab?: Tab;
}) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const capabilities = useToolResource<Capabilities>(
    "inbox/zalo/capabilities",
  );
  const cap = capabilities.data;
  const collaborationAvailable =
    connected &&
    (tab === "polls"
      ? Boolean(cap?.phaseC2?.polls?.supported) && isGroup
      : tab === "reminders" && Boolean(cap?.phaseC2?.reminders?.supported));
  const account = useToolResource<{ externalUserId?: string | null }>(
    collaborationAvailable
      ? `/api/v1/integrations/zalo-personal/accounts/${accountId}`
      : null,
  );
  const group = useToolResource<ToolGroup>(
    collaborationAvailable && isGroup ? `groups/${conversationId}` : null,
  );
  const tabs: { id: Tab; label: string; enabled: boolean }[] = [
    { id: "search", label: "Tìm kiếm", enabled: true },
    {
      id: "preferences",
      label: "Cài đặt riêng",
      enabled: Boolean(cap?.phaseC1?.preferences?.supported),
    },
    {
      id: "voice",
      label: "Tin nhắn thoại",
      enabled: connected && Boolean(cap?.features?.voice?.supported),
    },
    {
      id: "group",
      label: "Quản trị nhóm",
      enabled:
        connected &&
        isGroup &&
        Boolean(cap?.features?.groupManagement?.supported),
    },
    {
      id: "polls",
      label: "Bình chọn",
      enabled: connected && isGroup && Boolean(cap?.phaseC2?.polls?.supported),
    },
    {
      id: "reminders",
      label: "Nhắc hẹn",
      enabled: connected && Boolean(cap?.phaseC2?.reminders?.supported),
    },
  ];
  const available = tabs.find((item) => item.id === tab)?.enabled ?? false;
  const icons = {
    search: Search,
    preferences: Settings2,
    voice: Mic,
    group: Users,
    polls: ListChecks,
    reminders: CalendarClock,
  };
  const title =
    tab === "home"
      ? "Quản lý hội thoại"
      : (tabs.find((item) => item.id === tab)?.label ?? "Hội thoại");
  return (
    <ZaloContextPanel
      title={title}
      onClose={onClose}
      onBack={tab === "home" ? undefined : () => setTab("home")}
    >
      <div className={styles.content}>
        <ToolFeedback
          loading={capabilities.loading}
          error={capabilities.error}
        />
        {!connected && (
          <p className="text-sm text-amber-200">
            Tài khoản đang ngoại tuyến. Bạn vẫn có thể tìm dữ liệu đã đồng bộ và
            chỉnh cài đặt riêng.
          </p>
        )}
        {tab === "home" && (
          <nav className={styles.menu} aria-label="Chức năng hội thoại">
            <button type="button" onClick={onSearch}>
              <Search size={20} />
              <span className="flex-1">
                <strong>Tìm tin nhắn</strong>
                <small>Theo người gửi và ngày gửi</small>
              </span>
              <ChevronRight size={16} />
            </button>
            {tabs.map((item) => {
              const Icon = icons[item.id as ZaloToolTab];
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                >
                  <Icon size={20} />
                  <span className="flex-1">
                    <strong>
                      {item.id === "search"
                        ? "Tìm kiếm toàn bộ Zalo"
                        : item.label}
                    </strong>
                    <small>
                      {item.enabled
                        ? item.id === "search"
                          ? "Danh bạ, nhóm, nội dung đã đồng bộ"
                          : "Dữ liệu từ tài khoản Zalo của bạn"
                        : "Chưa khả dụng trong hội thoại này"}
                    </small>
                  </span>
                  <ChevronRight size={16} />
                </button>
              );
            })}
          </nav>
        )}
        <section aria-label={title}>
          {tab !== "home" && !available && (
            <p role="status" className="text-sm text-slate-400">
              {capabilities.loading
                ? "Đang kiểm tra khả năng hỗ trợ…"
                : capabilities.error
                  ? "Chưa kiểm tra được API. Vui lòng mở lại công cụ sau."
                  : !connected
                    ? "Tài khoản đang ngoại tuyến. Kết nối lại để sử dụng chức năng này."
                    : (tab === "group" || tab === "polls") && !isGroup
                      ? "Chức năng này chỉ hỗ trợ hội thoại nhóm."
                      : "Chưa hỗ trợ: backend chưa công bố API khả dụng cho chức năng này."}
            </p>
          )}
          {tab === "search" && (
            <ZaloSearchTools accountId={accountId} onOpen={onOpen} />
          )}
          {tab === "preferences" && available && (
            <ZaloPreferenceTools
              conversationId={conversationId}
              nativeSupported={
                connected && Boolean(cap?.phaseC1?.nativeMutePin?.supported)
              }
              onChanged={onChanged}
            />
          )}
          {tab === "voice" && available && (
            <ZaloVoiceTools
              conversationId={conversationId}
              onSent={onChanged}
            />
          )}
          {tab === "group" && available && (
            <ZaloGroupTools
              conversationId={conversationId}
              onChanged={onChanged}
            />
          )}
          {(tab === "polls" || tab === "reminders") && (
            <ToolFeedback loading={account.loading} error={account.error} />
          )}
          {tab === "polls" && available && (
            <ZaloPollTools
              conversationId={conversationId}
              ownUserId={account.data?.externalUserId}
              canManage={Boolean(
                group.data?.permissions.verified &&
                group.data.permissions.canManage,
              )}
            />
          )}
          {tab === "reminders" && available && (
            <ZaloReminderTools
              conversationId={conversationId}
              ownUserId={account.data?.externalUserId}
              canManage={Boolean(
                group.data?.permissions.verified &&
                group.data.permissions.canManage,
              )}
            />
          )}
        </section>
      </div>
    </ZaloContextPanel>
  );
}
