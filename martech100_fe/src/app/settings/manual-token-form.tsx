"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ChevronDown, KeyRound } from "lucide-react";
import { ApiError } from "@/lib/api-client";
import { connectFacebookToken } from "@/services/settingsService";
import { ErrorNote, PrimaryButton, SuccessNote } from "./ui";

/**
 * The backend's generic copy for a bad token says "reconnect your account",
 * which reads wrong in a form whose whole job IS connecting. Re-phrase the
 * cases we know, and keep Facebook's own detail, which is the useful part.
 */
function describeError(error: ApiError, t: ReturnType<typeof useTranslations>): string {
  const detail = error.details ? ` (${error.details})` : "";

  if (error.code === "FACEBOOK_TOKEN_INVALID") {
    return t("tokenInvalid", { detail });
  }
  if (error.code === "FACEBOOK_RATE_LIMITED") {
    return t("rateLimited");
  }
  if (error.status === 400) {
    return error.message;
  }
  return `${error.message}${detail}`;
}

/**
 * Alternative to the OAuth redirect: paste a Facebook User Access Token.
 *
 * Useful when the Meta app isn't approved for the login dialog yet, or when
 * someone already has a token from the Graph API Explorer. Collapsed by
 * default so OAuth stays the obvious primary path.
 */
export function ManualTokenForm({
  isUpdate,
  onConnected,
}: {
  /** Changes the copy when an account is already linked. */
  isUpdate: boolean;
  onConnected: () => void | Promise<void>;
}) {
  const t = useTranslations("settings.manualTokenForm");
  const [open, setOpen] = useState(false);
  const [token, setToken] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const value = token.trim();
    if (!value) {
      setError(t("tokenRequired"));
      return;
    }

    setSubmitting(true);
    setError(null);
    setDone(false);
    try {
      await connectFacebookToken(value);
      // Never keep the raw token in component state after it is stored.
      setToken("");
      setDone(true);
      await onConnected();
    } catch (err) {
      setError(
        err instanceof ApiError ? describeError(err, t) : t("saveError"),
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mt-5 border-t border-[#E5EBF5] pt-4 dark:border-slate-800">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 text-left"
      >
        <span className="flex items-center gap-2">
          <KeyRound
            className="h-4 w-4 text-[#8290A8] dark:text-slate-500"
            aria-hidden="true"
          />
          <span className="text-[13px] font-semibold text-[#354B6B] dark:text-slate-300">
            {isUpdate ? t("toggleUpdate") : t("toggleNew")}
          </span>
        </span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-[#8290A8] transition-transform dark:text-slate-500 ${
            open ? "rotate-180" : ""
          }`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <form onSubmit={handleSubmit} className="mt-3.5">
          <p className="mb-2.5 text-[12px] leading-relaxed text-[#71819A] dark:text-slate-400">
            {t.rich("tokenInstructions", {
              strong: (chunks) => <strong>{chunks}</strong>,
            })}
          </p>

          <label htmlFor="fb-token" className="sr-only">
            Facebook User Access Token
          </label>
          <textarea
            id="fb-token"
            value={token}
            onChange={(event) => setToken(event.target.value)}
            rows={3}
            spellCheck={false}
            autoComplete="off"
            placeholder="EAAX..."
            aria-invalid={Boolean(error)}
            className={`w-full resize-y rounded-xl border bg-[#F5F7FB] px-3.5 py-2.5 font-mono text-[12px] leading-relaxed text-[#17243D] outline-none transition focus:bg-white focus:ring-4 focus:ring-orange-500/10 dark:bg-slate-800 dark:text-slate-100 dark:focus:bg-slate-900 ${
              error
                ? "border-rose-400 focus:border-rose-400"
                : "border-transparent focus:border-[#FDBA8C] dark:focus:border-orange-500"
            }`}
          />

          {error && (
            <div className="mt-2.5">
              <ErrorNote>{error}</ErrorNote>
            </div>
          )}
          {done && !error && (
            <div className="mt-2.5">
              <SuccessNote>
                {t("successMessage")}
              </SuccessNote>
            </div>
          )}

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <PrimaryButton type="submit" disabled={submitting || !token.trim()}>
              {submitting
                ? t("checking")
                : isUpdate
                  ? t("updateSubmit")
                  : t("saveSubmit")}
            </PrimaryButton>
            <span className="text-[12px] text-[#8290A8] dark:text-slate-500">
              {t("encryptedNotice")}
            </span>
          </div>
        </form>
      )}
    </div>
  );
}
