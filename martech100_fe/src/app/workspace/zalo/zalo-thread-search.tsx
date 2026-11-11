"use client";

import { useEffect, useMemo, useState } from "react";
import { Search, X } from "lucide-react";
import { ZaloContextPanel } from "./zalo-context-panel";
import { useToolResource } from "./zalo-tools-api";
import styles from "./zalo-context-panel.module.css";

type SearchMessage = {
  messageId: string;
  message: string | null;
  undoneAt: string | null;
  sentAt: string;
  senderId?: string | null;
  senderName?: string | null;
  from: { id: string | null; name: string | null };
  attachment: { filename?: string; fileName?: string; title?: string } | null;
};
type Hit = {
  messageId: string;
  body: string | null;
  sentAt: string;
  senderId: string | null;
  senderName: string | null;
};
type ServerResults = {
  conversationId: string;
  messages: Hit[];
  pagination: { nextCursor: string | null };
};
type Filters = { q: string; sender: string; from: string; to: string };

export function ZaloThreadSearch({
  messages,
  conversationId,
  isGroup,
  readOnly,
  onJump,
  onClose,
}: {
  messages: SearchMessage[];
  conversationId: string;
  isGroup: boolean;
  readOnly: boolean;
  onJump: (id: string) => Promise<void | boolean>;
  onClose: () => void;
}) {
  const [filters, setFilters] = useState<Filters>({
    q: "",
    sender: "",
    from: "",
    to: "",
  });
  const [settled, setSettled] = useState(filters);
  const [cursors, setCursors] = useState<string[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [jumping, setJumping] = useState(false);
  const [jumpError, setJumpError] = useState<string | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => {
      setSettled(filters);
      setCursors([]);
    }, 350);
    return () => clearTimeout(timer);
  }, [filters]);
  const validRange = !filters.from || !filters.to || filters.from <= filters.to;
  const current = settled === filters;
  const cursor = cursors.at(-1);
  const params = new URLSearchParams({ q: settled.q.trim(), limit: "30" });
  if (settled.sender) params.set("senderId", settled.sender);
  if (settled.from)
    params.set("from", new Date(`${settled.from}T00:00:00`).toISOString());
  if (settled.to)
    params.set("to", new Date(`${settled.to}T23:59:59.999`).toISOString());
  if (cursor) params.set("cursor", cursor);
  const server = useToolResource<ServerResults>(
    !readOnly && settled.q.trim() && validRange && current
      ? `conversations/${conversationId}/search?${params}`
      : null,
  );
  const members = useToolResource<{
    members: { userId: string; displayName: string | null }[];
  }>(!readOnly && isGroup ? `groups/${conversationId}` : null);
  const senders = useMemo(() => {
    const names = new Map<string, string>();
    for (const message of messages) {
      const id = message.senderId ?? message.from.id;
      if (id) names.set(id, message.senderName ?? message.from.name ?? id);
    }
    for (const member of members.data?.members ?? [])
      names.set(member.userId, member.displayName ?? member.userId);
    return [...names].sort((a, b) => a[1].localeCompare(b[1], "vi"));
  }, [messages, members.data]);
  const local = useMemo<Hit[]>(() => {
    if (!readOnly) return [];
    const q = filters.q.trim().toLocaleLowerCase("vi");
    if (!q || !validRange) return [];
    return messages
      .filter((item) => {
        const id = item.senderId ?? item.from.id;
        const text = `${item.message ?? ""} ${item.attachment?.filename ?? item.attachment?.fileName ?? item.attachment?.title ?? ""}`;
        const date = Date.parse(item.sentAt);
        return (
          !item.undoneAt &&
          text.toLocaleLowerCase("vi").includes(q) &&
          (!filters.sender || filters.sender === id) &&
          (!filters.from || date >= Date.parse(`${filters.from}T00:00:00`)) &&
          (!filters.to || date <= Date.parse(`${filters.to}T23:59:59.999`))
        );
      })
      .slice(-100)
      .reverse()
      .map((item) => ({
        messageId: item.messageId,
        body:
          item.message ??
          item.attachment?.filename ??
          item.attachment?.fileName ??
          item.attachment?.title ??
          "",
        sentAt: item.sentAt,
        senderId: item.senderId ?? item.from.id,
        senderName: item.senderName ?? item.from.name,
      }));
  }, [filters, messages, validRange, readOnly]);
  // No cross-employee history search API: disclose the loaded-history scope.
  const hits = readOnly ? local : current ? (server.data?.messages ?? []) : [];
  const change = (field: keyof Filters, value: string) =>
    setFilters((previous) => ({ ...previous, [field]: value }));
  return (
    <ZaloContextPanel title="Tìm kiếm trong trò chuyện" onClose={onClose}>
      <div
        role="search"
        aria-label="Tìm trong hội thoại"
        className={styles.searchControls}
      >
        <div className={styles.searchInput}>
          <Search size={17} />
          <input
            autoFocus
            aria-label="Từ khóa trong hội thoại"
            placeholder="Tìm tin nhắn…"
            maxLength={200}
            value={filters.q}
            onChange={(event) => change("q", event.target.value)}
          />
          {filters.q && (
            <button
              type="button"
              aria-label="Xóa từ khóa"
              onClick={() => change("q", "")}
            >
              <X size={15} />
            </button>
          )}
        </div>
        <div className={styles.filterRow}>
          <select
            aria-label="Lọc người gửi"
            value={filters.sender}
            onChange={(event) => change("sender", event.target.value)}
          >
            <option value="">Tất cả người gửi</option>
            {senders.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
          <details className={styles.dateFilter}>
            <summary>
              Ngày gửi{filters.from || filters.to ? " · Đã lọc" : ""}
            </summary>
            <div className={styles.dateFields}>
              <label>
                Từ ngày
                <input
                  type="date"
                  aria-label="Từ ngày gửi"
                  value={filters.from}
                  onChange={(event) => change("from", event.target.value)}
                />
              </label>
              <label>
                Đến ngày
                <input
                  type="date"
                  aria-label="Đến ngày gửi"
                  min={filters.from || undefined}
                  value={filters.to}
                  onChange={(event) => {
                    change("to", event.target.value);
                    if (event.target.value)
                      event.currentTarget
                        .closest("details")
                        ?.removeAttribute("open");
                  }}
                />
              </label>
            </div>
          </details>
        </div>
        {(filters.sender || filters.from || filters.to) && (
          <button
            type="button"
            className="text-left text-xs text-blue-400"
            onClick={() =>
              setFilters((previous) => ({
                ...previous,
                sender: "",
                from: "",
                to: "",
              }))
            }
          >
            Xóa bộ lọc
          </button>
        )}
      </div>
      <div
        className={styles.resultList}
        aria-busy={
          !readOnly && Boolean(filters.q.trim()) && (!current || server.loading)
        }
      >
        {!validRange && (
          <p role="alert" className={`${styles.notice} ${styles.error}`}>
            Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.
          </p>
        )}
        {!filters.q.trim() && (
          <p className={styles.notice}>
            Nhập từ khóa để tìm tin nhắn trong hội thoại này. Lọc thêm theo
            người gửi hoặc ngày gửi.
          </p>
        )}
        {readOnly && (
          <p className={styles.notice}>
            Chế độ xem thành viên: chỉ tìm trong tin đã tải; chưa có API tìm
            lịch sử của thành viên.
          </p>
        )}
        {!readOnly && current && server.error && (
          <p role="alert" className={`${styles.notice} ${styles.error}`}>
            {server.error}{" "}
            <button type="button" onClick={server.refresh}>
              Thử lại
            </button>
          </p>
        )}
        {!readOnly &&
          filters.q.trim() &&
          validRange &&
          (!current || server.loading) && (
            <p role="status" className={styles.notice}>
              Đang tìm tin nhắn…
            </p>
          )}
        {jumpError && (
          <p role="alert" className={`${styles.notice} ${styles.error}`}>
            {jumpError}
          </p>
        )}
        {hits.length > 0 && (
          <h3 className={styles.resultHeading}>
            Tin nhắn · {hits.length}
            {server.data?.pagination.nextCursor ? "+" : ""}
          </h3>
        )}
        {hits.map((hit) => (
          <button
            key={hit.messageId}
            type="button"
            className={styles.result}
            aria-current={selected === hit.messageId}
            disabled={jumping}
            onClick={async () => {
              setJumping(true);
              setJumpError(null);
              try {
                if ((await onJump(hit.messageId)) === false)
                  throw new Error(
                    "Không tìm thấy tin nhắn trong ngữ cảnh đã tải.",
                  );
                setSelected(hit.messageId);
              } catch (error) {
                setJumpError(
                  error instanceof Error
                    ? error.message
                    : "Không mở được tin nhắn.",
                );
              } finally {
                setJumping(false);
              }
            }}
          >
            <span className={styles.resultAvatar}>
              {(hit.senderName ?? "Z").trim().slice(0, 1).toUpperCase()}
            </span>
            <span className={styles.resultBody}>
              <span className={styles.resultMeta}>
                <span>
                  {hit.senderName ??
                    senders.find(([id]) => id === hit.senderId)?.[1] ??
                    "Người dùng Zalo"}
                </span>
                <time dateTime={hit.sentAt}>
                  {new Date(hit.sentAt).toLocaleDateString("vi-VN")}
                </time>
              </span>
              <span className={styles.resultText}>
                <SearchHighlight
                  text={hit.body ?? "[Tin nhắn]"}
                  query={filters.q.trim()}
                />
              </span>
            </span>
          </button>
        ))}
        {filters.q.trim() &&
          validRange &&
          (readOnly || (current && server.data)) &&
          !hits.length && (
            <p role="status" className={styles.notice}>
              Không tìm thấy tin nhắn phù hợp.
            </p>
          )}
      </div>
      {!readOnly && server.data && (
        <footer className={styles.pagination}>
          <button
            type="button"
            disabled={!cursors.length || server.loading || !current}
            onClick={() => setCursors((previous) => previous.slice(0, -1))}
          >
            Trang trước
          </button>
          <button
            type="button"
            disabled={
              !server.data.pagination.nextCursor || server.loading || !current
            }
            onClick={() =>
              setCursors((previous) => [
                ...previous,
                server.data!.pagination.nextCursor!,
              ])
            }
          >
            Xem thêm
          </button>
        </footer>
      )}
    </ZaloContextPanel>
  );
}

function SearchHighlight({ text, query }: { text: string; query: string }) {
  if (!query) return text;
  const lower = text.toLocaleLowerCase("vi");
  const needle = query.toLocaleLowerCase("vi");
  const parts = [];
  let offset = 0;
  let at = lower.indexOf(needle);
  while (at >= 0) {
    parts.push(text.slice(offset, at));
    parts.push(<mark key={at}>{text.slice(at, at + query.length)}</mark>);
    offset = at + query.length;
    at = lower.indexOf(needle, offset);
  }
  parts.push(text.slice(offset));
  return parts;
}
