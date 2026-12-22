import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { Plus_Jakarta_Sans, Geist_Mono } from "next/font/google";
import "./globals.css";
import { ThemeProvider } from "./theme";
import { PreHydrationPreferences } from "./components/pre-hydration-preferences";
import { AuthProvider } from "@/context/AuthContext";
import { AuthGate } from "./components/auth-gate";
import { NotificationsProvider } from "@/context/NotificationsContext";
import { NotificationTabSync } from "./components/notification-tab-sync";
import { OrganizationProvider } from "@/context/OrganizationContext";
import { FacebookTokenBanner } from "./components/facebook-token-banner";
import { PageViewLogger } from "./components/page-view-logger";
import { AccountThemeSync } from "./account-theme-sync";
import { AccountLocaleSync } from "./account-locale-sync";
import { LocaleProvider } from "@/i18n/LocaleProvider";

const geistSans = Plus_Jakarta_Sans({
  variable: "--font-geist-sans",
  subsets: ["latin", "vietnamese"],
  weight: ["400", "500", "600", "700", "800"],
  display: "swap",
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f4f9ff" },
    { media: "(prefers-color-scheme: dark)", color: "#07101f" },
  ],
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
        <PreHydrationPreferences />
      </head>
      <body className="min-h-full flex flex-col">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[200] focus:rounded-xl focus:bg-app-primary focus:px-4 focus:py-2.5 focus:text-sm focus:font-semibold focus:text-white focus:shadow-lg"
        >
          Bỏ qua tới nội dung chính
        </a>
        <ThemeProvider>
          <LocaleProvider>
            <AuthProvider>
              <AuthGate>
                <OrganizationProvider>
                  <AccountThemeSync />
                  <AccountLocaleSync />
                  <NotificationsProvider>
                    <NotificationTabSync />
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
