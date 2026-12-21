import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        "yt-canvas": "var(--yt-canvas)",
        "yt-surface": "var(--yt-surface)",
        "yt-border": "var(--yt-border)",
        "yt-ink": "var(--yt-ink)",
        "yt-muted": "var(--yt-muted)",
        "yt-brand": "var(--yt-brand)",
      },
      borderRadius: {
        "yt-card": "var(--yt-radius-card)",
        "yt-control": "var(--yt-radius-control)",
      },
      boxShadow: {
        "yt-card": "var(--yt-shadow-card)",
        "yt-hover": "var(--yt-shadow-hover)",
      },
      fontFamily: {
        sans: ["var(--font-geist-sans)", "system-ui", "-apple-system", "sans-serif"],
      },
    },
  },
};

export default config;
