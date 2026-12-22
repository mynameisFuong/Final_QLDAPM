"use client";

import type { ReactNode } from "react";
import { useUrlFilterState, textFilterCodec } from "@/lib/use-url-filter-state";
import { DashboardShell } from "@/app/components/dashboard-shell";
import { PageHeader } from "@/app/workspace/components";
import type { WorkspaceNavId } from "@/app/workspace/workspace-nav";

export function ZaloWorkspaceScaffold({
  activeItem,
  title,
  description,
  searchPlaceholder,
  children,
}: {
  activeItem: WorkspaceNavId;
  title: string;
  description: string;
  searchPlaceholder: string;
  children: (query: string, onQueryChange: (value: string) => void) => ReactNode;
}) {
  const [query, setQuery] = useUrlFilterState("q", "", textFilterCodec);

  return (
    <DashboardShell
      platform="zalo"
      activeItem={activeItem}
      searchValue={query}
      onSearchChange={setQuery}
      searchPlaceholder={searchPlaceholder}
      mobileTitle={title}
    >
      <main className="mx-auto w-full max-w-[1500px] px-4 py-5 sm:px-6 sm:py-6 lg:px-7">
        <PageHeader
          breadcrumbs={[
            { label: "Martech100", href: "/platforms" },
            { label: "Zalo", href: "/workspace/zalo/overview" },
            { label: title },
          ]}
          title={title}
          description={description}
        />
        <div className="mt-5">{children(query, setQuery)}</div>
      </main>
    </DashboardShell>
  );
}

