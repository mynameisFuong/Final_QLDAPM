import viCommon from "./vi/common.json";
import viSettings from "./vi/settings.json";
import viAuth from "./vi/auth.json";
import viLegal from "./vi/legal.json";
import viAccount from "./vi/account.json";
import viNotifications from "./vi/notifications.json";
import viAdminUsers from "./vi/adminUsers.json";
import viMiscPages from "./vi/miscPages.json";
import viChannels from "./vi/channels.json";
import viPosts from "./vi/posts.json";
import viPlatforms from "./vi/platforms.json";
import viWorkspaceFacebook from "./vi/workspace-facebook.json";
import viWorkspaceTiktok from "./vi/workspace-tiktok.json";
import viWorkspaceYoutube from "./vi/workspace-youtube.json";
import viWorkspaceZalo from "./vi/workspace-zalo.json";
import viWorkspaceZaloDashboard from "./vi/workspace-zalo-dashboard.json";
import viWorkspaceShared from "./vi/workspace-shared.json";
import viInbox from "./vi/inbox.json";
import viComponents from "./vi/components.json";
import viPageAccess from "./vi/pageAccess.json";

import enCommon from "./en/common.json";
import enSettings from "./en/settings.json";
import enAuth from "./en/auth.json";
import enLegal from "./en/legal.json";
import enAccount from "./en/account.json";
import enNotifications from "./en/notifications.json";
import enAdminUsers from "./en/adminUsers.json";
import enMiscPages from "./en/miscPages.json";
import enChannels from "./en/channels.json";
import enPosts from "./en/posts.json";
import enPlatforms from "./en/platforms.json";
import enWorkspaceFacebook from "./en/workspace-facebook.json";
import enWorkspaceTiktok from "./en/workspace-tiktok.json";
import enWorkspaceYoutube from "./en/workspace-youtube.json";
import enWorkspaceZalo from "./en/workspace-zalo.json";
import enWorkspaceZaloDashboard from "./en/workspace-zalo-dashboard.json";
import enWorkspaceShared from "./en/workspace-shared.json";
import enInbox from "./en/inbox.json";
import enComponents from "./en/components.json";
import enPageAccess from "./en/pageAccess.json";

import type { Locale } from "../locale-init";

/**
 * Each namespace lives in its own vi/en JSON pair so unrelated areas of the
 * app can be translated independently without touching a single giant file.
 * Add a new namespace here as new areas get translated.
 */
const messagesByLocale = {
  vi: {
    common: viCommon,
    settings: viSettings,
    auth: viAuth,
    legal: viLegal,
    account: viAccount,
    notifications: viNotifications,
    adminUsers: viAdminUsers,
    miscPages: viMiscPages,
    channels: viChannels,
    posts: viPosts,
    platforms: viPlatforms,
    workspaceFacebook: viWorkspaceFacebook,
    workspaceTiktok: viWorkspaceTiktok,
    workspaceYoutube: viWorkspaceYoutube,
    workspaceZalo: viWorkspaceZalo,
    workspaceZaloDashboard: viWorkspaceZaloDashboard,
    workspaceShared: viWorkspaceShared,
    inbox: viInbox,
    components: viComponents,
    pageAccess: viPageAccess,
  },
  en: {
    common: enCommon,
    settings: enSettings,
    auth: enAuth,
    legal: enLegal,
    account: enAccount,
    notifications: enNotifications,
    adminUsers: enAdminUsers,
    miscPages: enMiscPages,
    channels: enChannels,
    posts: enPosts,
    platforms: enPlatforms,
    workspaceFacebook: enWorkspaceFacebook,
    workspaceTiktok: enWorkspaceTiktok,
    workspaceYoutube: enWorkspaceYoutube,
    workspaceZalo: enWorkspaceZalo,
    workspaceZaloDashboard: enWorkspaceZaloDashboard,
    workspaceShared: enWorkspaceShared,
    inbox: enInbox,
    components: enComponents,
    pageAccess: enPageAccess,
  },
} satisfies Record<Locale, Record<string, unknown>>;

export function getMessages(locale: Locale) {
  return messagesByLocale[locale];
}

export type Messages = (typeof messagesByLocale)["vi"];
