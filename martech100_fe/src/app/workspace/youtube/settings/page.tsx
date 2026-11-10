"use client";

import Link from "next/link";
import { DashboardShell } from "@/app/components/dashboard-shell";
import { OrganizationsTab } from "@/app/settings/organizations-tab";

export default function YouTubeSettingsPage() {
  return (
    <DashboardShell
      platform="youtube"
      activeItem="youtube-settings"
      searchValue=""
      onSearchChange={() => {}}
      searchPlaceholder="Cài đặt YouTube"
      mobileTitle="Cài đặt YouTube"
    >
      <main className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6">
        <nav aria-label="Breadcrumb" className="mb-2 text-xs text-[#71819A]">
          <Link href="/workspace/youtube" className="hover:text-red-600">YouTube</Link> / Cài đặt
        </nav>
        <h1 className="text-[28px] font-bold tracking-tight text-[#13213A] dark:text-white">Cài đặt YouTube</h1>
        <p className="mb-6 mt-1 text-sm text-[#64748B] dark:text-slate-400">Quản lý tổ chức và các thành viên làm việc với YouTube.</p>
        <div className="flex flex-col gap-6 md:flex-row">
          <nav aria-label="Mục cài đặt YouTube" className="md:w-56 md:shrink-0">
            <span aria-current="page" className="block rounded-xl bg-[#F97316] px-4 py-2.5 text-[13px] font-semibold text-white shadow-[0_8px_18px_rgba(249,115,22,0.22)]">Tổ chức</span>
          </nav>
          <div className="min-w-0 flex-1"><OrganizationsTab platform="youtube" /></div>
        </div>
      </main>
    </DashboardShell>
  );
}
