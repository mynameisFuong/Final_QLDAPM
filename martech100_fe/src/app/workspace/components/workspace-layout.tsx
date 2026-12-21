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
      <aside className="relative flex h-full w-[min(84vw,272px)] flex-col overflow-hidden border-r border-app-border bg-app-surface shadow-2xl">
        {children}
      </aside>
    );
  }

  return (
    <aside
      className={`group/sidebar fixed inset-y-0 left-0 z-40 hidden flex-col border-r border-app-border bg-app-surface transition-[width] duration-200 xl:flex ${
        collapsed ? "w-20" : "w-[264px]"
      }`}
    >
      {children}
    </aside>
  );
}

export function WorkspaceHeader({ children }: { children: ReactNode }) {
  return (
    <header className="sticky top-0 z-30 flex h-[68px] min-w-0 items-center gap-2 border-b border-app-border bg-app-surface/90 px-3 backdrop-blur-xl sm:gap-3 sm:px-6">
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
    <div className="relative isolate min-h-screen bg-app-canvas text-app-ink">
      {desktopSidebar}
      {mobileSidebar}
      <div
        className={`min-h-screen min-w-0 transition-[padding] duration-200 ${
          collapsed ? "xl:pl-20" : "xl:pl-[264px]"
        }`}
      >
        {header}
        {children}
      </div>
    </div>
  );
}
