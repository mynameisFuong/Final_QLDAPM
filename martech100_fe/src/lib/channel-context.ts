// Per-tab routing hint only. Nest checks the signed-in actor and source grants.
const key = "martech:channel";
export function channelContext() {
  if (typeof window === "undefined") return "";
  return window.sessionStorage.getItem(key) ?? "";
}

export function selectChannel(platform: string, actor: string, org: string, owner: string) {
  if (owner) window.sessionStorage.setItem(key, [platform, actor, org, owner].join(":"));
  else window.sessionStorage.removeItem(key);
  window.location.replace("/workspace/" + platform);
}

const routes: Record<string, RegExp> = {
  zalo: /^(zalo|inbox\/zalo|integrations\/zalo-personal)(\/|$)/,
  facebook: /^(facebook|insights|me\/pages|inbox(?!\/zalo|\/unified))(\/|$)/,
  youtube: /^youtube(\/|$)/,
  tiktok: /^tiktok(\/|$)/,
};

export function channelRequest(url: URL) {
  const context = channelContext();
  const platform = window.location.pathname.split("/")[2];
  if (!context || !window.location.pathname.startsWith("/workspace/") ||
      context.split(":")[0] !== platform || !url.pathname.startsWith("/api/")) return "";
  const path = url.pathname.replace(/^\/api\/(v1\/)?/, "");
  if (path.startsWith("zalo/bulk-campaigns")) return "";
  return routes[platform]?.test(path) ? context : "";
}
