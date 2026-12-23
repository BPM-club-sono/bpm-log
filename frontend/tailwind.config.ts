import type { Config } from "tailwindcss";

// Les valeurs vivent dans src/theme.css. `colors` REMPLACE la palette de Tailwind :
// une couleur hors thème ne produit aucun style.
export default {
  // Un survol ne reste pas collé après un toucher.
  future: { hoverOnlyWhenSupported: true },
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    colors: {
      transparent: "transparent",
      current: "currentColor",
      // Réservés aux étiquettes imprimées et au voile des photos et dialogues.
      black: "#000",
      white: "#fff",
      bg: "var(--bg)",
      surface: {
        DEFAULT: "var(--surface)",
        muted: "var(--surface-muted)",
        overlay: "var(--surface-overlay)",
      },
      line: { DEFAULT: "var(--line)", strong: "var(--line-strong)" },
      fg: {
        DEFAULT: "var(--fg)",
        muted: "var(--fg-muted)",
        subtle: "var(--fg-subtle)",
      },
      accent: {
        DEFAULT: "var(--accent)",
        hover: "var(--accent-hover)",
        on: "var(--on-accent)",
        soft: "var(--accent-soft)",
        fg: "var(--accent-fg)",
      },
      success: {
        DEFAULT: "var(--success)",
        soft: "var(--success-soft)",
        fg: "var(--success-fg)",
      },
      warning: {
        DEFAULT: "var(--warning)",
        soft: "var(--warning-soft)",
        fg: "var(--warning-fg)",
      },
      danger: {
        DEFAULT: "var(--danger)",
        hover: "var(--danger-hover)",
        on: "var(--on-danger)",
        soft: "var(--danger-soft)",
        fg: "var(--danger-fg)",
      },
      info: {
        DEFAULT: "var(--info)",
        soft: "var(--info-soft)",
        fg: "var(--info-fg)",
      },
      inverse: { DEFAULT: "var(--inverse)", on: "var(--on-inverse)" },
    },
    extend: {
      fontFamily: {
        sans: ["Inter", "system-ui", "sans-serif"],
        display: ['"Barlow Semi Condensed"', '"Arial Narrow"', "sans-serif"],
      },
      boxShadow: {
        card: "var(--shadow-card)",
        overlay: "var(--shadow-overlay)",
      },
    },
  },
  plugins: [],
} satisfies Config;
