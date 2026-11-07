"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";

export function AboutContent() {
  const t = useTranslations("legal.about");

  return (
    <main className="flex min-h-screen items-center bg-slate-950 px-5 py-12 text-slate-200">
      <section className="mx-auto w-full max-w-4xl rounded-3xl border border-slate-800 bg-slate-900 p-8 shadow-2xl sm:p-14">
        <p className="text-sm font-semibold uppercase tracking-[0.2em] text-blue-400">{t("brand")}</p>
        <h1 className="mt-4 text-4xl font-bold tracking-tight text-white sm:text-5xl">{t("title")}</h1>
        <p className="mt-6 max-w-3xl text-lg leading-8 text-slate-300">{t("intro")}</p>
        <p className="mt-4 max-w-3xl leading-7 text-slate-400">{t("tiktokNote")}</p>
        <div className="mt-9 flex flex-wrap gap-4">
          <Link href="/login" className="rounded-xl bg-blue-600 px-5 py-3 font-semibold text-white hover:bg-blue-500">
            {t("loginCta")}
          </Link>
          <a href="mailto:cskh@mcisolutions.com.vn" className="rounded-xl border border-slate-700 px-5 py-3 font-semibold hover:bg-slate-800">
            {t("contactCta")}
          </a>
        </div>
        <footer className="mt-12 flex flex-wrap gap-5 border-t border-slate-800 pt-6 text-sm">
          <Link href="/terms" className="text-blue-400 hover:text-blue-300">{t("footerTerms")}</Link>
          <Link href="/privacy" className="text-blue-400 hover:text-blue-300">{t("footerPrivacy")}</Link>
        </footer>
      </section>
    </main>
  );
}
