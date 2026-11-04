export const THEME_STORAGE_KEY = "theme-mode";

// This runs before hydration so the first painted frame matches the saved
// preference and React does not need to render a raw <script> from a client
// component.
export const THEME_INIT_SCRIPT = `
try {
  var stored = localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)});
  var mode = (stored === "light" || stored === "dark" || stored === "system") ? stored : "system";
  var theme = mode === "system"
    ? (window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark")
    : mode;
  document.documentElement.classList.toggle("dark", theme === "dark");
} catch (e) {}
`;
