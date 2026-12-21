"use client";

import { use } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { useTranslations } from "next-intl";
import { LogoMark } from "@/app/workspace/components/icons";
import { buttonClass } from "@/app/components/ui-primitives";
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
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-app-canvas px-5 text-app-ink transition-colors">
      <section className="relative w-full max-w-lg rounded-3xl border border-app-border bg-app-surface p-7 text-center shadow-[0_12px_40px_rgba(15,23,42,0.08)] sm:p-10">
        <LogoMark className="mx-auto h-9 w-12" />
        <div
          className="mx-auto mt-7 flex h-20 w-20 items-center justify-center rounded-3xl border text-white"
          style={{
            borderColor: `${platform.glow}80`,
            background: `linear-gradient(145deg, ${platform.glow}, ${platform.color})`,
            boxShadow: `0 12px 30px ${platform.glow}44`,
          }}
        >
          <PlatformIcon icon={platform.icon} className="h-10 w-10" />
        </div>
        <span className="mt-6 inline-flex rounded-full border border-app-primary/25 bg-app-primary-soft px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-app-primary-ink">
          {t("comingSoon")}
        </span>
        <h1 className="mt-4 text-2xl font-bold tracking-[-0.03em] text-app-ink sm:text-3xl">
          {t("workspaceTitle", { name: platform.name })}
        </h1>
        <p className="mx-auto mt-3 max-w-sm text-sm leading-6 text-app-ink-muted">
          {t("description", { name: platform.name })}
        </p>
        <Link href="/platforms" className={buttonClass("primary", "lg", "mt-7")}>
          {t("backToHub")}
        </Link>
      </section>
    </main>
  );
}
