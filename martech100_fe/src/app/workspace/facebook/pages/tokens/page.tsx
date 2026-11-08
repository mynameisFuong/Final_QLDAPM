"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";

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
    <div className="flex flex-col flex-1 items-center bg-zinc-50 font-sans dark:bg-black">
      <main className="flex w-full max-w-3xl flex-col gap-6 py-24 px-6">
        <Link
          href="/workspace/facebook/pages"
          className="text-sm font-medium text-zinc-600 hover:underline dark:text-zinc-400"
        >
          {t("backToPages")}
        </Link>

        <div className="flex items-center justify-between gap-4">
          <h1 className="text-2xl font-semibold tracking-tight text-black dark:text-zinc-50">
            {t("title")}
          </h1>
          <button
            type="button"
            onClick={loadTokens}
            disabled={loading}
            className="flex h-10 items-center justify-center rounded-full bg-foreground px-5 text-sm font-medium text-background transition-colors hover:bg-[#383838] disabled:opacity-50 dark:hover:bg-[#ccc]"
          >
            {loading ? t("loading") : t("reload")}
          </button>
        </div>

        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          {t("descriptionBefore")}{" "}
          <code className="rounded bg-black/[.06] px-1.5 py-0.5 font-mono text-[0.9em] dark:bg-white/[.08]">
            src/lib/facebook-tokens.ts
          </code>{" "}
          {t("descriptionAfter")}
        </p>

        {error && (
          <p className="rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300">
            {error}
          </p>
        )}

        <div className="overflow-x-auto rounded-xl border border-black/[.08] dark:border-white/[.145]">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead className="bg-black/[.03] text-zinc-600 dark:bg-white/[.06] dark:text-zinc-400">
              <tr>
                <th className="px-4 py-3 font-medium">{t("columnLabel")}</th>
                <th className="px-4 py-3 font-medium">{t("columnEnvVar")}</th>
                <th className="px-4 py-3 font-medium">{t("columnToken")}</th>
                <th className="px-4 py-3 font-medium">{t("columnAccountOwner")}</th>
                <th className="px-4 py-3 font-medium">{t("columnStatus")}</th>
              </tr>
            </thead>
            <tbody>
              {tokens.map((row) => (
                <tr
                  key={row.id}
                  className="border-t border-black/[.08] dark:border-white/[.145]"
                >
                  <td className="px-4 py-3 text-black dark:text-zinc-50">
                    {row.label}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-zinc-600 dark:text-zinc-400">
                    {row.envVar}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-zinc-600 dark:text-zinc-400">
                    {row.maskedToken ?? "—"}
                  </td>
                  <td className="px-4 py-3 text-zinc-600 dark:text-zinc-400">
                    {row.accountName ?? "—"}
                  </td>
                  <td className="px-4 py-3">
                    {row.valid ? (
                      <span className="inline-flex items-center rounded-full bg-green-100 px-2.5 py-1 text-xs font-medium text-green-700 dark:bg-green-950 dark:text-green-300">
                        {t("valid")}
                      </span>
                    ) : (
                      <span
                        title={row.error}
                        className="inline-flex items-center rounded-full bg-red-100 px-2.5 py-1 text-xs font-medium text-red-700 dark:bg-red-950 dark:text-red-300"
                      >
                        {t("invalid")}
                      </span>
                    )}
                  </td>
                </tr>
              ))}

              {!loading && tokens.length === 0 && (
                <tr>
                  <td
                    colSpan={5}
                    className="px-4 py-6 text-center text-sm text-zinc-500 dark:text-zinc-500"
                  >
                    {t("noTokens")}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </main>
    </div>
  );
}
