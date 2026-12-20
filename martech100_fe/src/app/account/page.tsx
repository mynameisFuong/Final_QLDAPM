"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { LuBuilding2, LuLink2, LuLogOut, LuPalette, LuShieldCheck, LuUserRound } from "react-icons/lu";
import { PlatformHubSidebar } from "@/app/platforms/components/platform-hub-sidebar";
import { useAuth } from "@/context/AuthContext";

export default function AccountPage() {
  const t = useTranslations("account");
  const connections = useTranslations("platforms.connections");
  const { user, isLoading, logout } = useAuth();
  const initial = (user?.name || user?.username || "M").charAt(0).toUpperCase();

  function roleLabel(role?: string) {
    if (!role) return t("roleMember");
    if (role.toLowerCase() === "admin") return t("roleAdmin");
    return role;
  }

  return (
    <div className="relative min-h-screen overflow-hidden bg-[#F8FAFC] text-[#17243D] dark:bg-[#030817] dark:text-slate-100">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_72%_8%,rgba(59,130,246,.08),transparent_34%),radial-gradient(circle_at_45%_100%,rgba(14,165,233,.045),transparent_42%)] dark:bg-[radial-gradient(circle_at_72%_8%,rgba(37,99,235,.18),transparent_34%),radial-gradient(circle_at_45%_100%,rgba(14,165,233,.08),transparent_42%)]" />
      <div className="relative grid min-h-screen lg:grid-cols-[230px_minmax(0,1fr)]">
        <PlatformHubSidebar activeItem="account" />
        <main className="min-w-0 px-4 py-7 sm:px-7 lg:px-10 lg:py-10">
          <div className="mx-auto w-full max-w-[980px]">
            <header className="mb-7">
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 items-center justify-center rounded-2xl border border-blue-200 bg-blue-50 text-blue-600 shadow-sm dark:border-blue-400/25 dark:bg-blue-500/10 dark:text-blue-300"><LuUserRound className="h-5 w-5" /></span>
                <h1 className="text-[28px] font-bold tracking-[-0.035em] text-[#17243D] dark:text-white sm:text-[34px]">{t("title")}</h1>
              </div>
              <p className="mt-3 text-sm text-[#5B6B82] dark:text-slate-400">{t("subtitle")}</p>
            </header>

            <div className="grid gap-5 md:grid-cols-[minmax(0,1.35fr)_minmax(260px,.65fr)]">
              <section className="rounded-2xl border border-[#E2E8F0] bg-white/90 p-5 shadow-[0_12px_36px_rgba(15,23,42,.06)] backdrop-blur-xl dark:border-sky-300/10 dark:bg-[#091426]/80 dark:shadow-[0_18px_50px_rgba(0,0,0,.18)] sm:p-6">
                <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
                  <span className="flex h-20 w-20 shrink-0 items-center justify-center rounded-3xl bg-gradient-to-br from-blue-400 to-blue-700 text-3xl font-bold text-white shadow-[0_12px_30px_rgba(37,99,235,.3)]">{initial}</span>
                  <div className="min-w-0">
                    <h2 className="truncate text-xl font-bold text-[#17243D] dark:text-white">{isLoading ? t("loading") : user?.name || user?.username}</h2>
                    <p className="mt-1 text-sm text-[#64748B] dark:text-slate-400">@{user?.username ?? "..."}</p>
                    <span className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 dark:border-emerald-400/20 dark:bg-emerald-400/[0.07] dark:text-emerald-300"><LuShieldCheck className="h-3.5 w-3.5" /> {roleLabel(user?.role)}</span>
                  </div>
                </div>
                <dl className="mt-7 divide-y divide-[#E8EDF5] border-t border-[#E8EDF5] dark:divide-white/[0.07] dark:border-white/[0.07]">
                  <div className="grid gap-1 py-4 sm:grid-cols-[160px_1fr]"><dt className="text-sm text-[#64748B] dark:text-slate-500">{t("displayName")}</dt><dd className="text-sm font-medium text-[#263750] dark:text-slate-200">{user?.name || t("notUpdated")}</dd></div>
                  <div className="grid gap-1 py-4 sm:grid-cols-[160px_1fr]"><dt className="text-sm text-[#64748B] dark:text-slate-500">{t("username")}</dt><dd className="text-sm font-medium text-[#263750] dark:text-slate-200">{user?.username ?? "—"}</dd></div>
                  <div className="grid gap-1 py-4 sm:grid-cols-[160px_1fr]"><dt className="text-sm text-[#64748B] dark:text-slate-500">{t("accountId")}</dt><dd className="break-all text-sm font-medium text-[#263750] dark:text-slate-200">{user?.id ?? "—"}</dd></div>
                  <div className="grid gap-1 py-4 sm:grid-cols-[160px_1fr]"><dt className="text-sm text-[#64748B] dark:text-slate-500">{t("systemRole")}</dt><dd className="text-sm font-medium text-[#263750] dark:text-slate-200">{roleLabel(user?.role)}</dd></div>
                </dl>
              </section>

              <aside className="space-y-5">
                <section className="rounded-2xl border border-[#E2E8F0] bg-white/90 p-4 shadow-[0_10px_30px_rgba(15,23,42,.05)] backdrop-blur-xl dark:border-sky-300/10 dark:bg-[#091426]/80 dark:shadow-none">
                  <h2 className="px-1 text-sm font-semibold text-[#17243D] dark:text-white">{t("shortcuts")}</h2>
                  <div className="mt-3 space-y-2">
                    <Link href="/settings?tab=organizations" className="flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium text-[#52627A] transition hover:bg-blue-50 hover:text-blue-700 dark:text-slate-300 dark:hover:bg-white/[0.05] dark:hover:text-white"><LuBuilding2 className="h-5 w-5 text-blue-600 dark:text-blue-300" /> {t("organizations")}</Link>
                    <Link href="/platforms/connections?platform=all" className="flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium text-app-ink-muted hover:bg-app-muted hover:text-app-ink"><LuLink2 className="h-5 w-5 text-blue-600 dark:text-blue-300" /> {connections("title")}</Link>
                    <Link href="/settings?tab=theme" className="flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium text-[#52627A] transition hover:bg-violet-50 hover:text-violet-700 dark:text-slate-300 dark:hover:bg-white/[0.05] dark:hover:text-white"><LuPalette className="h-5 w-5 text-violet-600 dark:text-violet-300" /> {t("theme")}</Link>
                  </div>
                </section>
                <button type="button" onClick={() => void logout()} className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-rose-200 bg-rose-50 text-sm font-semibold text-rose-700 transition hover:border-rose-300 hover:bg-rose-100 dark:border-rose-400/20 dark:bg-rose-500/[0.07] dark:text-rose-300 dark:hover:bg-rose-500/15"><LuLogOut className="h-4 w-4" /> {t("logout")}</button>
              </aside>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
