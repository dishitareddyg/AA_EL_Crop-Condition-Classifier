import type { Config } from "tailwindcss";
const c = (v: string) => `hsl(var(--${v}) / <alpha-value>)`;
export default {
  darkMode: ["class", '[data-theme="dark"]'],
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        background: c("background"), foreground: c("foreground"), card: c("card"), muted: c("muted"),
        "muted-foreground": c("muted-foreground"), border: c("border"), primary: c("primary"),
        "primary-foreground": c("primary-foreground"), accent: c("accent"), success: c("success"),
        warning: c("warning"), danger: c("danger"), info: c("info"),
      },
      fontFamily: { sans: ["Inter", "ui-sans-serif", "system-ui", "Segoe UI", "Roboto", "sans-serif"], mono: ["ui-monospace", "SFMono-Regular", "Menlo", "monospace"] },
      keyframes: { fadeUp: { from: { opacity: "0", transform: "translateY(6px)" }, to: { opacity: "1", transform: "none" } } },
      animation: { "fade-up": "fadeUp .35s ease-out both" },
    },
  },
  plugins: [],
} satisfies Config;
