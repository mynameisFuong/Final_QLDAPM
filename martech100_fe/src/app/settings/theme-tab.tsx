"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useTheme, type ThemeMode } from "../theme";
import { ApiError } from "@/lib/api-client";
import { updatePreferences, type UserPreferences } from "@/services/settingsService";
import { Card, ErrorNote } from "./ui";

function Swatch({ mode }: { mode: ThemeMode }) {
  // Miniature window preview so each option reads at a glance.
  const base = "h-12 w-full rounded-lg border";
  if (mode === "light") {
    return <div className={`${base} border-[#D9DCE1] bg-[#F5F4F1]`} />;
  }
  if (mode === "dark") {
    return <div className={`${base} border-slate-700 bg-[#0B1120]`} />;
  }
  return (
    <div className={`${base} relative overflow-hidden border-app-border`}>
      <div className="absolute inset-y-0 left-0 w-1/2 bg-[#F5F4F1]" />
      <div className="absolute inset-y-0 right-0 w-1/2 bg-[#0B1120]" />
    </div>
  );
}

export function ThemeTab({
  preferences,
  onSaved,
}: {
  preferences: UserPreferences | null;
  onSaved: (next: UserPreferences) => void;
}) {
  const t = useTranslations("settings.theme");
  const tc = useTranslations("common");
  const { mode, setMode } = useTheme();
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<ThemeMode | null>(null);

  const OPTIONS: { value: ThemeMode; label: string; hint: string }[] = [
    { value: "light", label: t("light"), hint: t("lightHint") },
    { value: "dark", label: t("dark"), hint: t("darkHint") },
    { value: "system", label: t("system"), hint: t("systemHint") },
  ];

  const selected = preferences?.theme ?? mode;

  const handleSelect = async (next: ThemeMode) => {
    const previous = mode;
    setMode(next);
    setSaving(next);
    setError(null);

    try {
      onSaved(await updatePreferences({ theme: next }));
    } catch (err) {
      setMode(previous);
      setError(err instanceof ApiError ? err.message : t("saveError"));
    } finally {
      setSaving(null);
    }
  };

  return (
    <div className="space-y-4">
      {error && <ErrorNote>{error}</ErrorNote>}

      <Card>
        <h2 className="text-[15px] font-bold text-[#17243D] dark:text-slate-100">
          {t("title")}
        </h2>
        <p className="mt-1 text-[13px] text-app-ink-muted dark:text-slate-400">
          {t("subtitle")}
        </p>

        <fieldset className="mt-5">
          <legend className="sr-only">{t("chooseTheme")}</legend>
          <div className="grid gap-3 sm:grid-cols-3">
            {OPTIONS.map((option) => {
              const isSelected = selected === option.value;
              return (
                <label
                  key={option.value}
                  className={`cursor-pointer rounded-xl border-2 p-3 transition focus-within:ring-2 focus-within:ring-blue-600 focus-within:ring-offset-2 focus-within:ring-offset-app-canvas ${
                    isSelected
                      ? "border-[#2563EB] bg-app-raised shadow-[0_6px_16px_rgba(42,82,139,.12)] dark:bg-blue-500/10 dark:shadow-none"
                      : "border-app-border hover:border-blue-500 hover:bg-app-raised dark:border-slate-800 dark:hover:border-slate-700 dark:hover:bg-blue-500/5"
                  }`}
                >
                  <input
                    type="radio"
                    name="theme"
                    value={option.value}
                    checked={isSelected}
                    onChange={() => handleSelect(option.value)}
                    disabled={saving !== null}
                    className="sr-only"
                  />
                  <Swatch mode={option.value} />
                  <div className="mt-2.5 flex items-center justify-between gap-2">
                    <span className="text-[13px] font-semibold text-[#17243D] dark:text-slate-100">
                      {option.label}
                    </span>
                    {saving === option.value ? (
                      <span className="text-xs text-app-ink-muted dark:text-slate-400">
                        {tc("saving")}
                      </span>
                    ) : (
                      isSelected && (
                        <span aria-hidden="true" className="text-[#3B82F6]">
                          ✓
                        </span>
                      )
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-app-ink-muted dark:text-slate-400">
                    {option.hint}
                  </p>
                </label>
              );
            })}
          </div>
        </fieldset>
      </Card>
    </div>
  );
}
