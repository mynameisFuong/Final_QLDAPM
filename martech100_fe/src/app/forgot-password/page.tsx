"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  ArrowRight,
  Eye,
  EyeOff,
  KeyRound,
  LockKeyhole,
  Mail,
  ShieldCheck,
} from "lucide-react";
import * as authService from "@/services/authService";
import { AuthThemeToggle } from "@/app/components/auth-theme-toggle";
import { AuthBrandMark, AuthBrandStory } from "@/app/components/auth-brand-story";
import styles from "@/app/login/login.module.css";

type Step = "email" | "reset";

type FieldErrors = {
  email?: string;
  otp?: string;
  newPassword?: string;
  confirmPassword?: string;
};

function ForgotPasswordForm() {
  const t = useTranslations("auth.forgotPassword");
  const router = useRouter();

  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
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

  const requestResetOtp = async () => {
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setFieldErrors({ email: t("emailRequired") });
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setFieldErrors({ email: t("emailInvalid") });
      return;
    }

    setFieldErrors({});
    setFormError(null);
    setSubmitting(true);
    try {
      const result = await authService.requestPasswordResetOtp(trimmedEmail);
      setResendCooldown(result.retryAfterSeconds ?? 60);
      setStep("reset");
    } catch (error) {
      setFormError(
        error instanceof Error && error.message ? error.message : t("requestFailed"),
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleRequestSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await requestResetOtp();
  };

  const handleResetSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleanOtp = otp.trim();
    const next: FieldErrors = {};

    if (!cleanOtp) {
      next.otp = t("otpRequired");
    } else if (!/^\d{6}$/.test(cleanOtp)) {
      next.otp = t("otpInvalid");
    }

    if (!newPassword) {
      next.newPassword = t("passwordRequired");
    } else if (newPassword.length < 8) {
      next.newPassword = t("passwordTooShort");
    }

    if (!confirmPassword) {
      next.confirmPassword = t("confirmPasswordRequired");
    } else if (confirmPassword !== newPassword) {
      next.confirmPassword = t("confirmPasswordMismatch");
    }

    setFieldErrors(next);
    if (Object.keys(next).length > 0) return;

    setFormError(null);
    setSubmitting(true);
    try {
      await authService.resetPassword({
        email: email.trim(),
        otp: cleanOtp,
        newPassword,
      });
      router.replace("/login?reset=1");
      router.refresh();
    } catch (error) {
      setFormError(
        error instanceof Error && error.message ? error.message : t("resetFailed"),
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className={styles.panel} aria-labelledby="forgot-title">
      <div className={styles.mobileBrand} aria-label="MARTECH 100">
        <AuthBrandMark compact />
        <span>MARTECH <strong>100</strong></span>
      </div>

      <header className={styles.panelHeader}>
        <p className={styles.eyebrow}>
          {step === "email" ? "BƯỚC 1 / 2 · EMAIL" : "BƯỚC 2 / 2 · ĐẶT LẠI MẬT KHẨU"}
        </p>
        <div aria-hidden="true" className="mb-3 flex gap-1.5">
          <span className="h-1.5 flex-1 rounded-full bg-blue-600" />
          <span className={`h-1.5 flex-1 rounded-full transition-colors ${step === "reset" ? "bg-blue-600" : "bg-slate-400/30"}`} />
        </div>
        <h2 id="forgot-title">{step === "email" ? t("title") : t("resetTitle")}</h2>
        <p>
          {step === "email"
            ? t("subtitle")
            : t("resetSubtitle", { email: email.trim() })}
        </p>
      </header>

      {step === "email" ? (
        <form onSubmit={handleRequestSubmit} noValidate aria-busy={submitting}>
          {formError && (
            <div role="alert" className={styles.formError}>
              <span aria-hidden="true">!</span>
              <p>{formError}</p>
            </div>
          )}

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

          <button type="submit" className={styles.submitButton} disabled={submitting}>
            <span>{submitting ? t("requestSubmitting") : t("requestSubmit")}</span>
            {!submitting && <ArrowRight aria-hidden="true" />}
          </button>

          <p className={styles.adminContact}>
            <Link href="/login" replace>{t("backToLogin")}</Link>
          </p>
        </form>
      ) : (
        <form onSubmit={handleResetSubmit} noValidate aria-busy={submitting}>
          <div className={styles.infoBanner}>
            <ShieldCheck aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
            <p>{t("sentNotice")}</p>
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

          <div className={styles.field}>
            <label htmlFor="newPassword">{t("newPasswordLabel")}</label>
            <div className={`${styles.inputShell} ${fieldErrors.newPassword ? styles.inputError : ""}`}>
              <LockKeyhole aria-hidden="true" />
              <input
                id="newPassword"
                name="newPassword"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                value={newPassword}
                onChange={(event) => {
                  setNewPassword(event.target.value);
                  if (fieldErrors.newPassword) setFieldErrors((c) => ({ ...c, newPassword: undefined }));
                }}
                aria-invalid={Boolean(fieldErrors.newPassword)}
                placeholder={t("newPasswordPlaceholder")}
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
            {fieldErrors.newPassword && <p className={styles.fieldError}>{fieldErrors.newPassword}</p>}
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

          <div className={styles.otpActions}>
            <button
              type="button"
              className={styles.linkButton}
              disabled={resendCooldown > 0 || submitting}
              onClick={() => void requestResetOtp()}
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
                setStep("email");
              }}
            >
              {t("changeEmail")}
            </button>
          </div>

          <button type="submit" className={styles.submitButton} disabled={submitting}>
            <span>{submitting ? t("resetSubmitting") : t("resetSubmit")}</span>
            {!submitting && <ArrowRight aria-hidden="true" />}
          </button>

          <p className={styles.adminContact}>
            <Link href="/login" replace>{t("backToLogin")}</Link>
          </p>
        </form>
      )}
    </section>
  );
}

export default function ForgotPasswordPage() {
  return (
    <main className={styles.page}>
      <div className={styles.themeToggle}><AuthThemeToggle /></div>
      <div className={styles.background} aria-hidden="true" />
      <div className={styles.overlay} aria-hidden="true" />
      <div className={styles.layout}>
        <AuthBrandStory />
        <Suspense fallback={null}>
          <ForgotPasswordForm />
        </Suspense>
      </div>
    </main>
  );
}
