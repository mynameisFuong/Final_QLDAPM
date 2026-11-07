"use client";

import { use } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { useTranslations } from "next-intl";
import { LogoMark } from "@/app/workspace/components/icons";
import { PlatformIcon } from "@/app/platforms/components/platform-icon";
import { getPlatform } from "@/app/platforms/platforms.config";

export default function PlatformPlaceholderPage({
  params,
}: {
  params: Promise<{ platform: string }>;
}) {
  const { platform: platformId } = use(params);
  const platform = getPlatform(platformId);
  const t = useTranslations("workspaceShared.platformPlaceholder");
  if (!platform || platform.enabled) notFound();

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#060B18] px-5 text-white">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_38%,rgba(37,99,235,.22),transparent_34%),linear-gradient(rgba(41,89,145,.08)_1px,transparent_1px),linear-gradient(90deg,rgba(41,89,145,.08)_1px,transparent_1px)] bg-[size:auto,42px_42px,42px_42px]" />
      <section className="relative w-full max-w-lg rounded-3xl border border-sky-300/20 bg-[#0A1426]/85 p-7 text-center shadow-[0_30px_90px_rgba(0,0,0,.45)] backdrop-blur-xl sm:p-10">
        <LogoMark className="mx-auto h-9 w-12" />
        <div
          className="mx-auto mt-7 flex h-24 w-24 items-center justify-center rounded-[28px] border text-white"
          style={{
            borderColor: `${platform.glow}AA`,
            background: `linear-gradient(145deg, ${platform.glow}, ${platform.color})`,
            boxShadow: `0 0 55px ${platform.glow}66`,
          }}
        >
          <PlatformIcon icon={platform.icon} className="h-12 w-12" />
        </div>
        <span className="mt-7 inline-flex rounded-full border border-blue-300/20 bg-blue-400/10 px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-blue-200">
          {t("comingSoon")}
        </span>
        <h1 className="mt-4 text-3xl font-bold tracking-[-0.04em]">{t("workspaceTitle", { name: platform.name })}</h1>
        <p className="mx-auto mt-3 max-w-sm text-sm leading-6 text-slate-400">
          {t("description", { name: platform.name })}
        </p>
        <Link href="/platforms" className="mt-7 inline-flex h-11 items-center justify-center rounded-xl bg-blue-600 px-5 text-sm font-semibold shadow-[0_10px_25px_rgba(37,99,235,.3)] transition hover:bg-blue-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-400">
          {t("backToHub")}
        </Link>
      </section>
    </main>
  );
}
