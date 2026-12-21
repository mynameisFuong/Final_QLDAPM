"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { RefreshCw } from "lucide-react";
import { DashboardShell } from "@/app/components/dashboard-shell";
import { PageHeader, ErrorState } from "@/app/workspace/components";
import { buttonClass } from "@/app/components/ui-primitives";

type TokenRow = {
  id: string;
  label: string;
  envVar: string;
  maskedToken: string | null;
  valid: boolean;
  accountName?: string;
  error?: string;
};

export default function TokensPage() {
  const t = useTranslations("channels.tokensPage");
  const [tokens, setTokens] = useState<TokenRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");

  const loadTokens = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/facebook/tokens", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error ?? t("genericError"));
      }
      setTokens(json.tokens ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("genericError"));
      setTokens([]);
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch on mount
    loadTokens();
  }, [loadTokens]);

  return (
    <DashboardShell
      platform="facebook"
      activeItem="fanpage"
      searchValue={query}
      onSearchChange={setQuery}
      mobileTitle={t("title")}
    >
      <main className="mx-auto flex w-full max-w-[1160px] flex-col gap-5 px-4 py-6 sm:px-6">
        <PageHeader
          title={t("title")}
          description={`${t("descriptionBefore")} src/lib/facebook-tokens.ts ${t("descriptionAfter")}`}
          breadcrumbs={[
            { label: "Martech100", href: "/platforms" },
            { label: "Facebook", href: "/workspace/facebook" },
            { label: "Fanpage", href: "/workspace/facebook/pages" },
            { label: t("title") },
          ]}
          actions={
            <button
              type="button"
              onClick={loadTokens}
              disabled={loading}
              className={buttonClass("primary", "sm")}
            >
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
              {loading ? t("loading") : t("reload")}
            </button>
          }
        />

        {error && <ErrorState description={error} />}

        <div className="overflow-x-auto rounded-2xl border border-app-border bg-app-surface shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead className="border-b border-app-border bg-app-canvas/60 text-xs font-semibold uppercase tracking-wide text-app-ink-muted">
              <tr>
                <th className="px-4 py-3">{t("columnLabel")}</th>
                <th className="px-4 py-3">{t("columnEnvVar")}</th>
                <th className="px-4 py-3">{t("columnToken")}</th>
                <th className="px-4 py-3">{t("columnAccountOwner")}</th>
                <th className="px-4 py-3">{t("columnStatus")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-app-border">
              {tokens.map((row) => (
                <tr key={row.id} className="transition hover:bg-app-muted/40">
                  <td className="px-4 py-3 font-medium text-app-ink">{row.label}</td>
                  <td className="px-4 py-3 font-mono text-xs text-app-ink-muted">{row.envVar}</td>
                  <td className="px-4 py-3 font-mono text-xs text-app-ink-muted">{row.maskedToken ?? "—"}</td>
                  <td className="px-4 py-3 text-app-ink-muted">{row.accountName ?? "—"}</td>
                  <td className="px-4 py-3">
                    {row.valid ? (
                      <span className="inline-flex items-center rounded-full bg-app-success-soft px-2.5 py-0.5 text-xs font-semibold text-app-success">
                        {t("valid")}
                      </span>
                    ) : (
                      <span
                        title={row.error}
                        className="inline-flex items-center rounded-full bg-app-danger-soft px-2.5 py-0.5 text-xs font-semibold text-app-danger"
                      >
                        {t("invalid")}
                      </span>
                    )}
                  </td>
                </tr>
              ))}

              {!loading && tokens.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-sm text-app-ink-muted">
                    {t("noTokens")}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </main>
    </DashboardShell>
  );
}
