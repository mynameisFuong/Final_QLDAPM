"use client";

import { BarChart3, Gauge, ShieldCheck, Sparkles } from "lucide-react";
import { useTranslations } from "next-intl";
import { FaFacebookF, FaFacebookMessenger, FaTiktok, FaYoutube } from "react-icons/fa6";
import { SiZalo } from "react-icons/si";
import styles from "@/app/login/login.module.css";

export function AuthBrandMark({ compact = false }: { compact?: boolean }) {
  const gradientSuffix = compact ? "compact" : "main";

  return (
    <svg
      aria-hidden="true"
      className={compact ? styles.compactLogo : styles.logo}
      viewBox="0 0 92 68"
      fill="none"
    >
      <defs>
        <linearGradient id={`login-logo-left-${gradientSuffix}`} x1="8" y1="60" x2="44" y2="8">
          <stop stopColor="#38BDF8" />
          <stop offset="1" stopColor="#60A5FA" />
        </linearGradient>
        <linearGradient id={`login-logo-right-${gradientSuffix}`} x1="44" y1="8" x2="84" y2="60">
          <stop stopColor="#3B82F6" />
          <stop offset="1" stopColor="#2563EB" />
        </linearGradient>
      </defs>
      <path
        d="M7 55 18.5 15.5c2-6.4 10.9-7.2 14.2-1.4L46 38.6l-9.5 17.6-9.8-19.8-5.2 20A7.6 7.6 0 0 1 7 55Z"
        fill={`url(#login-logo-left-${gradientSuffix})`}
      />
      <path
        d="m46 38.6 13.3-24.5c3.3-5.8 12.2-5 14.2 1.4L85 55a7.6 7.6 0 0 1-14.5 1.4l-5.2-20-9.8 19.8c-3 6.2-12.1 6.2-15.1 0l-3.9-7.8 9.5-9.8Z"
        fill={`url(#login-logo-right-${gradientSuffix})`}
      />
    </svg>
  );
}

export function AuthBrandStory() {
  const t = useTranslations("auth.login");
  const features = [
    { label: t("features.automation"), icon: Sparkles },
    { label: t("features.security"), icon: ShieldCheck },
    { label: t("features.orchestration"), icon: Gauge },
  ];

  return (
    <section className={styles.brand} aria-labelledby="brand-title">
      <div className={styles.brandLockup}>
        <AuthBrandMark />
        <h1 id="brand-title" className={styles.brandTitle}>
          MARTECH <span>100</span>
        </h1>
      </div>

      <p className={styles.slogan}>{t("slogan")}</p>
      <p className={styles.description}>{t("description")}</p>

      <div className={styles.featureGrid}>
        {features.map(({ label, icon: Icon }) => (
          <div className={styles.featureCard} key={label}>
            <Icon aria-hidden="true" />
            <span>{label}</span>
          </div>
        ))}
      </div>

      <div className={styles.platforms} aria-label={t("platformsAriaLabel")}>
        <div className={styles.platformIcon} title="Facebook">
          <FaFacebookF aria-hidden="true" />
          <span className={styles.srOnly}>Facebook</span>
        </div>
        <div className={styles.platformIcon} title="Zalo">
          <SiZalo aria-hidden="true" />
          <span className={styles.srOnly}>Zalo</span>
        </div>
        <div className={styles.platformIcon} title="Messenger">
          <FaFacebookMessenger aria-hidden="true" />
          <span className={styles.srOnly}>Messenger</span>
        </div>
        <div className={styles.platformIcon} title="TikTok">
          <FaTiktok aria-hidden="true" />
          <span className={styles.srOnly}>TikTok</span>
        </div>
        <div className={styles.platformIcon} title="YouTube">
          <FaYoutube aria-hidden="true" />
          <span className={styles.srOnly}>YouTube</span>
        </div>
        <div className={styles.platformIcon} title="Analytics">
          <BarChart3 aria-hidden="true" />
          <span className={styles.srOnly}>Analytics</span>
        </div>
      </div>
    </section>
  );
}
