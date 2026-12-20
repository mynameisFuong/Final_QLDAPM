"use client";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useOrganization } from "@/context/OrganizationContext";
import { videoPanel, videoButton, videoUi } from "../workspace-ui";
export function TikTokOrganizationPanel() {
  const t = useTranslations("workspaceTiktok.unified");
  const { activeOrg: data, loading } = useOrganization();
  return (
    <section className={videoPanel}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className={`font-bold ${videoUi.textPrimary}`}>
          {data?.organization?.name ?? t("organization")}
        </h2>
        <Link href="/settings?tab=organizations" className={videoButton}>
          {t("manageOrganization")}
        </Link>
      </div>
      {loading ? (
        <p className={`text-sm ${videoUi.textMuted}`}>{t("loading")}</p>
      ) : data?.organization ? (
        <>
          <h3 className={`mb-3 text-sm ${videoUi.textMuted}`}>{t("members")}</h3>
          <ul className={videoUi.textPrimary}>
            {data.members?.map((member) => (
              <li
                key={member.userId}
                className={`flex flex-wrap justify-between gap-3 border-t py-3 text-sm first:border-t-0 ${videoUi.divider}`}
              >
                <span>{member.username || member.email || member.userId}</span>
                <span className={videoUi.textMuted}>{member.role}</span>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className={`text-sm ${videoUi.textMuted}`}>{t("noOrganization")}</p>
      )}
    </section>
  );
}
