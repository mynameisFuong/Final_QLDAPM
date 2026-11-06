"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { LogoMark } from "@/app/workspace/components/icons";
import { PlatformIcon } from "@/app/platforms/components/platform-icon";

export default function OmnichannelPage() {
  const t = useTranslations("inbox.omnichannel");
  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#060B18] px-5 text-white">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_42%,rgba(14,165,233,.24),transparent_35%),linear-gradient(rgba(41,89,145,.08)_1px,transparent_1px),linear-gradient(90deg,rgba(41,89,145,.08)_1px,transparent_1px)] bg-[size:auto,42px_42px,42px_42px]" />
      <section className="relative w-full max-w-xl rounded-3xl border border-cyan-300/20 bg-[#0A1426]/85 p-7 text-center shadow-[0_30px_90px_rgba(0,0,0,.45)] backdrop-blur-xl sm:p-10">
        <LogoMark className="mx-auto h-9 w-12" />
        <div className="mx-auto mt-7 flex h-24 w-24 items-center justify-center rounded-[28px] border border-cyan-300/60 bg-cyan-400/15 text-cyan-100 shadow-[0_0_55px_rgba(34,211,238,.32)]">
          <PlatformIcon icon="channels" className="h-12 w-12" />
        </div>
        <span className="mt-7 inline-flex rounded-full border border-cyan-300/20 bg-cyan-400/10 px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-cyan-200">
          {t("previewBadge")}
        </span>
        <h1 className="mt-4 text-3xl font-bold tracking-[-0.04em]">{t("allChannels")}</h1>
        <p className="mx-auto mt-3 max-w-md text-sm leading-6 text-slate-400">
          {t("description")}
        </p>
        <Link href="/platforms" className="mt-7 inline-flex h-11 items-center justify-center rounded-xl bg-cyan-600 px-5 text-sm font-semibold shadow-[0_10px_25px_rgba(8,145,178,.28)] transition hover:bg-cyan-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-300">
          {t("backToHub")}
        </Link>
      </section>
    </main>
  );
}
