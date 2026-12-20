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
const AUTH_ONLY_PATHS = ["/login", "/register", "/forgot-password"] as const;
const PUBLIC_PATHS = [...AUTH_ONLY_PATHS, "/about", "/terms", "/privacy"] as const;

function matchesPath(pathname: string, paths: readonly string[]): boolean {
  return paths.some((path) => pathname === path || pathname.startsWith(`${path}/`));
}

export function sanitizeAuthRedirect(redirectParam: string | null | undefined): string {
  if (!redirectParam || !redirectParam.startsWith("/") || redirectParam.startsWith("//")) {
    return "/platforms";
  }
  const pathOnly = redirectParam.split("?")[0] || "/";
  if (matchesPath(pathOnly, AUTH_ONLY_PATHS)) {
    return "/platforms";
  }
  return redirectParam;
}

function getSafeRedirectTarget(): string {
  if (typeof window === "undefined") return "/platforms";
  const redirectParam = new URLSearchParams(window.location.search).get("redirect");
  return sanitizeAuthRedirect(redirectParam);
}

export function AuthGate({ children }: { children: ReactNode }) {
  const { isAuthenticated, isLoading } = useAuth();
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    if (isLoading) return;

    if (!isAuthenticated && !matchesPath(pathname, PUBLIC_PATHS)) {
      const redirect = new URLSearchParams();
      redirect.set("redirect", pathname);
      router.replace(`/login?${redirect.toString()}`);
      return;
    }

    if (isAuthenticated && matchesPath(pathname, AUTH_ONLY_PATHS)) {
      router.replace(getSafeRedirectTarget());
    }
  }, [isAuthenticated, isLoading, pathname, router]);

  if (!isLoading && !isAuthenticated && !matchesPath(pathname, PUBLIC_PATHS)) return null;
  if (!isLoading && isAuthenticated && matchesPath(pathname, AUTH_ONLY_PATHS)) return null;

  return <>{children}</>;
}
