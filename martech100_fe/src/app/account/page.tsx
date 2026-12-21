"use client";

import { useTranslations } from "next-intl";
import {
  LuLogOut,
  LuShieldCheck,
  LuUserRound,
} from "react-icons/lu";
import { HubPageShell, buttonClass } from "@/app/components/ui-primitives";
import { useAuth } from "@/context/AuthContext";

export default function AccountPage() {
  const t = useTranslations("account");
  const { user, isLoading, logout } = useAuth();
  const initial = (user?.name || user?.username || "M").charAt(0).toUpperCase();

  function roleLabel(role?: string) {
    if (!role) return t("roleMember");
    if (role.toLowerCase() === "admin") return t("roleAdmin");
    return role;
  }

  return (
    <HubPageShell
      activeItem="account"
      title={t("title")}
      description={t("subtitle")}
      icon={LuUserRound}
      maxWidth="max-w-[780px]"
      actions={
        <button
          type="button"
          onClick={() => void logout()}
          className={buttonClass("danger", "sm")}
        >
          <LuLogOut className="h-4 w-4" aria-hidden="true" />
          {t("logout")}
        </button>
      }
    >
      <section className="rounded-2xl border border-app-border bg-app-surface p-5 shadow-[0_2px_12px_rgba(15,23,42,0.04)] sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-app-primary text-2xl font-bold text-white shadow-[0_8px_20px_rgba(37,99,235,0.28)]">
            {initial}
          </span>
          <div className="min-w-0">
            <h2 className="truncate text-xl font-bold text-app-ink">
              {isLoading ? t("loading") : user?.name || user?.username}
            </h2>
            <p className="mt-0.5 text-sm text-app-ink-muted">@{user?.username ?? "..."}</p>
            <span className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-emerald-500/25 bg-app-success-soft px-2.5 py-0.5 text-xs font-semibold text-app-success">
              <LuShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              {roleLabel(user?.role)}
            </span>
          </div>
        </div>

        <dl className="mt-6 divide-y divide-app-border border-t border-app-border">
          <div className="grid gap-1 py-3.5 sm:grid-cols-[160px_1fr]">
            <dt className="text-sm text-app-ink-muted">{t("displayName")}</dt>
            <dd className="text-sm font-medium text-app-ink">{user?.name || t("notUpdated")}</dd>
          </div>
          <div className="grid gap-1 py-3.5 sm:grid-cols-[160px_1fr]">
            <dt className="text-sm text-app-ink-muted">{t("username")}</dt>
            <dd className="text-sm font-medium text-app-ink">{user?.username ?? "—"}</dd>
          </div>
          <div className="grid gap-1 py-3.5 sm:grid-cols-[160px_1fr]">
            <dt className="text-sm text-app-ink-muted">{t("accountId")}</dt>
            <dd className="break-all font-mono text-xs font-medium text-app-ink">{user?.id ?? "—"}</dd>
          </div>
          <div className="grid gap-1 py-3.5 sm:grid-cols-[160px_1fr]">
            <dt className="text-sm text-app-ink-muted">{t("systemRole")}</dt>
            <dd className="text-sm font-medium text-app-ink">{roleLabel(user?.role)}</dd>
          </div>
        </dl>

        <p className="mt-4 rounded-xl border border-app-border bg-app-canvas/80 px-3.5 py-2.5 text-xs leading-5 text-app-ink-muted">
          Cần đổi mật khẩu hoặc cập nhật quyền truy cập? Hãy liên hệ quản trị viên tổ chức tại mục <strong className="text-app-ink">Cài đặt → Tổ chức</strong>.
        </p>
      </section>
    </HubPageShell>
  );
}
