"use client";

import Link from "next/link";
import { ChangeEvent, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { LuChevronRight } from "react-icons/lu";
import { PlatformHubSidebar } from "@/app/platforms/components/platform-hub-sidebar";
import { useAuth } from "@/context/AuthContext";
import { apiFetch, ApiError } from "@/lib/api-client";
import { downloadWorkbook } from "@/lib/excel-export";
import { csvToUserRows, tableToUserRows } from "./csv";

type Role = "admin" | "member";

type Row = {
  id: string;
  username: string;
  email: string;
  password: string;
  role: Role;
};

type RowResult = { status: "created" | "error"; message?: string };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

let nextId = 0;
function makeRow(): Row {
  nextId += 1;
  return { id: `row-${nextId}`, username: "", email: "", password: "", role: "member" };
}

function emptyRows(count: number) {
  return Array.from({ length: count }, () => makeRow());
}

export function BulkCreateUsersDashboard() {
  const t = useTranslations("adminUsers");
  const { user } = useAuth();
  const [rows, setRows] = useState<Row[]>(() => emptyRows(5));
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [results, setResults] = useState<Record<string, RowResult>>({});
  const fileInputRef = useRef<HTMLInputElement>(null);

  const nonEmptyRows = rows.filter(
    (row) => row.username || row.email || row.password,
  );

  const rowErrors = useMemo(() => {
    const usernameCounts = new Map<string, number>();
    const emailCounts = new Map<string, number>();
    for (const row of nonEmptyRows) {
      if (row.username) usernameCounts.set(row.username, (usernameCounts.get(row.username) ?? 0) + 1);
      if (row.email) emailCounts.set(row.email, (emailCounts.get(row.email) ?? 0) + 1);
    }
    const map = new Map<string, string[]>();
    for (const row of nonEmptyRows) {
      const errors: string[] = [];
      if (row.username.length < 3 || row.username.length > 50) errors.push(t("bulk.errorUsername"));
      if (!EMAIL_RE.test(row.email)) errors.push(t("bulk.errorEmail"));
      if (row.password.length < 8 || row.password.length > 72) errors.push(t("bulk.errorPassword"));
      if ((usernameCounts.get(row.username) ?? 0) > 1 || (emailCounts.get(row.email) ?? 0) > 1) {
        errors.push(t("bulk.errorDuplicateInBatch"));
      }
      map.set(row.id, errors);
    }
    return map;
  }, [nonEmptyRows, t]);

  const submittableRows = nonEmptyRows.filter((row) => (rowErrors.get(row.id) ?? []).length === 0);

  function updateRow(id: string, patch: Partial<Row>) {
    setRows((current) => current.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  }

  function addRow() {
    setRows((current) => [...current, makeRow()]);
  }

  function removeRow(id: string) {
    setRows((current) => (current.length > 1 ? current.filter((row) => row.id !== id) : current));
  }

  function handleDownloadTemplate() {
    downloadWorkbook("mau-nhap-nguoi-dung", [
      {
        name: "Người dùng",
        rows: [
          { username: "user1", email: "user1@example.com", password: "MatKhau123!", role: "member" },
          { username: "user2", email: "user2@example.com", password: "MatKhau456!", role: "admin" },
        ],
      },
    ]);
  }

  function applyParsedRows(parsed: { username: string; email: string; password: string; role: string }[]) {
    if (parsed.length === 0) {
      setImportError(t("bulk.importEmpty"));
      return;
    }
    setRows(
      parsed.map((entry) => ({
        ...makeRow(),
        username: entry.username,
        email: entry.email,
        password: entry.password,
        role: entry.role === "admin" ? "admin" : "member",
      })),
    );
    setResults({});
    setSubmitError(null);
  }

  function handleFileSelected(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setImportError(null);

    const isCsv = /\.csv$/i.test(file.name) || file.type === "text/csv";
    const isExcel =
      /\.xlsx$/i.test(file.name) ||
      file.type === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

    if (isCsv) {
      const reader = new FileReader();
      reader.onload = () => {
        const text = typeof reader.result === "string" ? reader.result : "";
        applyParsedRows(csvToUserRows(text));
      };
      reader.onerror = () => setImportError(t("bulk.importReadError"));
      reader.readAsText(file);
      return;
    }

    if (isExcel) {
      const reader = new FileReader();
      reader.onload = async () => {
        if (!(reader.result instanceof ArrayBuffer)) {
          setImportError(t("bulk.importReadError"));
          return;
        }
        try {
          // Reads an admin-uploaded .xlsx on explicit request, unlike the
          // write-only usage in lib/excel-export.ts — only reachable by an
          // authenticated admin on this internal tool, with cell formulas
          // and HTML parsing disabled to shrink the parser surface a bit.
          const XLSX = await import("xlsx");
          const workbook = XLSX.read(reader.result, {
            type: "array",
            cellFormula: false,
            cellHTML: false,
          });
          const firstSheetName = workbook.SheetNames[0];
          const sheet = firstSheetName ? workbook.Sheets[firstSheetName] : undefined;
          if (!sheet) {
            setImportError(t("bulk.importEmpty"));
            return;
          }
          const table = XLSX.utils.sheet_to_json<string[]>(sheet, {
            header: 1,
            raw: false,
            defval: "",
          });
          applyParsedRows(tableToUserRows(table.map((row) => row.map((cell) => String(cell ?? "")))));
        } catch {
          setImportError(t("bulk.importReadError"));
        }
      };
      reader.onerror = () => setImportError(t("bulk.importReadError"));
      reader.readAsArrayBuffer(file);
      return;
    }

    setImportError(t("bulk.importUnsupportedFormat"));
  }

  async function handleSubmit() {
    if (submittableRows.length === 0) return;
    setSubmitting(true);
    setSubmitError(null);
    setResults({});
    try {
      const payload = await apiFetch<Array<{ index: number; status: "created" | "error"; message?: string }>>(
        "users/bulk",
        {
          method: "POST",
          body: JSON.stringify({
            users: submittableRows.map((row) => ({
              username: row.username,
              email: row.email,
              password: row.password,
              role: row.role,
            })),
          }),
        },
      );
      const byId: Record<string, RowResult> = {};
      payload.forEach((result, position) => {
        const row = submittableRows[position];
        if (!row) return;
        byId[row.id] = { status: result.status, message: result.message };
      });
      setResults(byId);
      setRows((current) => current.filter((row) => byId[row.id]?.status !== "created"));
    } catch (caught) {
      setSubmitError(caught instanceof ApiError || caught instanceof Error ? caught.message : t("bulk.submitError"));
    } finally {
      setSubmitting(false);
    }
  }

  const createdCount = Object.values(results).filter((result) => result.status === "created").length;
  // app-* tokens (globals.css) flip automatically under `.dark`.
  const inputClass =
    "h-10 w-full rounded-lg border border-app-border bg-app-field px-2.5 text-sm text-app-ink outline-none focus:border-blue-400 focus:bg-app-raised";

  return (
    <div className="relative min-h-screen overflow-hidden bg-[#F8FAFC] text-[#17243D] dark:bg-[#030817] dark:text-slate-100">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_72%_8%,rgba(59,130,246,.08),transparent_34%),radial-gradient(circle_at_45%_100%,rgba(14,165,233,.045),transparent_42%)] dark:bg-[radial-gradient(circle_at_72%_8%,rgba(37,99,235,.18),transparent_34%),radial-gradient(circle_at_45%_100%,rgba(14,165,233,.08),transparent_42%)]" />
      <div className="relative grid min-h-screen lg:grid-cols-[230px_minmax(0,1fr)]">
        <PlatformHubSidebar activeItem="admins" activeSubSection="bulk" />
        <main className="min-w-0 px-4 py-7 sm:px-7 lg:px-10 lg:py-10">
          <div className="mx-auto w-full max-w-[1300px]">
            <div className="mb-6">
              <nav
                aria-label="Breadcrumb"
                className="mb-2 flex items-center gap-1.5 text-xs font-medium text-app-ink-muted"
              >
                <Link href="/platforms" className="transition hover:text-app-primary">
                  Martech100
                </Link>
                <LuChevronRight className="size-3.5 opacity-60" aria-hidden="true" />
                <Link href="/admin/users" className="transition hover:text-app-primary">
                  {t("pageTitle")}
                </Link>
                <LuChevronRight className="size-3.5 opacity-60" aria-hidden="true" />
                <span aria-current="page" className="font-semibold text-app-ink">
                  {t("bulk.navLink")}
                </span>
              </nav>
              <h1 className="text-2xl font-bold tracking-tight text-[#13213A] dark:text-white">{t("bulk.pageTitle")}</h1>
              <p className="mt-1 text-sm text-[#64748B] dark:text-slate-400">{t("bulk.pageSubtitle")}</p>
            </div>

            {user?.role !== "admin" ? (
              <div className="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/20 dark:text-rose-300">{t("noAccess")}</div>
            ) : (
              <section className="min-w-0 rounded-2xl border border-[#E5EBF5] bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-[#111827]">
                <div className="mb-4 flex flex-wrap items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                    onChange={handleFileSelected}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex h-10 items-center justify-center rounded-xl border border-app-border bg-app-surface px-4 text-sm font-semibold text-app-ink transition hover:bg-app-muted"
                  >
                    {t("bulk.importButton")}
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadTemplate}
                    className="inline-flex h-10 items-center justify-center rounded-xl border border-app-border bg-app-surface px-4 text-sm font-semibold text-app-ink-muted transition hover:bg-app-muted hover:text-app-ink"
                  >
                    {t("bulk.downloadTemplate")}
                  </button>
                  <span className="text-xs text-[#71819A] dark:text-slate-400">{t("bulk.importHint")}</span>
                </div>
                {importError && <div className="mb-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-700 dark:bg-rose-950/20 dark:text-rose-300">{importError}</div>}
                {submitError && <div className="mb-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-700 dark:bg-rose-950/20 dark:text-rose-300">{submitError}</div>}
                {createdCount > 0 && (
                  <div className="mb-4 rounded-xl bg-emerald-50 p-3 text-sm font-medium text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">
                    {t("bulk.createdSummary", { count: createdCount })}
                  </div>
                )}

                <div className="overflow-x-auto">
                  <table className="w-full min-w-[760px] text-left text-sm">
                    <thead className="border-b border-slate-200 text-xs uppercase text-slate-500 dark:border-slate-700">
                      <tr>
                        <th className="w-10 px-2 py-3">#</th>
                        <th className="px-2 py-3">{t("usernamePlaceholder")}</th>
                        <th className="px-2 py-3">{t("emailPlaceholder")}</th>
                        <th className="px-2 py-3">{t("newPasswordPlaceholder")}</th>
                        <th className="w-32 px-2 py-3">{t("tableRole")}</th>
                        <th className="px-2 py-3">{t("bulk.tableStatus")}</th>
                        <th className="w-10 px-2 py-3" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {rows.map((row, index) => {
                        const errors = rowErrors.get(row.id) ?? [];
                        const result = results[row.id];
                        const isEmpty = !row.username && !row.email && !row.password;
                        return (
                          <tr key={row.id}>
                            <td className="px-2 py-2 text-slate-400">{index + 1}</td>
                            <td className="px-2 py-2">
                              <input
                                value={row.username}
                                onChange={(event) => updateRow(row.id, { username: event.target.value })}
                                placeholder={t("usernamePlaceholder")}
                                maxLength={50}
                                className={inputClass}
                              />
                            </td>
                            <td className="px-2 py-2">
                              <input
                                value={row.email}
                                onChange={(event) => updateRow(row.id, { email: event.target.value })}
                                placeholder={t("emailPlaceholder")}
                                type="email"
                                className={inputClass}
                              />
                            </td>
                            <td className="px-2 py-2">
                              <input
                                value={row.password}
                                onChange={(event) => updateRow(row.id, { password: event.target.value })}
                                placeholder={t("newPasswordPlaceholder")}
                                maxLength={72}
                                className={inputClass}
                              />
                            </td>
                            <td className="px-2 py-2">
                              <select
                                aria-label={t("tableRole")}
                                value={row.role}
                                onChange={(event) => updateRow(row.id, { role: event.target.value as Role })}
                                className={inputClass}
                              >
                                <option value="member">{t("roleMember")}</option>
                                <option value="admin">{t("roleAdmin")}</option>
                              </select>
                            </td>
                            <td className="px-2 py-2">
                              {result ? (
                                result.status === "created" ? (
                                  <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">{t("bulk.statusCreated")}</span>
                                ) : (
                                  <span className="text-xs font-semibold text-rose-600 dark:text-rose-400">{result.message || t("bulk.statusError")}</span>
                                )
                              ) : isEmpty ? null : errors.length > 0 ? (
                                <span className="text-xs text-rose-600 dark:text-rose-400">{errors.join(" · ")}</span>
                              ) : (
                                <span className="text-xs text-slate-400">{t("bulk.statusPending")}</span>
                              )}
                            </td>
                            <td className="px-2 py-2 text-right">
                              <button
                                type="button"
                                onClick={() => removeRow(row.id)}
                                disabled={rows.length === 1}
                                className="rounded-lg px-2 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-40 dark:hover:bg-rose-500/10"
                                aria-label={t("deleteAction")}
                              >
                                ✕
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <button
                  type="button"
                  onClick={addRow}
                  className="mt-3 h-10 rounded-xl border border-dashed border-slate-300 px-4 text-sm font-semibold text-[#52627A] transition hover:bg-[#F1F5FB] dark:border-slate-700 dark:text-slate-300 dark:hover:bg-white/5"
                >
                  {t("bulk.addRow")}
                </button>

                <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4 dark:border-slate-800">
                  <span className="text-xs text-[#71819A] dark:text-slate-400">{t("bulk.validCount", { valid: submittableRows.length, total: nonEmptyRows.length })}</span>
                  <button
                    onClick={() => void handleSubmit()}
                    disabled={submitting || submittableRows.length === 0}
                    className="h-11 rounded-xl bg-blue-600 px-6 text-sm font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {submitting ? t("bulk.submitting") : t("bulk.submit", { count: submittableRows.length })}
                  </button>
                </div>
              </section>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
