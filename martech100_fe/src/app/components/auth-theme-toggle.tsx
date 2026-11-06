"use client";

import { useTranslations } from "next-intl";
import { useTheme } from "../theme";
import { MoonIcon, SunIcon } from "@/app/workspace/components/icons";

/** Theme switch shown in the corner of the login and signup screens. */
export function AuthThemeToggle() {
  const t = useTranslations("components.authThemeToggle");
  const { theme, toggleTheme } = useTheme();
  const label = theme === "dark" ? t("switchToLight") : t("switchToDark");

  return (
    <button
      type="button"
      onClick={toggleTheme}
      title={label}
      aria-label={label}
      className="flex h-9 w-9 items-center justify-center rounded-lg text-[#8290A8] transition-colors hover:bg-[#F1F5FB] hover:text-[#17243D] dark:text-slate-400 dark:hover:bg-white/5 dark:hover:text-slate-100"
    >
      {theme === "dark" ? <SunIcon className="h-5 w-5" /> : <MoonIcon className="h-5 w-5" />}
    </button>
  );
}
