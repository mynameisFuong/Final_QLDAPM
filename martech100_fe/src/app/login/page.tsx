"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  LockKeyhole,
  UserRound,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { AuthThemeToggle } from "@/app/components/auth-theme-toggle";
import { AuthBrandMark, AuthBrandStory } from "@/app/components/auth-brand-story";
import styles from "./login.module.css";

function LoginForm() {
  const t = useTranslations("auth.login");
  const searchParams = useSearchParams();
  const { login } = useAuth();
  const redirectParam = searchParams.get("redirect");
  const resetSuccess = searchParams.get("reset") === "1";

  const registerHref = redirectParam
    ? `/register?redirect=${encodeURIComponent(redirectParam)}`
    : "/register";

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberLogin, setRememberLogin] = useState(true);
  const [fieldErrors, setFieldErrors] = useState<{ username?: string; password?: string }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;

    const nextFieldErrors: typeof fieldErrors = {};
    if (!username.trim()) nextFieldErrors.username = t("usernameRequired");
    if (!password) nextFieldErrors.password = t("passwordRequired");
    setFieldErrors(nextFieldErrors);
    if (Object.keys(nextFieldErrors).length > 0) return;

    setFormError(null);
    setSubmitting(true);
    try {
      await login(username.trim(), password);
      // AuthGate handles the redirect once the session is set.
    } catch (error) {
      if (error instanceof Error && error.name === "TimeoutError") {
        setFormError(t("loginTimeout"));
      } else {
        setFormError(error instanceof Error && error.message ? error.message : t("loginFailed"));
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className={styles.panel} aria-labelledby="login-title">
      <div className={styles.mobileBrand} aria-label="MARTECH 100">
        <AuthBrandMark compact />
        <span>MARTECH <strong>100</strong></span>
      </div>

      <header className={styles.panelHeader}>
        <p className={styles.eyebrow}>MARTECH 100 CONTROL CENTER</p>
        <h1 id="login-title">{t("welcomeBack")}</h1>
        <p>{t("subtitle")}</p>
      </header>

      <form onSubmit={handleSubmit} noValidate aria-busy={submitting}>
        {resetSuccess && !formError && (
          <div role="status" className={styles.successBanner}>
            <CheckCircle2 aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
            <p>{t("passwordResetSuccess")}</p>
          </div>
        )}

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
          <Link
            href="/forgot-password"
            replace
            className={styles.forgotPassword}
            title={t("forgotPasswordHint")}
          >
            {t("forgotPassword")}
          </Link>
        </div>

        <button type="submit" className={styles.submitButton} disabled={submitting}>
          <span>{submitting ? t("submitting") : t("submit")}</span>
          {!submitting && <ArrowRight aria-hidden="true" />}
        </button>

        <p className={styles.adminContact}>
          {t("noAccount")}{" "}
          <Link href={registerHref} replace>{t("registerLink")}</Link>
        </p>

        <div className="mt-5 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 border-t border-slate-500/20 pt-4 text-xs opacity-80">
          <Link href="/about" className="inline-flex min-h-[32px] items-center px-1.5 hover:underline">Giới thiệu</Link>
          <Link href="/terms" className="inline-flex min-h-[32px] items-center px-1.5 hover:underline">Điều khoản</Link>
          <Link href="/privacy" className="inline-flex min-h-[32px] items-center px-1.5 hover:underline">Bảo mật</Link>
        </div>
      </form>
    </section>
  );
}

export default function LoginPage() {
  return (
    <main id="main-content" className={styles.page}>
      <div className={styles.themeToggle}><AuthThemeToggle /></div>
      <div className={styles.background} aria-hidden="true" />
      <div className={styles.overlay} aria-hidden="true" />
      <div className={styles.layout}>
        <AuthBrandStory />
        <Suspense fallback={null}>
          <LoginForm />
        </Suspense>
      </div>
    </main>
  );
}
