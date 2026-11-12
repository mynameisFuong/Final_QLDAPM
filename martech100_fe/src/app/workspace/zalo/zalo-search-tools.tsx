"use client";

import { useState } from "react";
import Link from "next/link";
import { useToolResource } from "./zalo-tools-api";
import {
  ToolFeedback,
  ToolField,
  toolButton,
  toolInput,
} from "./zalo-tools-ui";

type Result = {
  resultType: string;
  resultId: string;
  title: string;
  subtitle: string | null;
  conversationId: string | null;
  messageId?: string | null;
  sourceAccountName: string | null;
};
type Results = {
  items: Result[];
  pagination: { nextCursor: string | null };
  coverage: { note: string };
};

export function ZaloSearchTools({
  accountId,
  onOpen,
}: {
  accountId: string;
  onOpen: (conversationId: string, messageId?: string | null) => void;
}) {
  const [query, setQuery] = useState("");
  const [type, setType] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [allAccounts, setAllAccounts] = useState(false);
  const [search, setSearch] = useState<string | null>(null);
  const [cursors, setCursors] = useState<string[]>([]);
  const cursor = cursors.at(-1);
  const resource = useToolResource<Results>(
    search
      ? `search?${search}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`
      : null,
  );
  return (
    <div className="grid gap-4">
      <p className="text-sm">
        Tìm trong dữ liệu đã đồng bộ về MARTECH100, gồm cả tin nhắn chưa tải lên
        màn hình.
      </p>
      <form
        className="grid gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          const params = new URLSearchParams({ q: query.trim(), limit: "20" });
          if (!allAccounts) params.set("accountId", accountId);
          if (type) params.set("types", type);
          if (from)
            params.set("from", new Date(`${from}T00:00:00`).toISOString());
          if (to)
            params.set("to", new Date(`${to}T23:59:59.999`).toISOString());
          setCursors([]);
          setSearch(params.toString());
          resource.refresh();
        }}
      >
        <ToolField label="Từ khóa tìm kiếm Zalo">
          <input
            className={toolInput}
            required
            minLength={2}
            maxLength={100}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </ToolField>
        <ToolField label="Loại kết quả">
          <select
            className={toolInput}
            value={type}
            onChange={(event) => setType(event.target.value)}
          >
            {[
              ["", "Tất cả"],
              ["FRIEND", "Bạn bè"],
              ["GROUP", "Nhóm"],
              ["MESSAGE", "Tin nhắn"],
              ["IMAGE", "Ảnh"],
              ["VIDEO", "Video"],
              ["FILE", "Tệp"],
            ].map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </ToolField>
        <div className="grid grid-cols-2 gap-2">
          <ToolField label="Từ ngày">
            <input
              type="date"
              className={toolInput}
              value={from}
              onChange={(event) => setFrom(event.target.value)}
            />
          </ToolField>
          <ToolField label="Đến ngày">
            <input
              type="date"
              className={toolInput}
              value={to}
              min={from || undefined}
              onChange={(event) => setTo(event.target.value)}
            />
          </ToolField>
        </div>
        <label className="text-sm">
          <input
            type="checkbox"
            checked={allAccounts}
            onChange={(event) => setAllAccounts(event.target.checked)}
          />{" "}
          Tất cả tài khoản Zalo của tôi
        </label>
        <button
          className={toolButton}
          disabled={
            resource.loading ||
            query.trim().length < 2 ||
            Boolean(from && to && from > to)
          }
        >
          Tìm kiếm
        </button>
      </form>
      <ToolFeedback loading={resource.loading} error={resource.error} />
      {resource.data && (
        <>
          <p className="text-xs text-slate-400">
            {resource.data.coverage.note}
          </p>
          {resource.data.items.map((item) => (
            <div
              key={`${item.resultType}:${item.resultId}`}
              className="grid gap-1 rounded-lg border border-slate-600 p-3 text-sm"
            >
              <p className="font-medium">{item.title}</p>
              <p className="break-words">{item.subtitle}</p>
              <p className="text-xs text-slate-400">
                {item.sourceAccountName} · {item.resultType}
              </p>
              {item.conversationId ? (
                <button
                  type="button"
                  className={toolButton}
                  onClick={() => onOpen(item.conversationId!, item.messageId)}
                >
                  Mở hội thoại
                </button>
              ) : (
                <Link className={toolButton} href="/workspace/zalo/contacts">
                  Mở danh bạ
                </Link>
              )}
            </div>
          ))}
          {!resource.data.items.length && (
            <p className="text-sm">Không tìm thấy kết quả.</p>
          )}
          <div className="flex justify-between gap-2">
            <button
              type="button"
              className={toolButton}
              disabled={resource.loading || !cursors.length}
              onClick={() => setCursors((previous) => previous.slice(0, -1))}
            >
              Trang trước
            </button>
            <button
              type="button"
              className={toolButton}
              disabled={
                resource.loading || !resource.data.pagination.nextCursor
              }
              onClick={() =>
                setCursors((previous) => [
                  ...previous,
                  resource.data!.pagination.nextCursor!,
                ])
              }
            >
              Trang sau
            </button>
          </div>
        </>
      )}
    </div>
  );
}
