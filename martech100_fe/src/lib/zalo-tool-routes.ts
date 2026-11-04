/** Explicit allowlist: the tools proxy cannot address unrelated backend APIs. */
export function isZaloToolRoute(method: string, path: string): boolean {
  const uuid = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
  const id = "[a-zA-Z0-9_-]{1,100}";
  const routes: Record<string, string[]> = {
    GET: [
      "search",
      `groups/${uuid}`,
      `conversations/${uuid}/(search|preferences|polls|reminders)`,
      `messages/${uuid}/voice`,
      `actions/${uuid}`,
    ],
    POST: [
      `groups/${uuid}/(members/remove|admins|admins/remove|avatar)`,
      `conversations/${uuid}/(voice|polls|reminders)`,
      `conversations/${uuid}/polls/[1-9][0-9]{0,15}/(options|votes|close)`,
      `conversations/${uuid}/reminders/${id}/cancel`,
    ],
    PATCH: [
      `groups/${uuid}/name`,
      `conversations/${uuid}/preferences`,
      `conversations/${uuid}/reminders/${id}`,
    ],
  };
  return (routes[method] ?? []).some((pattern) =>
    new RegExp(`^${pattern}$`, "i").test(path),
  );
}
