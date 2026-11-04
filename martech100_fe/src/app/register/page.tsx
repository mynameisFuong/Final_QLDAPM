"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useAuth } from "@/context/AuthContext";
import { AuthThemeToggle } from "../components/auth-theme-toggle";
import { LogoMark } from "@/app/workspace/components/icons";

const FIELD_BASE =
  "h-11 w-full rounded-xl border bg-[#F5F7FB] px-4 text-sm text-[#17243D] outline-none transition focus:bg-white focus:ring-4 focus:ring-orange-500/10 dark:bg-slate-800 dark:text-slate-100 dark:focus:bg-slate-900";
const FIELD_OK =
  "border-transparent focus:border-[#FDBA8C] dark:focus:border-orange-500";
const FIELD_ERROR = "border-rose-400 focus:border-rose-400";
const LABEL =
  "mb-1.5 block text-[13px] font-semibold text-[#354B6B] dark:text-slate-300";

type FieldErrors = {
  username?: string;
  email?: string;
  password?: string;
  confirmPassword?: string;
};

function RegisterForm() {
  const t = useTranslations("auth.register");
  const router = useRouter();
  const searchParams = useSearchParams();
  const { register } = useAuth();

  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Carried through to /login so a user who bounces between the two screens
  // still lands where they were originally headed.
  const redirectParam = searchParams.get("redirect");
  const loginHref = redirectParam
    ? `/login?redirect=${encodeURIComponent(redirectParam)}`
    : "/login";

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const trimmedUsername = username.trim();
    const trimmedEmail = email.trim();

    const nextFieldErrors: FieldErrors = {};
    if (!trimmedUsername) {
      nextFieldErrors.username = t("usernameRequired");
    } else if (trimmedUsername.length < 3) {
      nextFieldErrors.username = t("usernameTooShort");
    } else if (!/^[a-zA-Z0-9._-]+$/.test(trimmedUsername)) {
      nextFieldErrors.username = t("usernameInvalid");
    }

    if (!trimmedEmail) {
      nextFieldErrors.email = t("emailRequired");
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      nextFieldErrors.email = t("emailInvalid");
    }

    if (!password) {
      nextFieldErrors.password = t("passwordRequired");
    } else if (password.length < 8) {
      nextFieldErrors.password = t("passwordTooShort");
    }

    if (!confirmPassword) {
      nextFieldErrors.confirmPassword = t("confirmPasswordRequired");
    } else if (confirmPassword !== password) {
      nextFieldErrors.confirmPassword = t("confirmPasswordMismatch");
    }

    setFieldErrors(nextFieldErrors);
    if (Object.keys(nextFieldErrors).length > 0) return;

    setFormError(null);
    setSubmitting(true);
    try {
      await register({
        username: trimmedUsername,
        email: trimmedEmail,
        password,
      });
      // Signup already established the session, so go straight in.
      router.push(redirectParam || "/");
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
    <div className="w-full max-w-[400px]">
      <div className="mb-8 flex flex-col items-center text-center">
        <LogoMark className="h-10 w-[52px]" />
        <h1 className="mt-4 text-[22px] font-bold tracking-[-0.02em] text-[#17243D] dark:text-slate-100">
          {t("title")}
        </h1>
        <p className="mt-1.5 text-[13px] text-[#71819A] dark:text-slate-400">
          {t("subtitle")}
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        noValidate
        className="rounded-2xl border border-[#E5EBF5] bg-white p-6 shadow-[0_6px_25px_rgba(28,56,104,0.08)] dark:border-slate-800 dark:bg-[#111827] sm:p-7"
      >
        {formError && (
          <div
            role="alert"
            className="mb-5 flex items-start gap-2 rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-3 text-[13px] text-rose-700 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300"
          >
            <span aria-hidden="true">⚠</span>
            <span>{formError}</span>
          </div>
        )}

        <div className="mb-4">
          <label htmlFor="username" className={LABEL}>
            {t("usernameLabel")}
          </label>
          <input
            id="username"
            name="username"
            type="text"
            autoComplete="username"
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            aria-invalid={Boolean(fieldErrors.username)}
            className={`${FIELD_BASE} ${fieldErrors.username ? FIELD_ERROR : FIELD_OK}`}
            placeholder={t("usernamePlaceholder")}
          />
          {fieldErrors.username && (
            <p className="mt-1.5 text-xs text-rose-600 dark:text-rose-400">
              {fieldErrors.username}
            </p>
          )}
        </div>

        <div className="mb-4">
          <label htmlFor="email" className={LABEL}>
            {t("emailLabel")}
          </label>
          <input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            aria-invalid={Boolean(fieldErrors.email)}
            className={`${FIELD_BASE} ${fieldErrors.email ? FIELD_ERROR : FIELD_OK}`}
            placeholder={t("emailPlaceholder")}
          />
          {fieldErrors.email && (
            <p className="mt-1.5 text-xs text-rose-600 dark:text-rose-400">
              {fieldErrors.email}
            </p>
          )}
        </div>

        <div className="mb-4">
          <label htmlFor="password" className={LABEL}>
            {t("passwordLabel")}
          </label>
          <div className="relative">
            <input
              id="password"
              name="password"
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              aria-invalid={Boolean(fieldErrors.password)}
              className={`${FIELD_BASE} pr-11 ${
                fieldErrors.password ? FIELD_ERROR : FIELD_OK
              }`}
              placeholder={t("passwordPlaceholder")}
            />
            <button
              type="button"
              onClick={() => setShowPassword((value) => !value)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-[#71819A] hover:text-[#F97316] dark:text-slate-400"
              tabIndex={-1}
            >
              {showPassword ? t("hidePassword") : t("showPassword")}
            </button>
          </div>
          {fieldErrors.password && (
            <p className="mt-1.5 text-xs text-rose-600 dark:text-rose-400">
              {fieldErrors.password}
            </p>
          )}
        </div>

        <div className="mb-6">
          <label htmlFor="confirmPassword" className={LABEL}>
            {t("confirmPasswordLabel")}
          </label>
          <input
            id="confirmPassword"
            name="confirmPassword"
            type={showPassword ? "text" : "password"}
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
            aria-invalid={Boolean(fieldErrors.confirmPassword)}
            className={`${FIELD_BASE} ${
              fieldErrors.confirmPassword ? FIELD_ERROR : FIELD_OK
            }`}
            placeholder={t("confirmPasswordPlaceholder")}
          />
          {fieldErrors.confirmPassword && (
            <p className="mt-1.5 text-xs text-rose-600 dark:text-rose-400">
              {fieldErrors.confirmPassword}
            </p>
          )}
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="flex h-11 w-full items-center justify-center rounded-xl bg-[#F97316] text-sm font-semibold text-white shadow-[0_8px_18px_rgba(249,115,22,0.22)] transition hover:bg-[#EA580C] disabled:cursor-wait disabled:opacity-70"
        >
          {submitting ? t("submitting") : t("submit")}
        </button>

        <p className="mt-5 text-center text-[13px] text-[#71819A] dark:text-slate-400">
          {t("haveAccount")}{" "}
          <Link
            href={loginHref}
            className="font-semibold text-[#F97316] transition hover:text-[#EA580C]"
          >
            {t("loginLink")}
          </Link>
        </p>
      </form>
    </div>
  );
}

export default function RegisterPage() {
  return (
    <div className="relative flex min-h-screen items-center justify-center bg-[#F7F9FE] px-4 py-12 dark:bg-[#0B1120]">
      <div className="absolute right-4 top-4">
        <AuthThemeToggle />
      </div>
      <Suspense fallback={null}>
        <RegisterForm />
      </Suspense>
    </div>
  );
}
