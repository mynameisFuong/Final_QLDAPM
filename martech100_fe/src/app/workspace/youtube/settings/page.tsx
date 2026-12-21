"use client";

import { DashboardShell } from "@/app/components/dashboard-shell";
import { OrganizationsTab } from "@/app/settings/organizations-tab";
import { VideoPageHeader } from "@/app/workspace/video-shared";

export default function YouTubeSettingsPage() {
  return (
    <DashboardShell
      platform="youtube"
      activeItem="youtube-settings"
      searchValue=""
      onSearchChange={() => undefined}
      showSearch={false}
      mobileTitle="Cài đặt YouTube"
    >
      <main className="mx-auto w-full max-w-[1200px] px-4 py-6 sm:px-6">
        <VideoPageHeader
          breadcrumbs={[
            { label: "Martech100", href: "/platforms" },
            { label: "YouTube", href: "/workspace/youtube" },
            { label: "Cài đặt" },
          ]}
          title="Cài đặt YouTube"
          description="Quản lý tổ chức và các thành viên làm việc với YouTube."
        />
        <div className="flex flex-col gap-6 md:flex-row">
          <nav aria-label="Mục cài đặt YouTube" className="md:w-56 md:shrink-0">
            <span
              aria-current="page"
              className="block rounded-xl bg-app-primary px-4 py-2.5 text-[13px] font-semibold text-white shadow-[0_4px_12px_rgba(37,99,235,0.22)]"
            >
              Tổ chức
            </span>
          </nav>
          <div className="min-w-0 flex-1">
            <OrganizationsTab platform="youtube" />
          </div>
        </div>
      </main>
    </DashboardShell>
  );
}
