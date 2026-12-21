"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { AuthThemeToggle } from "@/app/components/auth-theme-toggle";
import { LogoMark } from "@/app/workspace/components/icons";

export function LegalShell({
  title,
  updated,
  children,
}: {
  title: string;
  updated: string;
  children: ReactNode;
}) {
  const t = useTranslations("legal.shell");

  return (
    <main className="min-h-screen bg-app-canvas px-4 py-10 text-app-ink transition-colors sm:px-6 sm:py-12">
      <div className="mx-auto mb-5 flex max-w-4xl items-center justify-between gap-3">
        <Link href="/platforms" className="inline-flex items-center gap-2.5 text-sm font-bold text-app-ink">
          <LogoMark className="h-7 w-9 shrink-0" />
          <span>Martech100</span>
        </Link>
        <div className="flex items-center gap-2">
          <Link href="/login" className="rounded-xl border border-app-border bg-app-surface px-3.5 py-2 text-xs font-semibold text-app-ink transition hover:bg-app-muted">
            Đăng nhập
          </Link>
          <AuthThemeToggle />
        </div>
      </div>

      <article className="mx-auto max-w-4xl rounded-3xl border border-app-border bg-app-surface p-6 shadow-[0_8px_32px_rgba(15,23,42,0.06)] sm:p-11">
        <Link href="/about" className="text-sm font-semibold text-app-primary-ink hover:underline">
          {t("backLink")}
        </Link>
        <h1 className="mt-5 text-3xl font-bold tracking-tight text-app-ink sm:text-4xl">{title}</h1>
        <p className="mt-2 text-sm text-app-ink-muted">{t("updatedLabel", { date: updated })}</p>
        <div className="mt-8 space-y-7 leading-7 text-app-ink-muted">{children}</div>
        <footer className="mt-12 flex flex-wrap gap-5 border-t border-app-border pt-6 text-sm font-medium">
          <Link href="/about" className="text-app-primary-ink hover:underline">{t("footerAbout")}</Link>
          <Link href="/terms" className="text-app-primary-ink hover:underline">{t("footerTerms")}</Link>
          <Link href="/privacy" className="text-app-primary-ink hover:underline">{t("footerPrivacy")}</Link>
          <a href="mailto:cskh@mcisolutions.com.vn" className="text-app-primary-ink hover:underline">{t("footerContact")}</a>
        </footer>
      </article>
    </main>
  );
}

export function LegalSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="mb-2 text-xl font-semibold text-app-ink">{title}</h2>
      {children}
    </section>
  );
}
