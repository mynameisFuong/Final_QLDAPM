"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  ArrowRight,
  BarChart3,
  Eye,
  EyeOff,
  Gauge,
  LockKeyhole,
  ShieldCheck,
  Sparkles,
  UserRound,
} from "lucide-react";
import { FaFacebookF, FaFacebookMessenger } from "react-icons/fa6";
import { SiZalo } from "react-icons/si";
import { useAuth } from "@/context/AuthContext";
import { AuthThemeToggle } from "@/app/components/auth-theme-toggle";
import styles from "./login.module.css";

function BrandMark({ compact = false }: { compact?: boolean }) {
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

function BrandStory() {
  const t = useTranslations("auth.login");
  const features = [
    { label: t("features.automation"), icon: Sparkles },
    { label: t("features.security"), icon: ShieldCheck },
    { label: t("features.orchestration"), icon: Gauge },
  ];

  return (
    <section className={styles.brand} aria-labelledby="brand-title">
      <div className={styles.brandLockup}>
        <BrandMark />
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
        <div className={`${styles.platformIcon} ${styles.platformText}`} title="CRM">
          CRM
        </div>
        <div className={styles.platformIcon} title="Analytics">
          <BarChart3 aria-hidden="true" />
          <span className={styles.srOnly}>Analytics</span>
        </div>
      </div>
    </section>
  );
}

function LoginForm() {
  const t = useTranslations("auth.login");
  const router = useRouter();
  const searchParams = useSearchParams();
  const { login } = useAuth();
  const redirectParam = searchParams.get("redirect");

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberLogin, setRememberLogin] = useState(true);
  const [fieldErrors, setFieldErrors] = useState<{ username?: string; password?: string }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const nextFieldErrors: typeof fieldErrors = {};
    if (!username.trim()) nextFieldErrors.username = t("usernameRequired");
    if (!password) nextFieldErrors.password = t("passwordRequired");
    setFieldErrors(nextFieldErrors);
    if (Object.keys(nextFieldErrors).length > 0) return;

    setFormError(null);
    setSubmitting(true);
    try {
      await login(username.trim(), password);
      router.push(redirectParam || "/");
      router.refresh();
    } catch (error) {
      setFormError(
        error instanceof Error && error.message ? error.message : t("loginFailed"),
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className={styles.panel} aria-labelledby="login-title">
      <div className={styles.mobileBrand} aria-label="MARTECH 100">
        <BrandMark compact />
        <span>MARTECH <strong>100</strong></span>
      </div>

      <header className={styles.panelHeader}>
        <p className={styles.eyebrow}>MARTECH 100 CONTROL CENTER</p>
        <h2 id="login-title">{t("welcomeBack")}</h2>
        <p>{t("subtitle")}</p>
      </header>

      <form onSubmit={handleSubmit} noValidate aria-busy={submitting}>
        {formError && (
          <div role="alert" className={styles.formError}>
            <span aria-hidden="true">!</span>
            <p>{formError}</p>
          </div>
        )}

        <div className={styles.field}>
          <label htmlFor="username">{t("usernameLabel")}</label>
          <div className={`${styles.inputShell} ${fieldErrors.username ? styles.inputError : ""}`}>
            <UserRound aria-hidden="true" />
            <input
              id="username"
              name="username"
              type="text"
              autoComplete="username"
              value={username}
              onChange={(event) => {
                setUsername(event.target.value);
                if (fieldErrors.username) setFieldErrors((current) => ({ ...current, username: undefined }));
              }}
              aria-invalid={Boolean(fieldErrors.username)}
              aria-describedby={fieldErrors.username ? "username-error" : undefined}
              placeholder={t("usernamePlaceholder")}
            />
          </div>
          {fieldErrors.username && <p id="username-error" className={styles.fieldError}>{fieldErrors.username}</p>}
        </div>

        <div className={styles.field}>
          <label htmlFor="password">{t("passwordLabel")}</label>
          <div className={`${styles.inputShell} ${fieldErrors.password ? styles.inputError : ""}`}>
            <LockKeyhole aria-hidden="true" />
            <input
              id="password"
              name="password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              value={password}
              onChange={(event) => {
                setPassword(event.target.value);
                if (fieldErrors.password) setFieldErrors((current) => ({ ...current, password: undefined }));
              }}
              aria-invalid={Boolean(fieldErrors.password)}
              aria-describedby={fieldErrors.password ? "password-error" : undefined}
              placeholder={t("passwordPlaceholder")}
            />
            <button
              type="button"
              className={styles.passwordToggle}
              onClick={() => setShowPassword((value) => !value)}
              aria-label={showPassword ? t("hidePassword") : t("showPassword")}
              aria-pressed={showPassword}
            >
              {showPassword ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
            </button>
          </div>
          {fieldErrors.password && <p id="password-error" className={styles.fieldError}>{fieldErrors.password}</p>}
        </div>

        <div className={styles.formOptions}>
          <label className={styles.checkboxLabel}>
            <input
              type="checkbox"
              checked={rememberLogin}
              onChange={(event) => setRememberLogin(event.target.checked)}
            />
            <span aria-hidden="true" className={styles.checkboxVisual} />
            {t("rememberMe")}
          </label>
          <span className={styles.forgotPassword} title={t("forgotPasswordHint")}>
            {t("forgotPassword")}
          </span>
        </div>

        <button type="submit" className={styles.submitButton} disabled={submitting}>
          <span>{submitting ? t("submitting") : t("submit")}</span>
          {!submitting && <ArrowRight aria-hidden="true" />}
        </button>

        <p className={styles.adminContact}>
          {t("noAccount")} <span>{t("contactAdmin")}</span>
        </p>
      </form>
    </section>
  );
}

export default function LoginPage() {
  return (
    <main className={styles.page}>
      <div className={styles.themeToggle}><AuthThemeToggle /></div>
      <div className={styles.background} aria-hidden="true" />
      <div className={styles.overlay} aria-hidden="true" />
      <div className={styles.layout}>
        <BrandStory />
        <Suspense fallback={null}>
          <LoginForm />
        </Suspense>
      </div>
    </main>
  );
}
