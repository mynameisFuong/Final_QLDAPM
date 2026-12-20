export type InboxUrlFilters = {
  query: string;
  account: string | null;
  filter: "all" | "unread" | "important";
  tags: string[];
  date: "all" | "7d" | "this_week" | "this_month" | "30d" | "custom";
  from: string;
  to: string;
  members: string[];
  important: string[];
};

const dates = new Set<InboxUrlFilters["date"]>(["all", "7d", "this_week", "this_month", "30d", "custom"]);
const datePattern = /^\d{4}-\d{2}-\d{2}$/;

export function readInboxUrlFilters(params: URLSearchParams): InboxUrlFilters {
  const filter = params.get("filter");
  const date = params.get("date") as InboxUrlFilters["date"] | null;
  return {
    query: params.get("q") ?? "",
    account: params.get("account") || null,
    filter: filter === "unread" || filter === "important" ? filter : "all",
    tags: [...new Set(params.getAll("tag").filter(Boolean))],
    date: date && dates.has(date) ? date : "all",
    from: datePattern.test(params.get("from") ?? "") ? params.get("from")! : "",
    to: datePattern.test(params.get("to") ?? "") ? params.get("to")! : "",
    members: [...new Set(params.getAll("member").filter(Boolean))],
    important: [...new Set(params.getAll("star").filter(Boolean))],
  };
}

export function writeInboxUrlFilters(params: URLSearchParams, filters: InboxUrlFilters): URLSearchParams {
  const next = new URLSearchParams(params);
  for (const key of ["q", "account", "filter", "tag", "date", "from", "to", "member", "star"]) next.delete(key);
  if (filters.query) next.set("q", filters.query);
  if (filters.account) next.set("account", filters.account);
  if (filters.filter !== "all") next.set("filter", filters.filter);
  for (const tag of filters.tags) next.append("tag", tag);
  if (filters.date !== "all") next.set("date", filters.date);
  if (filters.date === "custom") {
    if (filters.from) next.set("from", filters.from);
    if (filters.to) next.set("to", filters.to);
  }
  for (const member of filters.members) next.append("member", member);
  if (filters.filter === "important") for (const id of filters.important) next.append("star", id);
  return next;
}
