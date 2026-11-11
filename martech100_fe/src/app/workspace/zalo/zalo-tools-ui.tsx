"use client";

import type { ReactNode } from "react";

export const toolInput =
  "w-full rounded-lg border border-slate-600 bg-transparent px-3 py-2 text-sm";
export const toolButton =
  "min-h-11 rounded-lg border border-slate-600 px-3 py-2 text-sm hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-40";

export function ToolFeedback({
  loading,
  error,
  notice,
  action,
}: {
  loading?: boolean;
  error?: string | null;
  notice?: string | null;
  action?: {
    pending: boolean;
    error: string | null;
    notice: string | null;
    lastRequestId: string | null;
    checkStatus: () => Promise<void>;
  };
}) {
  const message = error ?? action?.error;
  const confirmation = notice ?? action?.notice;
  return (
    <>
      {(loading || action?.pending) && (
        <p role="status" className="text-sm">
          Đang tải…
        </p>
      )}
      {message && (
        <p role="alert" className="break-words text-sm text-red-300">
          {message}
        </p>
      )}
      {confirmation && (
        <p role="status" className="text-sm text-emerald-300">
          {confirmation}
        </p>
      )}
      {action?.error && action.lastRequestId && (
        <button
          type="button"
          className={toolButton}
          disabled={action.pending}
          onClick={() => void action.checkStatus()}
        >
          Kiểm tra kết quả thao tác
        </button>
      )}
    </>
  );
}

export function ToolField({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="grid gap-1 text-sm">
      {label}
      {children}
    </label>
  );
}

export function ToolPagination({
  page,
  hasMore,
  loading,
  onPage,
}: {
  page: number;
  hasMore?: boolean;
  loading: boolean;
  onPage: (page: number) => void;
}) {
  return (
    <nav
      aria-label="Phân trang"
      className="flex items-center justify-between gap-2"
    >
      <button
        type="button"
        className={toolButton}
        disabled={loading || page === 1}
        onClick={() => onPage(page - 1)}
      >
        Trang trước
      </button>
      <span className="text-sm">Trang {page}</span>
      <button
        type="button"
        className={toolButton}
        disabled={loading || !hasMore}
        onClick={() => onPage(page + 1)}
      >
        Trang sau
      </button>
    </nav>
  );
}
