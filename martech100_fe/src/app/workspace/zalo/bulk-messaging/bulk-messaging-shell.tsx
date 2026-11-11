"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  CircleAlert,
  History,
  LoaderCircle,
  MessageSquareText,
  Send,
} from "lucide-react";
import { DashboardShell } from "@/app/components/dashboard-shell";
import { useAuth } from "@/context/AuthContext";
import styles from "./bulk-messaging.module.css";

const CREATE_HREF = "/workspace/zalo/bulk-messaging";
export const HISTORY_HREF = `${CREATE_HREF}/history`;

const tabs = [
  { href: CREATE_HREF, label: "Tạo chiến dịch", icon: Send },
  { href: HISTORY_HREF, label: "Lịch sử", icon: History },
];

const ignoreSearch = () => undefined;

function Tabs() {
  const pathname = (usePathname() ?? "").replace(/\/$/, "");
  return (
    <nav className={styles.tabs} aria-label="Gửi tin nhắn hàng loạt">
      {tabs.map(({ href, label, icon: Icon }) => (
        <Link
          key={href}
          href={href}
          aria-current={pathname === href ? "page" : undefined}
          className={`${styles.tab} ${pathname === href ? styles.tabActive : ""}`}
        >
          <Icon size={15} />
          {label}
        </Link>
      ))}
    </nav>
  );
}

function Gate({ children }: { children: ReactNode }) {
  const { user, isLoading } = useAuth();
  if (isLoading)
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
  if (user.role.toLowerCase() !== "admin")
    return (
      <div className={styles.access}>
        <Send />
        <h1>Gửi tin nhắn hàng loạt</h1>
        <p>
          Chức năng này hiện dành cho quản trị viên theo phân quyền hệ thống.
        </p>
        <Link className={styles.secondary} href="/workspace/zalo">
          Về tin nhắn Zalo
        </Link>
      </div>
    );
  return (
    <main className={styles.page} key={user.id}>
      <header className={styles.header}>
        <div>
          <span className={styles.eyebrow}>
            <MessageSquareText size={14} /> ZALO PERSONAL
          </span>
          <h1>Gửi tin nhắn hàng loạt</h1>
          <p>Kết nối đúng khách hàng, theo dõi rõ từng tin nhắn.</p>
        </div>
        <Tabs />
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
