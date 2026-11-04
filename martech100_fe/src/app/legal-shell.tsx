"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useTranslations } from "next-intl";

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
    <main className="min-h-screen bg-slate-950 px-5 py-12 text-slate-200">
      <article className="mx-auto max-w-4xl rounded-3xl border border-slate-800 bg-slate-900 p-7 shadow-2xl sm:p-12">
        <Link href="/about" className="text-sm font-semibold text-blue-400 hover:text-blue-300">
          {t("backLink")}
        </Link>
        <h1 className="mt-6 text-3xl font-bold tracking-tight text-white sm:text-4xl">{title}</h1>
        <p className="mt-2 text-sm text-slate-400">{t("updatedLabel", { date: updated })}</p>
        <div className="mt-8 space-y-7 leading-7 text-slate-300">{children}</div>
        <footer className="mt-12 flex flex-wrap gap-5 border-t border-slate-800 pt-6 text-sm">
          <Link href="/about" className="text-blue-400 hover:text-blue-300">{t("footerAbout")}</Link>
          <Link href="/terms" className="text-blue-400 hover:text-blue-300">{t("footerTerms")}</Link>
          <Link href="/privacy" className="text-blue-400 hover:text-blue-300">{t("footerPrivacy")}</Link>
          <a href="mailto:cskh@mcisolutions.com.vn" className="text-blue-400 hover:text-blue-300">{t("footerContact")}</a>
        </footer>
      </article>
    </main>
  );
}

export function LegalSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="mb-2 text-xl font-semibold text-white">{title}</h2>
      {children}
    </section>
  );
}
