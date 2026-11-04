import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { Geist, Geist_Mono } from "next/font/google";
import Script from "next/script";
import "./globals.css";
import { ThemeProvider } from "./theme";
import { THEME_INIT_SCRIPT } from "./theme-init";
import { AuthProvider } from "@/context/AuthContext";
import { AuthGate } from "./components/auth-gate";
import { NotificationsProvider } from "@/context/NotificationsContext";
import { OrganizationProvider } from "@/context/OrganizationContext";
import { FacebookTokenBanner } from "./components/facebook-token-banner";
import { PageViewLogger } from "./components/page-view-logger";
import { AccountThemeSync } from "./account-theme-sync";
import { AccountLocaleSync } from "./account-locale-sync";
import { LocaleProvider } from "@/i18n/LocaleProvider";
import { LOCALE_INIT_SCRIPT } from "@/i18n/locale-init";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export const metadata: Metadata = {
  title: "Martech100 Social Hub",
  description: "Quản lý tập trung các kênh social của Martech100",
  verification: {
    other: process.env.ZALO_SITE_VERIFICATION
      ? {
          "zalo-platform-site-verification": process.env.ZALO_SITE_VERIFICATION,
        }
      : undefined,
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="vi"
      className={`dark ${geistSans.variable} ${geistMono.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <head>
        {/* App đã có dark mode riêng. Không có thẻ này, Darkreader viết thêm
            data-darkreader-* và --darkreader-inline-* vào DOM trước khi React
            hydrate, làm React báo hydration mismatch ở mọi SVG và inline style. */}
        <meta name="darkreader-lock" />
        <Script
          id="theme-init"
          strategy="beforeInteractive"
          dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }}
        />
        <Script
          id="locale-init"
          strategy="beforeInteractive"
          dangerouslySetInnerHTML={{ __html: LOCALE_INIT_SCRIPT }}
        />
      </head>
      <body className="min-h-full flex flex-col">
        <ThemeProvider>
          <LocaleProvider>
            <AuthProvider>
              <AuthGate>
                <OrganizationProvider>
                  <AccountThemeSync />
                  <AccountLocaleSync />
                  <NotificationsProvider>
                    {children}
                    <FacebookTokenBanner />
                    {/* useSearchParams() inside needs a Suspense boundary; scoped
                        here so only this logger (not the whole tree) can suspend. */}
                    <Suspense fallback={null}>
                      <PageViewLogger />
                    </Suspense>
                  </NotificationsProvider>
                </OrganizationProvider>
              </AuthGate>
            </AuthProvider>
          </LocaleProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
