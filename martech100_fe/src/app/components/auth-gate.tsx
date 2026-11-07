"use client";

import { useEffect, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";

/**
 * Page-level auth gate. `proxy.ts` used to do this server-side off the
 * session cookie; now that the backend JWT lives in localStorage (readable
 * only by client JS, not by the Next.js middleware), this has to run here
 * instead.
 */
const PUBLIC_PATHS = ["/login", "/register", "/about", "/terms", "/privacy"];

function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`));
}

export function AuthGate({ children }: { children: ReactNode }) {
  const { isAuthenticated, isLoading } = useAuth();
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    if (isLoading) return;

    if (!isAuthenticated && !isPublicPath(pathname)) {
      const redirect = new URLSearchParams();
      redirect.set("redirect", pathname);
      router.replace(`/login?${redirect.toString()}`);
      return;
    }

    if (isAuthenticated && pathname === "/login") {
      router.replace("/platforms");
    }
  }, [isAuthenticated, isLoading, pathname, router]);

  if (!isLoading && !isAuthenticated && !isPublicPath(pathname)) return null;

  return <>{children}</>;
}
