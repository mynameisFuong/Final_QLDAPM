"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { PlatformHubSidebar } from "@/app/platforms/components/platform-hub-sidebar";
import { useAuth } from "@/context/AuthContext";
import { apiFetch, ApiError } from "@/lib/api-client";
import { ChangePasswordDialog } from "./change-password-dialog";

// app-* tokens (globals.css) flip automatically under `.dark` — no paired
// dark: class to forget, unlike the hand-paired light/dark classes that
// caused this page's select to break in dark mode before.
const FIELD_CLASS =
  "h-11 w-full rounded-xl border border-app-border bg-app-field px-3 text-sm text-app-ink outline-none focus:border-blue-400 focus:bg-app-raised";

type ManagedUser = {
  id: string;
  username: string;
  email: string;
  role: "admin" | "member";
  createdAt: string;
  _count?: {
    tiktokAccounts: number;
    pageConnections: number;
    youtubeConnections: number;
    zaloAccounts: number;
  };
};

export function AdminUsersDashboard() {
  const t = useTranslations("adminUsers");
  const { user } = useAuth();
  const [admins, setAdmins] = useState<ManagedUser[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<{ username: string; email: string; password: string; role: "admin" | "member" }>({
    username: "",
    email: "",
    password: "",
    role: "member",
  });
  const [passwordTarget, setPasswordTarget] = useState<ManagedUser | null>(null);
  const [changingPassword, setChangingPassword] = useState(false);
  const [passwordDialogError, setPasswordDialogError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const payload = await apiFetch<ManagedUser[]>("users");
      setError(null);
      setAdmins(payload);
    } catch (caught) {
      setError(caught instanceof ApiError || caught instanceof Error ? caught.message : t("loadListError"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    if (user?.role !== "admin") return;
    let cancelled = false;
    apiFetch<ManagedUser[]>("users")
      .then((payload) => {
        if (!cancelled) {
          setAdmins(payload);
          setError(null);
        }
      })
      .catch((caught) => {
        if (!cancelled) {
          setError(caught instanceof ApiError || caught instanceof Error ? caught.message : t("loadListError"));
        }
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.role]);

  async function createAdmin(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await apiFetch("users", { method: "POST", body: JSON.stringify(form) });
      setForm({ username: "", email: "", password: "", role: "member" });
      await load();
    } catch (caught) {
      setError(caught instanceof ApiError || caught instanceof Error ? caught.message : t("createError"));
    } finally {
      setSaving(false);
    }
  }

  async function submitPasswordChange(password: string) {
    if (!passwordTarget) return;
    setChangingPassword(true);
    setPasswordDialogError(null);
    try {
      await apiFetch(`users/${encodeURIComponent(passwordTarget.id)}`, {
        method: "PATCH",
        body: JSON.stringify({ password }),
      });
      setPasswordTarget(null);
    } catch (caught) {
      setPasswordDialogError(
        caught instanceof ApiError || caught instanceof Error ? caught.message : t("changePasswordError"),
      );
    } finally {
      setChangingPassword(false);
    }
  }

  async function removeAdmin(admin: ManagedUser) {
    if (!window.confirm(t("confirmDelete", { username: admin.username }))) return;
    setError(null);
    try {
      await apiFetch(`users/${encodeURIComponent(admin.id)}`, { method: "DELETE" });
      await load();
    } catch (caught) {
      setError(caught instanceof ApiError || caught instanceof Error ? caught.message : t("deleteError"));
    }
  }

  const visible = admins.filter((admin) =>
    `${admin.username} ${admin.email}`.toLocaleLowerCase("vi").includes(search.trim().toLocaleLowerCase("vi")),
  );

  return (
    <div className="relative min-h-screen overflow-hidden bg-[#F8FAFC] text-[#17243D] dark:bg-[#030817] dark:text-slate-100">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_72%_8%,rgba(59,130,246,.08),transparent_34%),radial-gradient(circle_at_45%_100%,rgba(14,165,233,.045),transparent_42%)] dark:bg-[radial-gradient(circle_at_72%_8%,rgba(37,99,235,.18),transparent_34%),radial-gradient(circle_at_45%_100%,rgba(14,165,233,.08),transparent_42%)]" />
      <div className="relative grid min-h-screen lg:grid-cols-[230px_minmax(0,1fr)]">
        <PlatformHubSidebar activeItem="admins" />
        <main className="min-w-0 px-4 py-7 sm:px-7 lg:px-10 lg:py-10">
          <div className="mx-auto w-full max-w-[1300px]">
            <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
              <div>
                <h1 className="text-2xl font-bold tracking-tight text-[#13213A] dark:text-white">{t("pageTitle")}</h1>
                <p className="mt-1 text-sm text-[#64748B] dark:text-slate-400">{t("pageSubtitle")}</p>
              </div>
              {user?.role === "admin" && (
                <div className="flex items-center gap-2">
                  <input
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder={t("searchPlaceholder")}
                    className={`${FIELD_CLASS} max-w-xs`}
                  />
                  <Link
                    href="/admin/users/bulk"
                    className="inline-flex h-11 shrink-0 items-center justify-center rounded-xl border border-[#E5EBF5] bg-white px-4 text-sm font-semibold text-[#52627A] transition hover:bg-[#F1F5FB] dark:border-slate-700 dark:bg-[#111827] dark:text-slate-300 dark:hover:bg-white/5"
                  >
                    {t("bulk.navLink")}
                  </Link>
                </div>
              )}
            </div>

            {user?.role !== "admin" ? (
              <div className="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/20 dark:text-rose-300">{t("noAccess")}</div>
            ) : (
              <div className="grid min-w-0 gap-5 xl:grid-cols-[360px_minmax(0,1fr)]">
                <form onSubmit={createAdmin} className="h-fit rounded-2xl border border-[#E5EBF5] bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-[#111827]">
                  <h2 className="font-bold text-[#17243D] dark:text-white">{t("createTitle")}</h2>
                  <div className="mt-4 space-y-3">
                    <input required minLength={3} maxLength={50} value={form.username} onChange={(event) => setForm({ ...form, username: event.target.value })} placeholder={t("usernamePlaceholder")} className={FIELD_CLASS} />
                    <input required type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} placeholder={t("emailPlaceholder")} className={FIELD_CLASS} />
                    <input required type="password" minLength={8} maxLength={72} value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} placeholder={t("passwordPlaceholder")} className={FIELD_CLASS} />
                    <select value={form.role} onChange={(event) => setForm({ ...form, role: event.target.value as "admin" | "member" })} className={FIELD_CLASS}>
                      <option value="member">{t("roleMember")}</option>
                      <option value="admin">{t("roleAdmin")}</option>
                    </select>
                  </div>
                  <button disabled={saving} className="mt-4 h-11 w-full rounded-xl bg-blue-600 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50">{saving ? t("creating") : t("createSubmit")}</button>
                </form>

                <section className="min-w-0 rounded-2xl border border-[#E5EBF5] bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-[#111827]">
                  <div className="mb-4 flex items-center justify-between"><h2 className="font-bold text-[#17243D] dark:text-white">{t("listTitle")}</h2><span className="text-xs text-slate-500">{t("accountCount", { count: admins.length })}</span></div>
                  {error && <div className="mb-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-700 dark:bg-rose-950/20 dark:text-rose-300">{error}</div>}
                  {loading ? <p className="py-10 text-center text-sm text-slate-500">{t("loading")}</p> : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-sm">
                        <thead className="border-b border-slate-200 text-xs uppercase text-slate-500 dark:border-slate-700"><tr><th className="px-3 py-3">{t("tableAdmin")}</th><th className="px-3 py-3">{t("tableRole")}</th><th className="px-3 py-3">{t("tableLinkedAccounts")}</th><th className="px-3 py-3">{t("tableCreatedAt")}</th><th className="px-3 py-3 text-right">{t("tableActions")}</th></tr></thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {visible.map((admin) => <tr key={admin.id}><td className="px-3 py-4"><p className="font-semibold">{admin.username}</p><p className="text-xs text-slate-500">{admin.email}</p></td><td className="px-3 py-4">{admin.role === "admin" ? t("roleAdmin") : t("roleMember")}</td><td className="px-3 py-4"><div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400"><span>{t("platformFacebook")}: {admin._count?.pageConnections ?? 0}</span><span>{t("platformZalo")}: {admin._count?.zaloAccounts ?? 0}</span><span>{t("platformYoutube")}: {admin._count?.youtubeConnections ?? 0}</span><span>{t("platformTiktok")}: {admin._count?.tiktokAccounts ?? 0}</span></div></td><td className="px-3 py-4 text-slate-500">{new Intl.DateTimeFormat("vi-VN").format(new Date(admin.createdAt))}</td><td className="px-3 py-4 text-right"><div className="flex justify-end gap-1.5"><button onClick={() => { setPasswordDialogError(null); setPasswordTarget(admin); }} className="rounded-lg px-3 py-2 text-xs font-semibold text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-500/10">{t("changePasswordAction")}</button><button onClick={() => void removeAdmin(admin)} className="rounded-lg px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10">{t("deleteAction")}</button></div></td></tr>)}
                        </tbody>
                      </table>
                      {!visible.length && <p className="py-10 text-center text-sm text-slate-500">{t("noMatches")}</p>}
                    </div>
                  )}
                </section>
              </div>
            )}
          </div>
        </main>
      </div>
      <ChangePasswordDialog
        key={passwordTarget?.id ?? "closed"}
        open={passwordTarget !== null}
        username={passwordTarget?.username ?? ""}
        busy={changingPassword}
        error={passwordDialogError}
        onSubmit={(password) => void submitPasswordChange(password)}
        onClose={() => { if (!changingPassword) setPasswordTarget(null); }}
      />
    </div>
  );
}
