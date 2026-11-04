"use client";

import { useTranslations } from "next-intl";
import { LegalSection, LegalShell } from "../legal-shell";

export function TermsContent() {
  const t = useTranslations("legal.terms");

  return (
    <LegalShell title={t("title")} updated={t("updated")}>
      <p>{t("intro")}</p>
      <LegalSection title={t("sections.s1.title")}>
        <p>{t("sections.s1.p1")}</p>
      </LegalSection>
      <LegalSection title={t("sections.s2.title")}>
        <p>{t("sections.s2.p1")}</p>
      </LegalSection>
      <LegalSection title={t("sections.s3.title")}>
        <p>{t("sections.s3.p1")}</p>
      </LegalSection>
      <LegalSection title={t("sections.s4.title")}>
        <p>{t("sections.s4.p1")}</p>
      </LegalSection>
      <LegalSection title={t("sections.s5.title")}>
        <p>{t("sections.s5.p1")}</p>
      </LegalSection>
      <LegalSection title={t("sections.s6.title")}>
        <p>{t("sections.s6.p1")}</p>
      </LegalSection>
      <LegalSection title={t("sections.s7.title")}>
        <p>{t("sections.s7.p1")}</p>
      </LegalSection>
      <LegalSection title={t("sections.s8.title")}>
        <p>
          {t.rich("sections.s8.p1", {
            email: (chunks) => (
              <a className="text-blue-400 hover:text-blue-300" href="mailto:cskh@mcisolutions.com.vn">
                {chunks}
              </a>
            ),
          })}
        </p>
      </LegalSection>
    </LegalShell>
  );
}
