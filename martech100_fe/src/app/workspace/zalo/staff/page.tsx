"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { ShieldCheck, UserCog, UsersRound } from "lucide-react";
import {
  EmptyState,
  LoadingState,
  StatCard,
} from "@/app/workspace/components";
import { useOrganization } from "@/context/OrganizationContext";
import { ZaloWorkspaceScaffold } from "../zalo-workspace-scaffold";

export default function ZaloStaffPage() {
  const t = useTranslations("workspaceZaloDashboard.staff");
  return (
    <ZaloWorkspaceScaffold
      activeItem="overview"
      title={t("title")}
      description={t("description")}
      searchPlaceholder={t("searchPlaceholder")}
    >
      {(query) => <StaffContent query={query} />}
    </ZaloWorkspaceScaffold>
  );
}

function StaffContent({ query }: { query: string }) {
  const t = useTranslations("workspaceZaloDashboard.staff");
  const { activeOrg: organization, loading } = useOrganization();

  const filteredMembers = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return (organization?.members ?? []).filter((member) => {
      if (!needle) return true;
      return [member.username, member.email, member.role]
        .filter(Boolean)
        .some((value) => value!.toLowerCase().includes(needle));
    });
  }, [organization, query]);

  if (loading) return <LoadingState title={t("loading")} />;
  if (!organization || organization.members.length === 0) {
    return (
      <EmptyState
        title={t("emptyTitle")}
        description={t("emptyDescription")}
      />
    );
  }

  const adminCount = organization.members.filter((member) => member.role === "ADMIN").length;

  return (
    <div className="space-y-5">
      <section aria-label={t("statsAriaLabel")} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard
          label={t("totalStaff")}
          value={organization.members.length}
          hint={t("totalStaffHint", { orgName: organization.organization.name })}
          icon={UsersRound}
        />
        <StatCard
          label={t("admins")}
          value={adminCount}
          hint={t("adminsHint")}
          icon={ShieldCheck}
        />
        <StatCard
          label={t("assignedConversations")}
          value="—"
          hint={t("assignedConversationsHint")}
          icon={UserCog}
        />
      </section>

      <section className="overflow-hidden rounded-2xl border border-[#E5EBF5] bg-white dark:border-slate-800 dark:bg-[#111827]">
        <div className="flex items-center justify-between gap-3 border-b border-[#E5EBF5] px-4 py-3 dark:border-slate-800 sm:px-5">
          <div>
            <h2 className="text-[15px] font-bold text-[#17243D] dark:text-slate-100">{t("listTitle")}</h2>
            <p className="mt-0.5 text-[11px] text-[#71819A] dark:text-slate-400">
              {t("matchingCount", { count: filteredMembers.length })}
            </p>
          </div>
        </div>
        {filteredMembers.length === 0 ? (
          <div className="p-4">
            <EmptyState compact title={t("notFound")} />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left">
              <thead className="border-b border-[#E5EBF5] bg-[#F8FAFD] text-[11px] uppercase tracking-wide text-[#71819A] dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-400">
                <tr>
                  <th className="px-5 py-3 font-semibold">{t("colStaff")}</th>
                  <th className="px-5 py-3 font-semibold">{t("colRole")}</th>
                  <th className="px-5 py-3 font-semibold">{t("colAssigned")}</th>
                  <th className="px-5 py-3 font-semibold">{t("colResponsePerformance")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2F7] dark:divide-slate-800">
                {filteredMembers.map((member) => (
                  <tr key={member.userId} className="hover:bg-[#F8FAFD] dark:hover:bg-white/[0.03]">
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-3">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#E8F2FF] text-[12px] font-bold text-[#1877F2] dark:bg-blue-500/15 dark:text-blue-300">
                          {(member.username ?? member.email ?? "?").charAt(0).toUpperCase()}
                        </span>
                        <span className="min-w-0">
                          <span className="block truncate text-[13px] font-semibold text-[#17243D] dark:text-slate-100">
                            {member.username ?? t("unnamed")}
                          </span>
                          <span className="mt-0.5 block truncate text-[11px] text-[#71819A] dark:text-slate-400">
                            {member.email ?? t("noEmail")}
                          </span>
                        </span>
                      </div>
                    </td>
                    <td className="px-5 py-3.5">
                      <span className="rounded-full bg-[#EDF4FF] px-2.5 py-1 text-[10px] font-semibold text-[#1877F2] dark:bg-blue-500/10 dark:text-blue-300">
                        {member.role === "ADMIN" ? t("roleAdmin") : t("roleStaff")}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-[12px] text-[#94A3B8]">{t("noData")}</td>
                    <td className="px-5 py-3.5 text-[12px] text-[#94A3B8]">{t("noData")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <EmptyState
        compact
        title={t("wipTitle")}
        description={t("wipDescription")}
      />
    </div>
  );
}

