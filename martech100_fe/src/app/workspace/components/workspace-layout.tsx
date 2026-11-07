import type { ReactNode } from "react";

export function WorkspaceSidebar({
  children,
  collapsed = false,
  variant = "desktop",
}: {
  children: ReactNode;
  collapsed?: boolean;
  variant?: "desktop" | "mobile";
}) {
  if (variant === "mobile") {
    return (
      <aside className="relative flex h-full w-[min(84vw,280px)] flex-col overflow-hidden border-r border-[#E3E9F2] bg-white shadow-2xl dark:border-[rgba(120,160,220,0.12)] dark:bg-[#07101F]">
        {children}
      </aside>
    );
  }

  return (
    <aside
      className={`group/sidebar fixed inset-y-0 left-0 z-40 hidden flex-col border-r border-[#E3E9F2] bg-white transition-[width] duration-300 dark:border-[rgba(120,160,220,0.10)] dark:bg-[#07101F] xl:flex ${
        collapsed ? "w-20" : "w-[280px]"
      }`}
    >
      {children}
    </aside>
  );
}

export function WorkspaceHeader({ children }: { children: ReactNode }) {
  return (
    <header className="sticky top-0 z-30 flex h-[72px] min-w-0 items-center gap-2 border-b border-[#E3E9F2] bg-[#F5F7FB]/85 px-3 backdrop-blur-xl dark:border-[rgba(120,160,220,0.10)] dark:bg-[#07101F]/75 sm:gap-3 sm:px-6">
      {children}
    </header>
  );
}

export function WorkspaceLayout({
  children,
  collapsed,
  desktopSidebar,
  mobileSidebar,
  header,
}: {
  children: ReactNode;
  collapsed: boolean;
  desktopSidebar: ReactNode;
  mobileSidebar?: ReactNode;
  header: ReactNode;
}) {
  return (
    <div className="relative isolate min-h-screen bg-[#F5F7FB] text-[#17243D] dark:bg-[#07101F] dark:text-slate-100">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 -z-10 hidden bg-[radial-gradient(55%_45%_at_100%_0%,rgba(37,99,235,0.14),transparent_70%)] dark:block"
      />
      {desktopSidebar}
      {mobileSidebar}
      <div
        className={`min-h-screen min-w-0 transition-[padding] duration-300 ${
          collapsed ? "xl:pl-20" : "xl:pl-[280px]"
        }`}
      >
        {header}
        {children}
      </div>
    </div>
  );
}

