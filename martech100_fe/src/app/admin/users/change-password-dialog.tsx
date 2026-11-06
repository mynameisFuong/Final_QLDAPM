"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";

const MIN_LENGTH = 8;
const MAX_LENGTH = 72;
const MIN_SCORE = 2;

function scorePassword(password: string) {
  let score = 0;
  if (password.length >= MIN_LENGTH) score += 1;
  if (password.length >= 12) score += 1;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score += 1;
  if (/[0-9]/.test(password)) score += 1;
  if (/[^A-Za-z0-9]/.test(password)) score += 1;
  return score;
}

export function ChangePasswordDialog({
  open,
  username,
  busy,
  error,
  onSubmit,
  onClose,
}: {
  open: boolean;
  username: string;
  busy: boolean;
  error: string | null;
  onSubmit: (password: string) => void;
  onClose: () => void;
}) {
  const t = useTranslations("adminUsers");
  const tc = useTranslations("common");
  const ref = useRef<HTMLDialogElement>(null);
  const firstInputRef = useRef<HTMLInputElement>(null);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
    if (open) firstInputRef.current?.focus();
  }, [open]);

  const score = useMemo(() => scorePassword(password), [password]);
  const strength = useMemo(() => {
    if (!password) return { label: "", tone: "" };
    if (score <= 1) return { label: t("passwordStrength.weak"), tone: "bg-rose-500" };
    if (score <= 3) return { label: t("passwordStrength.medium"), tone: "bg-amber-500" };
    if (score === 4) return { label: t("passwordStrength.good"), tone: "bg-blue-500" };
    return { label: t("passwordStrength.strong"), tone: "bg-emerald-500" };
  }, [password, score, t]);

  const lengthOk = password.length >= MIN_LENGTH && password.length <= MAX_LENGTH;
  const strongEnough = score >= MIN_SCORE;
  const matches = password.length > 0 && password === confirmPassword;
  const canSubmit = lengthOk && strongEnough && matches;

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setTouched(true);
    if (!canSubmit || busy) return;
    onSubmit(password);
  }

  return (
    <dialog
      ref={ref}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
      onClose={onClose}
      aria-label={t("changePasswordAction")}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[min(420px,calc(100vw-2rem))] overflow-y-auto rounded-2xl border border-[#E5EBF5] bg-white p-0 text-[#17243D] shadow-[0_20px_50px_rgba(15,30,60,0.25)] backdrop:bg-black/40 dark:border-slate-800 dark:bg-[#111827] dark:text-slate-100"
    >
      <form onSubmit={handleSubmit} className="p-6">
        <h2 className="text-[17px] font-bold tracking-[-0.01em]">{t("changePasswordAction")}</h2>
        <p className="mt-1 text-[13px] text-[#71819A] dark:text-slate-400">{t("changePasswordDialogSubtitle", { username })}</p>

        <div className="mt-5 space-y-3">
          <div className="relative">
            <input
              ref={firstInputRef}
              type={showPassword ? "text" : "password"}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              onBlur={() => setTouched(true)}
              placeholder={t("newPasswordPlaceholder")}
              maxLength={MAX_LENGTH}
              className="h-11 w-full rounded-xl border border-app-border bg-app-field px-3 pr-16 text-sm text-app-ink outline-none focus:border-blue-400 focus:bg-app-raised"
            />
            <button
              type="button"
              onClick={() => setShowPassword((value) => !value)}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg px-2 py-1 text-xs font-semibold text-[#52627A] hover:bg-[#F1F5FB] dark:text-slate-400 dark:hover:bg-white/5"
            >
              {showPassword ? t("hidePassword") : t("showPassword")}
            </button>
          </div>

          {password.length > 0 && (
            <div>
              <div className="flex h-1.5 gap-1">
                {[0, 1, 2, 3, 4].map((segment) => (
                  <span
                    key={segment}
                    className={`h-full flex-1 rounded-full transition-colors ${segment < score ? strength.tone : "bg-slate-200 dark:bg-slate-700"}`}
                  />
                ))}
              </div>
              <p className="mt-1.5 text-xs font-medium text-[#52627A] dark:text-slate-400">{t("passwordStrengthLabel")}: {strength.label}</p>
            </div>
          )}

          <input
            type={showPassword ? "text" : "password"}
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
            onBlur={() => setTouched(true)}
            placeholder={t("confirmPasswordPlaceholder")}
            maxLength={MAX_LENGTH}
            className="h-11 w-full rounded-xl border border-app-border bg-app-field px-3 text-sm text-app-ink outline-none focus:border-blue-400 focus:bg-app-raised"
          />

          {touched && password.length > 0 && !lengthOk && (
            <p className="text-xs text-rose-600 dark:text-rose-400">{t("passwordLengthError")}</p>
          )}
          {touched && lengthOk && !strongEnough && (
            <p className="text-xs text-rose-600 dark:text-rose-400">{t("passwordTooWeakError")}</p>
          )}
          {touched && confirmPassword.length > 0 && !matches && (
            <p className="text-xs text-rose-600 dark:text-rose-400">{t("passwordMismatchError")}</p>
          )}
          {error && <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>}
        </div>

        <div className="mt-6 flex flex-wrap justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="h-10 rounded-xl px-4 text-[13px] font-semibold text-[#354B6B] transition hover:bg-[#F1F5FB] disabled:opacity-60 dark:text-slate-300 dark:hover:bg-white/5"
          >
            {tc("cancel")}
          </button>
          <button
            type="submit"
            disabled={!canSubmit || busy}
            className="h-10 rounded-xl bg-blue-600 px-4 text-[13px] font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy ? t("changingPassword") : t("changePasswordSubmit")}
          </button>
        </div>
      </form>
    </dialog>
  );
}
