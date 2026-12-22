"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { ApiError } from "@/lib/api-client";
import { updatePreferences } from "@/services/settingsService";
import type { UserPreferences } from "@/services/settingsService";
import { useLocale } from "@/i18n/LocaleProvider";
import {
  Card,
  ErrorNote,
  PrimaryButton,
  SecondaryButton,
  SettingRow,
  SuccessNote,
} from "./ui";

// Uses the app-* design tokens (globals.css) instead of hand-paired
// light/dark classes — the CSS variables themselves flip under `.dark`, so
// there's no light/dark pair to forget and no focus-state regression like
// the one this replaced (a stray `focus:bg-white` with no dark override).
const SELECT_CLASS =
  "h-11 w-full min-w-0 max-w-full rounded-xl border border-app-border bg-app-field px-3 text-[13px] text-app-ink outline-none transition focus:border-blue-400 focus:bg-app-raised focus:ring-4 focus:ring-blue-500/10 sm:w-[190px]";

// Kept short deliberately — every option here must map to a real backend
// field, so this grows as the backend does rather than showing dead controls.
const TIMEZONES = [
  "Asia/Ho_Chi_Minh",
  "Asia/Bangkok",
  "Asia/Singapore",
  "Asia/Tokyo",
  "UTC",
];

export function SystemTab({
  preferences,
  onSaved,
}: {
  preferences: UserPreferences | null;
  onSaved: (next: UserPreferences) => void;
}) {
  const t = useTranslations("settings.system");
  const tc = useTranslations("common");
  const { setLocale } = useLocale();
  const [draft, setDraft] = useState<UserPreferences | null>(preferences);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sync the form when the parent finishes loading
    setDraft(preferences);
  }, [preferences]);

  if (!draft) {
    return (
      <Card>
        <div className="h-4 w-48 animate-pulse rounded bg-[#E5EBF5] dark:bg-slate-800" />
      </Card>
    );
  }

  const isDirty =
    preferences !== null &&
    (draft.language !== preferences.language ||
      draft.timezone !== preferences.timezone ||
      draft.notifyTokenExpiry !== preferences.notifyTokenExpiry);

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      onSaved(
        await updatePreferences({
          language: draft.language,
          timezone: draft.timezone,
          notifyTokenExpiry: draft.notifyTokenExpiry,
        }),
      );
      setSaved(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("saveError"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      {error && <ErrorNote>{error}</ErrorNote>}
      {saved && !isDirty && <SuccessNote>{tc("genericSuccess")}</SuccessNote>}

      <Card>
        <h2 className="text-[15px] font-bold text-[#17243D] dark:text-slate-100">
          {t("title")}
        </h2>
        <p className="mt-1 text-[13px] text-[#71819A] dark:text-slate-400">
          {t("subtitle")}
        </p>

        <div className="mt-2 divide-y divide-[#E5EBF5] dark:divide-slate-800">
          <SettingRow
            label={t("language")}
            description={t("languageDescription")}
            control={
              <select
                aria-label={t("language")}
                value={draft.language}
                onChange={(event) => {
                  const next = event.target.value as UserPreferences["language"];
                  setDraft({ ...draft, language: next });
                  // Apply immediately so the user can preview the change
                  // before deciding to save it — mirrors the theme tab.
                  setLocale(next);
                }}
                className={SELECT_CLASS}
              >
                <option value="vi">{t("languageVi")}</option>
                <option value="en">{t("languageEn")}</option>
              </select>
            }
          />

          <SettingRow
            label={t("timezone")}
            description={t("timezoneDescription")}
            control={
              <select
                aria-label={t("timezone")}
                value={draft.timezone}
                onChange={(event) =>
                  setDraft({ ...draft, timezone: event.target.value })
                }
                className={SELECT_CLASS}
              >
                {TIMEZONES.map((zone) => (
                  <option key={zone} value={zone}>
                    {zone}
                  </option>
                ))}
              </select>
            }
          />

          <SettingRow
            label={t("tokenExpiryAlert")}
            description={t("tokenExpiryAlertDescription")}
            control={
              <button
                type="button"
                role="switch"
                aria-checked={draft.notifyTokenExpiry}
                aria-label={t("tokenExpiryAlert")}
                onClick={() =>
                  setDraft({
                    ...draft,
                    notifyTokenExpiry: !draft.notifyTokenExpiry,
                  })
                }
                className={`relative h-6 w-11 rounded-full transition ${
                  draft.notifyTokenExpiry
                    ? "bg-[#2563EB]"
                    : "bg-[#C9D4E8] dark:bg-slate-700"
                }`}
              >
                <span
                  className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-transform ${
                    draft.notifyTokenExpiry ? "left-[22px]" : "left-0.5"
                  }`}
                />
              </button>
            }
          />
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-2.5 border-t border-app-border pt-5">
          <PrimaryButton onClick={handleSave} disabled={saving || !isDirty}>
            {saving ? tc("saving") : tc("save")}
          </PrimaryButton>
          {isDirty && preferences && (
            <SecondaryButton
              disabled={saving}
              onClick={() => {
                setDraft(preferences);
                setLocale(preferences.language);
                setError(null);
                setSaved(false);
              }}
            >
              Hủy thay đổi
            </SecondaryButton>
          )}
          {isDirty && (
            <span className="text-[13px] text-app-ink-muted">
              {tc("unsavedChanges")}
            </span>
          )}
        </div>
      </Card>
    </div>
  );
}
