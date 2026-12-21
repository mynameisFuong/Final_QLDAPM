"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  ArrowRight,
  Eye,
  EyeOff,
  KeyRound,
  LockKeyhole,
  Mail,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import * as authService from "@/services/authService";
import { AuthThemeToggle } from "@/app/components/auth-theme-toggle";
import { sanitizeAuthRedirect } from "@/app/components/auth-gate";
import { AuthBrandMark, AuthBrandStory } from "@/app/components/auth-brand-story";
import styles from "@/app/login/login.module.css";

type Step = "form" | "otp";

type FieldErrors = {
  username?: string;
  email?: string;
  password?: string;
  confirmPassword?: string;
  otp?: string;
};

function RegisterForm() {
  const t = useTranslations("auth.register");
  const router = useRouter();
  const searchParams = useSearchParams();
  const { register } = useAuth();

  const redirectParam = searchParams.get("redirect");
  const loginHref = redirectParam
    ? `/login?redirect=${encodeURIComponent(redirectParam)}`
    : "/login";

  const [step, setStep] = useState<Step>("form");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [otp, setOtp] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setTimeout(() => setResendCooldown((s) => Math.max(0, s - 1)), 1000);
    return () => clearTimeout(timer);
  }, [resendCooldown]);

  const validateDetails = (): boolean => {
    const trimmedUsername = username.trim();
    const trimmedEmail = email.trim();
    const next: FieldErrors = {};

    if (!trimmedUsername) {
      next.username = t("usernameRequired");
    } else if (trimmedUsername.length < 3) {
      next.username = t("usernameTooShort");
    } else if (!/^[a-zA-Z0-9._-]+$/.test(trimmedUsername)) {
      next.username = t("usernameInvalid");
    }

    if (!trimmedEmail) {
      next.email = t("emailRequired");
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      next.email = t("emailInvalid");
    }

    if (!password) {
      next.password = t("passwordRequired");
    } else if (password.length < 8) {
      next.password = t("passwordTooShort");
    }

    if (!confirmPassword) {
      next.confirmPassword = t("confirmPasswordRequired");
    } else if (confirmPassword !== password) {
      next.confirmPassword = t("confirmPasswordMismatch");
    }

    setFieldErrors(next);
    return Object.keys(next).length === 0;
  };

  const requestOtp = async () => {
    setFormError(null);
    setSubmitting(true);
    try {
      const result = await authService.requestRegisterOtp({
        username: username.trim(),
        email: email.trim(),
        password,
      });
      setResendCooldown(result.retryAfterSeconds ?? 60);
      setStep("otp");
    } catch (error) {
      setFormError(
        error instanceof Error && error.message ? error.message : t("requestOtpFailed"),
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleStep1Submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!validateDetails()) return;
    await requestOtp();
  };

  const handleStep2Submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleanOtp = otp.trim();
    if (!cleanOtp) {
      setFieldErrors({ otp: t("otpRequired") });
      return;
    }
    if (!/^\d{6}$/.test(cleanOtp)) {
      setFieldErrors({ otp: t("otpInvalid") });
      return;
    }

    setFieldErrors({});
    setFormError(null);
    setSubmitting(true);
    try {
      await register({
        username: username.trim(),
        email: email.trim(),
        password,
        otp: cleanOtp,
      });
      router.replace(sanitizeAuthRedirect(redirectParam));
      router.refresh();
    } catch (error) {
      setFormError(
        error instanceof Error && error.message ? error.message : t("registerFailed"),
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className={styles.panel} aria-labelledby="register-title">
      <div className={styles.mobileBrand} aria-label="MARTECH 100">
        <AuthBrandMark compact />
        <span>MARTECH <strong>100</strong></span>
      </div>

      <header className={styles.panelHeader}>
        <p className={styles.eyebrow}>
          {step === "form" ? "BƯỚC 1 / 2 · THÔNG TIN" : "BƯỚC 2 / 2 · XÁC MINH OTP"}
        </p>
        <div aria-hidden="true" className="mb-3 flex gap-1.5">
          <span className="h-1.5 flex-1 rounded-full bg-blue-600" />
          <span className={`h-1.5 flex-1 rounded-full transition-colors ${step === "otp" ? "bg-blue-600" : "bg-slate-400/30"}`} />
        </div>
        <h2 id="register-title">{step === "form" ? t("title") : t("otpTitle")}</h2>
        <p>
          {step === "form"
            ? t("subtitle")
            : t("otpSubtitle", { email: email.trim() })}
        </p>
      </header>

      {step === "form" ? (
        <form onSubmit={handleStep1Submit} noValidate aria-busy={submitting}>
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
                  if (fieldErrors.username) setFieldErrors((c) => ({ ...c, username: undefined }));
                }}
                aria-invalid={Boolean(fieldErrors.username)}
                placeholder={t("usernamePlaceholder")}
              />
            </div>
            {fieldErrors.username && <p className={styles.fieldError}>{fieldErrors.username}</p>}
          </div>

          <div className={styles.field}>
            <label htmlFor="email">{t("emailLabel")}</label>
            <div className={`${styles.inputShell} ${fieldErrors.email ? styles.inputError : ""}`}>
              <Mail aria-hidden="true" />
              <input
                id="email"
                name="email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value);
                  if (fieldErrors.email) setFieldErrors((c) => ({ ...c, email: undefined }));
                }}
                aria-invalid={Boolean(fieldErrors.email)}
                placeholder={t("emailPlaceholder")}
              />
            </div>
            {fieldErrors.email && <p className={styles.fieldError}>{fieldErrors.email}</p>}
          </div>

          <div className={styles.field}>
            <label htmlFor="password">{t("passwordLabel")}</label>
            <div className={`${styles.inputShell} ${fieldErrors.password ? styles.inputError : ""}`}>
              <LockKeyhole aria-hidden="true" />
              <input
                id="password"
                name="password"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                value={password}
                onChange={(event) => {
                  setPassword(event.target.value);
                  if (fieldErrors.password) setFieldErrors((c) => ({ ...c, password: undefined }));
                }}
                aria-invalid={Boolean(fieldErrors.password)}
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
            {fieldErrors.password && <p className={styles.fieldError}>{fieldErrors.password}</p>}
          </div>

          <div className={styles.field}>
            <label htmlFor="confirmPassword">{t("confirmPasswordLabel")}</label>
            <div className={`${styles.inputShell} ${fieldErrors.confirmPassword ? styles.inputError : ""}`}>
              <LockKeyhole aria-hidden="true" />
              <input
                id="confirmPassword"
                name="confirmPassword"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(event) => {
                  setConfirmPassword(event.target.value);
                  if (fieldErrors.confirmPassword) {
                    setFieldErrors((c) => ({ ...c, confirmPassword: undefined }));
                  }
                }}
                aria-invalid={Boolean(fieldErrors.confirmPassword)}
                placeholder={t("confirmPasswordPlaceholder")}
              />
            </div>
            {fieldErrors.confirmPassword && (
              <p className={styles.fieldError}>{fieldErrors.confirmPassword}</p>
            )}
          </div>

          <button type="submit" className={styles.submitButton} disabled={submitting}>
            <span>{submitting ? t("requestOtpSubmitting") : t("requestOtpSubmit")}</span>
            {!submitting && <ArrowRight aria-hidden="true" />}
          </button>

          <p className={styles.adminContact}>
            {t("haveAccount")} <Link href={loginHref} replace>{t("loginLink")}</Link>
          </p>
        </form>
      ) : (
        <form onSubmit={handleStep2Submit} noValidate aria-busy={submitting}>
          <div className={styles.infoBanner}>
            <ShieldCheck aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
            <p>{t("otpNotice")}</p>
          </div>

          {formError && (
            <div role="alert" className={styles.formError}>
              <span aria-hidden="true">!</span>
              <p>{formError}</p>
            </div>
          )}

          <div className={styles.field}>
            <label htmlFor="otp">{t("otpLabel")}</label>
            <div className={`${styles.inputShell} ${fieldErrors.otp ? styles.inputError : ""}`}>
              <KeyRound aria-hidden="true" />
              <input
                id="otp"
                name="otp"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={otp}
                onChange={(event) => {
                  const digits = event.target.value.replace(/\D/g, "").slice(0, 6);
                  setOtp(digits);
                  if (fieldErrors.otp) setFieldErrors((c) => ({ ...c, otp: undefined }));
                }}
                aria-invalid={Boolean(fieldErrors.otp)}
                className={styles.otpInput}
                placeholder={t("otpPlaceholder")}
              />
            </div>
            {fieldErrors.otp && <p className={styles.fieldError}>{fieldErrors.otp}</p>}
          </div>

          <div className={styles.otpActions}>
            <button
              type="button"
              className={styles.linkButton}
              disabled={resendCooldown > 0 || submitting}
              onClick={() => void requestOtp()}
            >
              {resendCooldown > 0
                ? t("resendCountdown", { seconds: resendCooldown })
                : t("resendOtp")}
            </button>
            <button
              type="button"
              className={styles.linkButton}
              disabled={submitting}
              onClick={() => {
                setFormError(null);
                setFieldErrors({});
                setOtp("");
                setStep("form");
              }}
            >
              {t("editInfo")}
            </button>
          </div>

          <button type="submit" className={styles.submitButton} disabled={submitting}>
            <span>{submitting ? t("submitting") : t("submit")}</span>
            {!submitting && <ArrowRight aria-hidden="true" />}
          </button>

          <p className={styles.adminContact}>
            {t("haveAccount")} <Link href={loginHref} replace>{t("loginLink")}</Link>
          </p>
        </form>
      )}
    </section>
  );
}

export default function RegisterPage() {
  return (
    <main className={styles.page}>
      <div className={styles.themeToggle}><AuthThemeToggle /></div>
      <div className={styles.background} aria-hidden="true" />
      <div className={styles.overlay} aria-hidden="true" />
      <div className={styles.layout}>
        <AuthBrandStory />
        <Suspense fallback={null}>
          <RegisterForm />
        </Suspense>
      </div>
    </main>
  );
}
