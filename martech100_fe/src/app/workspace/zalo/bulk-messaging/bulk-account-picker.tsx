"use client";

import { memo } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight,
  Check,
  CircleAlert,
  LoaderCircle,
  MessageSquareText,
  RefreshCw,
} from "lucide-react";
import type { ZaloPersonalAccount } from "@/services/integrations";
import type { BulkAccountsState } from "./use-bulk-accounts";
import styles from "./bulk-messaging.module.css";

const connectionLabels: Record<ZaloPersonalAccount["status"], string> = {
  connected: "Sẵn sàng gửi",
  reconnecting: "Đang kết nối lại",
  connecting: "Đang kết nối",
  waiting_for_qr_scan: "Chờ quét QR",
  disconnected: "Mất kết nối",
  expired: "Phiên hết hạn",
  auth_required: "Cần kết nối lại",
  error: "Lỗi kết nối",
};

const INTEGRATIONS_HREF = "/platforms/connections?platform=zalo&manage=zalo";

const AccountOption = memo(function AccountOption({
  account,
  selected,
  disabled,
  busyWith,
  share,
  onToggle,
}: {
  account: ZaloPersonalAccount;
  selected: boolean;
  disabled: boolean;
  /** Name of the campaign already holding this nick, when there is one. */
  busyWith?: string;
  share?: number;
  onToggle: (id: string) => void;
}) {
  const blocked = !account.connected || Boolean(busyWith);
  return (
    <label
      className={`${styles.account} ${selected ? styles.accountSelected : ""} ${disabled || blocked ? styles.disabled : ""}`}
    >
      <input
        type="checkbox"
        value={account.accountId}
        checked={selected}
        disabled={disabled || blocked}
        onChange={() => onToggle(account.accountId)}
      />
      <span className={styles.avatar}>
        {account.avatarUrl ? (
          <Image src={account.avatarUrl} alt="" width={40} height={40} unoptimized />
        ) : (
          (account.displayName || "Z").charAt(0).toUpperCase()
        )}
      </span>
      <span className={styles.accountInfo}>
        <strong>{account.displayName || "Nick Zalo"}{account.ownerName && ` · ${account.ownerName}`}</strong>
        <span title={busyWith ? `Đang chạy chiến dịch “${busyWith}”` : undefined}>
          <i className={account.connected && !busyWith ? styles.online : styles.offline} />
          {account.statusCheckError ? "Chưa xác minh được kết nối" : busyWith ? "Đang chạy chiến dịch khác" : connectionLabels[account.status]}
        </span>
      </span>
      {selected && share !== undefined && (
        <span className={styles.share}>{share.toLocaleString("vi-VN")} khách</span>
      )}
      <span className={styles.radioMark}>{selected && <Check size={12} />}</span>
    </label>
  );
});

export function BulkAccountPicker({
  accounts,
  disabled,
  shares,
}: {
  accounts: BulkAccountsState;
  disabled: boolean;
  shares: Record<string, number>;
}) {
  const { loading, error, reload, selected, toggle, busy } = accounts;
  const connected = accounts.accounts.filter(
    (account) => account.connected && !busy[account.accountId],
  );
  const allSelected = connected.length > 0 && selected.length === connected.length;
  return (
    <section
      className={styles.section}
      aria-labelledby="sender-heading"
      aria-busy={loading}
    >
      <div className={styles.sectionHeading}>
        <div className={styles.sectionTitle}>
          <h2 id="sender-heading">Nick gửi</h2>
          <span className={styles.count}>
            {selected.length}/{connected.length}
          </span>
        </div>
        <button
          type="button"
          className={styles.iconButton}
          onClick={reload}
          disabled={loading}
          aria-label="Tải lại danh sách nick Zalo"
          title="Tải lại danh sách nick Zalo"
        >
          <RefreshCw size={16} className={loading ? styles.spin : ""} />
        </button>
      </div>
      {connected.length > 0 && (
        <div className={styles.bulkSelect}>
          <button
            type="button"
            className={styles.chip}
            disabled={disabled || !!error || allSelected}
            onClick={accounts.selectAll}
          >
            Chọn tất cả
          </button>
          <button
            type="button"
            className={styles.chip}
            disabled={disabled || selected.length === 0}
            onClick={accounts.clearSelection}
          >
            Bỏ chọn
          </button>
        </div>
      )}
      {error && (
        <div className={styles.inlineError} role="alert">
          <CircleAlert size={17} />
          <div>
            <p>{error}</p>
            {!!accounts.accounts.length && <p>Đang hiển thị danh sách từ lần cập nhật thành công gần nhất.</p>}
            <button type="button" onClick={reload}>Thử lại</button>
          </div>
        </div>
      )}
      {loading && !accounts.accounts.length ? (
        <div className={styles.accountSkeleton}>
          <LoaderCircle size={18} className={styles.spin} /> Đang lấy danh sách
          nick…
        </div>
      ) : !accounts.accounts.length ? (error ? null : (
        <div className={styles.emptyAccounts}>
          <MessageSquareText size={26} />
          <strong>Bạn chưa liên kết nick Zalo</strong>
          <p>Liên kết tại mục Quản lý tài khoản để chọn nick gửi.</p>
          <Link href={INTEGRATIONS_HREF} className={styles.secondary}>
            Quản lý tài khoản <ArrowRight size={15} />
          </Link>
        </div>
      )) : (
        <div className={styles.accounts} role="group" aria-labelledby="sender-heading">
          {accounts.accounts.map((account) => (
            <AccountOption
              key={account.accountId}
              account={account}
              selected={selected.includes(account.accountId)}
              disabled={disabled || !!error}
              busyWith={busy[account.accountId]}
              share={shares[account.accountId]}
              onToggle={toggle}
            />
          ))}
        </div>
      )}
      {accounts.accounts.some(account => account.externalUserId?.startsWith("local-zalo-bulk-demo-v1:")) && <p className={styles.emptyAccounts} role="status">Nick [DEMO] mô phỏng kết quả gửi, không gửi tin nhắn ra Zalo thật. Người nhận được tra cứu từ danh bạ đã lưu của nick demo trong Martech.</p>}
      {!!accounts.accounts.length && (
        <Link href={INTEGRATIONS_HREF} className={styles.textLink}>
          Quản lý nick đã liên kết <ArrowRight size={13} />
        </Link>
      )}
    </section>
  );
}
