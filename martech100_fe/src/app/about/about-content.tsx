"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { AuthThemeToggle } from "@/app/components/auth-theme-toggle";
import { buttonClass } from "@/app/components/ui-primitives";
import { LogoMark } from "@/app/workspace/components/icons";

export function AboutContent() {
  const t = useTranslations("legal.about");

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-app-canvas px-4 py-12 text-app-ink transition-colors sm:px-6">
      <div className="mb-5 flex w-full max-w-4xl items-center justify-between gap-3">
        <Link href="/platforms" className="inline-flex items-center gap-2.5 text-sm font-bold text-app-ink">
          <LogoMark className="h-7 w-9 shrink-0" />
          <span>Martech100</span>
        </Link>
        <AuthThemeToggle />
      </div>

      <section className="mx-auto w-full max-w-4xl rounded-3xl border border-app-border bg-app-surface p-7 shadow-[0_8px_32px_rgba(15,23,42,0.06)] sm:p-12">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-app-primary-ink">{t("brand")}</p>
        <h1 className="mt-3 text-3xl font-bold tracking-tight text-app-ink sm:text-5xl">{t("title")}</h1>
        <p className="mt-5 max-w-3xl text-base leading-7 text-app-ink-muted sm:text-lg">{t("intro")}</p>
        <p className="mt-4 max-w-3xl text-sm leading-6 text-app-ink-muted">{t("tiktokNote")}</p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link href="/login" className={buttonClass("primary", "lg")}>
            {t("loginCta")}
          </Link>
          <a href="mailto:cskh@mcisolutions.com.vn" className={buttonClass("secondary", "lg")}>
            {t("contactCta")}
          </a>
        </div>
        <footer className="mt-10 flex flex-wrap gap-5 border-t border-app-border pt-6 text-sm font-medium">
          <Link href="/terms" className="text-app-primary-ink hover:underline">{t("footerTerms")}</Link>
          <Link href="/privacy" className="text-app-primary-ink hover:underline">{t("footerPrivacy")}</Link>
        </footer>
      </section>
    </main>
  );
}
