"use client";

import { useTranslations } from "next-intl";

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
  groupName,
  isGroup,
  connected,
  onClose,
  onChanged,
  onLeftGroup,
  onOpen,
  onSearch,
  initialTab = "home",
}: {
  conversationId: string;
  accountId: string;
  groupName?: string;
  isGroup: boolean;
  connected: boolean;
  onClose: () => void;
  onChanged: () => void;
  onLeftGroup?: (conversationId: string, groupName: string) => void;
  onOpen: (conversationId: string, messageId?: string | null) => void;
  onSearch: () => void;
  initialTab?: Tab;
}) {
  const tz = useTranslations("inbox.zaloTools");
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
    { id: "search", label: tz("search"), enabled: true },
    {
      id: "preferences",
      label: tz("personalPreferences"),
      enabled: Boolean(cap?.phaseC1?.preferences?.supported),
    },
    {
      id: "voice",
      label: tz("voiceMessages"),
      enabled: connected && Boolean(cap?.features?.voice?.supported),
    },
    {
      id: "group",
      label: tz("groupAdministration"),
      enabled:
        connected &&
        isGroup &&
        Boolean(cap?.features?.groupManagement?.supported),
    },
    {
      id: "polls",
      label: tz("polls"),
      enabled: connected && isGroup && Boolean(cap?.phaseC2?.polls?.supported),
    },
    {
      id: "reminders",
      label: tz("reminders"),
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
      ? tz("manageConversation")
      : (tabs.find((item) => item.id === tab)?.label ?? tz("conversations"));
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
          <p className="text-sm text-amber-200">{tz("theAccountIsOfflineYouCanStillSearch")}</p>
        )}
        {tab === "home" && (
          <nav className={styles.menu} aria-label={tz("conversationFeatures")}>
            <button type="button" onClick={onSearch}>
              <Search size={20} />
              <span className="flex-1">
                <strong>{tz("findMessages")}</strong>
                <small>{tz("bySenderAndDate")}</small>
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
                        ? tz("searchAcrossZalo")
                        : item.label}
                    </strong>
                    <small>
                      {item.enabled
                        ? item.id === "search"
                          ? tz("syncedContactsGroupsAndContent")
                          : tz("dataFromYourZaloAccount")
                        : tz("unavailableInThisConversation")}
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
                ? tz("checkingAvailability")
                : capabilities.error
                  ? tz("couldNotCheckAvailabilityReopenTheToolLater")
                  : !connected
                    ? tz("reconnectTheAccountToUseThisFeature")
                    : (tab === "group" || tab === "polls") && !isGroup
                      ? tz("thisFeatureIsAvailableInGroupChatsOnly")
                      : tz("theServerDoesNotYetSupportThisFeature")}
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
              groupName={groupName}
              onChanged={onChanged}
              onLeftGroup={onLeftGroup}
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
