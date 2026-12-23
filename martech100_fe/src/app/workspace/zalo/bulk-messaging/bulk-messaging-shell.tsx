"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import {
  CircleAlert,
  LoaderCircle,
  MessageSquareText,
  Send,
} from "lucide-react";
import { DashboardShell } from "@/app/components/dashboard-shell";
import { useOrganization } from "@/context/OrganizationContext";
import { useAuth } from "@/context/AuthContext";
import styles from "./bulk-messaging.module.css";

const CREATE_HREF = "/workspace/zalo/bulk-messaging";
export const HISTORY_HREF = `${CREATE_HREF}/history`;

const ignoreSearch = () => undefined;

function Gate({ children }: { children: ReactNode }) {
  const { user, isLoading } = useAuth();
  const { activeOrg, loading } = useOrganization();
  if (isLoading || (loading && !activeOrg))
    return (
      <div className={styles.loading}>
        <LoaderCircle className={styles.spin} />
        Đang tải phiên đăng nhập…
      </div>
    );
  if (!user)
    return (
      <div className={styles.access}>
        <CircleAlert />
        <h1>Vui lòng đăng nhập</h1>
        <p>Đăng nhập để xem các nick Zalo đã liên kết của bạn.</p>
        <Link className={styles.primary} href="/login">
          Đăng nhập
        </Link>
      </div>
    );
  if (user.role.toLowerCase() !== "admin" && activeOrg?.role !== "ADMIN")
    return (
      <main id="main-content" className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center px-6 py-16 text-center">
        <span className="flex h-14 w-14 items-center justify-center rounded-2xl border border-amber-200 bg-amber-50 text-amber-600 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
          <Send className="h-6 w-6" />
        </span>
        <h1 className="mt-4 text-2xl font-bold tracking-tight text-app-ink">
          Gửi tin nhắn hàng loạt
        </h1>
        <p className="mt-2 text-sm leading-6 text-app-ink-muted">
          Chức năng này hiện dành cho quản trị viên theo phân quyền hệ thống. Liên hệ Quản trị viên tổ chức nếu bạn cần quyền tạo chiến dịch.
        </p>
        <Link
          href="/workspace/zalo"
          className="mt-5 inline-flex h-10 items-center justify-center rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 shadow-xs transition hover:border-blue-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          ← Về tin nhắn Zalo
        </Link>
      </main>
    );
  return (
    <main id="main-content" className={styles.page} key={user.id + ":" + activeOrg?.organization.id}>
      <header className={styles.header}>
        <div>
          <span className={styles.eyebrow}>
            <MessageSquareText size={14} /> ZALO PERSONAL
          </span>
          <h1>Gửi tin nhắn hàng loạt</h1>
          <p>Kết nối đúng khách hàng, theo dõi rõ từng tin nhắn.</p>
        </div>
      </header>
      {children}
    </main>
  );
}

export function BulkMessagingShell({ children }: { children: ReactNode }) {
  return (
    <DashboardShell
      platform="zalo"
      activeItem="bulk-messaging"
      searchValue=""
      onSearchChange={ignoreSearch}
      showSearch={false}
      mobileTitle="Gửi tin nhắn hàng loạt"
    >
      <Gate>{children}</Gate>
    </DashboardShell>
  );
}
