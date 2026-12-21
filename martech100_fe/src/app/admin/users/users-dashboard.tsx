"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { LuSearch, LuShieldCheck, LuUserRound, LuUsers } from "react-icons/lu";
import { HubPageShell, buttonClass } from "@/app/components/ui-primitives";
import { ConfirmDialog } from "@/app/settings/confirm-dialog";
import { useAuth } from "@/context/AuthContext";
import { apiFetch, ApiError } from "@/lib/api-client";
import { ChangePasswordDialog } from "./change-password-dialog";

const FIELD_CLASS =
  "h-10 w-full rounded-xl border border-app-border bg-app-field px-3 text-sm text-app-ink outline-none transition focus:border-app-primary focus:ring-2 focus:ring-app-primary/15";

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
  const [deleteTarget, setDeleteTarget] = useState<ManagedUser | null>(null);
  const [deleting, setDeleting] = useState(false);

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

  async function confirmRemoveAdmin() {
    if (!deleteTarget) return;
    setDeleting(true);
    setError(null);
    try {
      await apiFetch(`users/${encodeURIComponent(deleteTarget.id)}`, { method: "DELETE" });
      setDeleteTarget(null);
      await load();
    } catch (caught) {
      setError(caught instanceof ApiError || caught instanceof Error ? caught.message : t("deleteError"));
    } finally {
      setDeleting(false);
    }
  }

  const visible = admins.filter((admin) =>
    `${admin.username} ${admin.email}`.toLocaleLowerCase("vi").includes(search.trim().toLocaleLowerCase("vi")),
  );

  return (
    <HubPageShell
      activeItem="admins"
      activeSubSection="list"
      title={t("pageTitle")}
      description={t("pageSubtitle")}
      icon={LuUsers}
      maxWidth="max-w-[1360px]"
      actions={
        user?.role === "admin" ? (
          <div className="flex flex-wrap items-center gap-2">
            <label className="relative block">
              <span className="sr-only">{t("searchPlaceholder")}</span>
              <LuSearch className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-app-ink-muted" aria-hidden="true" />
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={t("searchPlaceholder")}
                className={`${FIELD_CLASS} w-[230px] pl-9`}
              />
            </label>
          </div>
        ) : undefined
      }
    >
      {user?.role !== "admin" ? (
        <div className="rounded-2xl border border-rose-300 bg-app-danger-soft p-5 text-sm text-app-danger">
          {t("noAccess")}
        </div>
      ) : (
        <div className="grid min-w-0 gap-5 xl:grid-cols-[360px_minmax(0,1fr)]">
          <form
            onSubmit={createAdmin}
            className="h-fit rounded-2xl border border-app-border bg-app-surface p-5 shadow-[0_2px_12px_rgba(15,23,42,0.04)]"
          >
            <h2 className="text-[15.5px] font-bold text-app-ink">{t("createTitle")}</h2>
            <p className="mt-1 text-xs text-app-ink-muted">
              Điền thông tin bên dưới để cấp tài khoản mới trong hệ thống.
            </p>
            <div className="mt-4 space-y-3">
              <div>
                <label htmlFor="admin-create-username" className="mb-1 block text-xs font-semibold text-app-ink-muted">
                  Tên đăng nhập
                </label>
                <input
                  id="admin-create-username"
                  required
                  minLength={3}
                  maxLength={50}
                  value={form.username}
                  onChange={(event) => setForm({ ...form, username: event.target.value })}
                  placeholder={t("usernamePlaceholder")}
                  className={FIELD_CLASS}
                />
              </div>
              <div>
                <label htmlFor="admin-create-email" className="mb-1 block text-xs font-semibold text-app-ink-muted">
                  Email
                </label>
                <input
                  id="admin-create-email"
                  required
                  type="email"
                  value={form.email}
                  onChange={(event) => setForm({ ...form, email: event.target.value })}
                  placeholder={t("emailPlaceholder")}
                  className={FIELD_CLASS}
                />
              </div>
              <div>
                <label htmlFor="admin-create-password" className="mb-1 block text-xs font-semibold text-app-ink-muted">
                  Mật khẩu (tối thiểu 8 ký tự)
                </label>
                <input
                  id="admin-create-password"
                  required
                  type="password"
                  minLength={8}
                  maxLength={72}
                  value={form.password}
                  onChange={(event) => setForm({ ...form, password: event.target.value })}
                  placeholder={t("passwordPlaceholder")}
                  className={FIELD_CLASS}
                />
              </div>
              <div>
                <label htmlFor="admin-create-role" className="mb-1 block text-xs font-semibold text-app-ink-muted">
                  Vai trò
                </label>
                <select
                  id="admin-create-role"
                  value={form.role}
                  onChange={(event) => setForm({ ...form, role: event.target.value as "admin" | "member" })}
                  className={FIELD_CLASS}
                >
                  <option value="member">{t("roleMember")}</option>
                  <option value="admin">{t("roleAdmin")}</option>
                </select>
              </div>
            </div>
            <button
              type="submit"
              disabled={saving}
              className={buttonClass("primary", "md", "mt-4 w-full")}
            >
              {saving ? t("creating") : t("createSubmit")}
            </button>
          </form>

          <section className="min-w-0 rounded-2xl border border-app-border bg-app-surface p-5 shadow-[0_2px_12px_rgba(15,23,42,0.04)]">
            <div className="mb-4 flex items-center justify-between gap-2">
              <h2 className="text-[15.5px] font-bold text-app-ink">{t("listTitle")}</h2>
              <span className="rounded-full bg-app-muted px-2.5 py-0.5 text-xs font-semibold text-app-ink-muted tabular-nums">
                {t("accountCount", { count: admins.length })}
              </span>
            </div>
            {error && (
              <div role="alert" className="mb-4 rounded-xl border border-rose-300 bg-app-danger-soft p-3 text-sm text-app-danger">
                {error}
              </div>
            )}
            {loading ? (
              <p className="py-10 text-center text-sm text-app-ink-muted">{t("loading")}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-app-border text-xs font-semibold uppercase tracking-wide text-app-ink-muted">
                    <tr>
                      <th className="px-3 py-3">{t("tableAdmin")}</th>
                      <th className="px-3 py-3">{t("tableRole")}</th>
                      <th className="px-3 py-3">{t("tableLinkedAccounts")}</th>
                      <th className="px-3 py-3">{t("tableCreatedAt")}</th>
                      <th className="px-3 py-3 text-right">{t("tableActions")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-app-border">
                    {visible.map((admin) => (
                      <tr key={admin.id} className="transition hover:bg-app-muted/40">
                        <td className="px-3 py-3.5">
                          <p className="font-semibold text-app-ink">{admin.username}</p>
                          <p className="text-xs text-app-ink-muted">{admin.email}</p>
                        </td>
                        <td className="px-3 py-3.5">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                              admin.role === "admin"
                                ? "bg-app-primary-soft text-app-primary-ink"
                                : "bg-app-muted text-app-ink-muted"
                            }`}
                          >
                            {admin.role === "admin" ? (
                              <LuShieldCheck className="h-3 w-3" aria-hidden="true" />
                            ) : (
                              <LuUserRound className="h-3 w-3" aria-hidden="true" />
                            )}
                            {admin.role === "admin" ? t("roleAdmin") : t("roleMember")}
                          </span>
                        </td>
                        <td className="px-3 py-3.5">
                          <div className="flex flex-wrap gap-1.5 text-[11.5px] font-medium text-app-ink-muted">
                            <span className="rounded-md border border-app-border bg-app-canvas px-2 py-0.5 tabular-nums">
                              {t("platformFacebook")}: {admin._count?.pageConnections ?? 0}
                            </span>
                            <span className="rounded-md border border-app-border bg-app-canvas px-2 py-0.5 tabular-nums">
                              {t("platformZalo")}: {admin._count?.zaloAccounts ?? 0}
                            </span>
                            <span className="rounded-md border border-app-border bg-app-canvas px-2 py-0.5 tabular-nums">
                              {t("platformYoutube")}: {admin._count?.youtubeConnections ?? 0}
                            </span>
                            <span className="rounded-md border border-app-border bg-app-canvas px-2 py-0.5 tabular-nums">
                              {t("platformTiktok")}: {admin._count?.tiktokAccounts ?? 0}
                            </span>
                          </div>
                        </td>
                        <td className="px-3 py-3.5 text-xs text-app-ink-muted tabular-nums">
                          {new Intl.DateTimeFormat("vi-VN").format(new Date(admin.createdAt))}
                        </td>
                        <td className="px-3 py-3.5 text-right">
                          <div className="flex justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setPasswordDialogError(null);
                                setPasswordTarget(admin);
                              }}
                              className={buttonClass("secondary", "sm")}
                            >
                              {t("changePasswordAction")}
                            </button>
                            <button
                              type="button"
                              disabled={admin.id === user?.id}
                              title={admin.id === user?.id ? "Không thể tự xóa tài khoản đang đăng nhập" : undefined}
                              onClick={() => setDeleteTarget(admin)}
                              className={buttonClass("danger", "sm")}
                            >
                              {t("deleteAction")}
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!visible.length && (
                  <p className="py-10 text-center text-sm text-app-ink-muted">{t("noMatches")}</p>
                )}
              </div>
            )}
          </section>
        </div>
      )}

      <ChangePasswordDialog
        key={passwordTarget?.id ?? "closed"}
        open={passwordTarget !== null}
        username={passwordTarget?.username ?? ""}
        busy={changingPassword}
        error={passwordDialogError}
        onSubmit={(password) => void submitPasswordChange(password)}
        onClose={() => { if (!changingPassword) setPasswordTarget(null); }}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Xóa người dùng?"
        description={t("confirmDelete", { username: deleteTarget?.username ?? "" })}
        confirmLabel={t("deleteAction")}
        destructive
        busy={deleting}
        onConfirm={() => void confirmRemoveAdmin()}
        onCancel={() => { if (!deleting) setDeleteTarget(null); }}
      />
    </HubPageShell>
  );
}
