import type { Config } from "tailwindcss";

const c = (v: string) => `rgb(var(--${v}) / <alpha-value>)`;

const config: Config = {
  darkMode: "class",
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        bg: c("bg"),
        surface: c("surface"),
        "surface-2": c("surface-2"),
        ink: c("ink"),
        muted: c("muted"),
        line: c("line"),
        primary: c("primary"),
        deep: c("deep"),
        pink: c("pink"),
        coral: c("coral"),
        sun: c("sun"),
        mint: c("mint"),
      },
      fontFamily: {
        display: ["var(--font-display)"],
        body: ["var(--font-body)"],
      },
      borderRadius: { card: "24px", tile: "28px" },
      boxShadow: {
        soft: "var(--shadow-soft)",
        lift: "var(--shadow-lift)",
        clay: "var(--shadow-clay)",
      },
      keyframes: {
        float: {
          "0%,100%": { transform: "translateY(0) rotate(0deg)" },
          "50%": { transform: "translateY(-14px) rotate(3deg)" },
        },
        blob: {
          "0%,100%": { borderRadius: "60% 40% 55% 45% / 50% 60% 40% 50%" },
          "50%": { borderRadius: "42% 58% 40% 60% / 58% 42% 58% 42%" },
        },
        wave: {
          "0%,60%,100%": { transform: "rotate(0)" },
          "70%": { transform: "rotate(18deg)" },
          "80%": { transform: "rotate(-8deg)" },
          "90%": { transform: "rotate(14deg)" },
        },
        pop: { "0%": { transform: "scale(0.8)", opacity: "0" }, "100%": { transform: "scale(1)", opacity: "1" } },
        flame: {
          "0%,100%": { transform: "scale(1) rotate(-2deg)" },
          "50%": { transform: "scale(1.1) rotate(3deg)" },
        },
      },
      animation: {
        float: "float 7s ease-in-out infinite",
        blob: "blob 14s ease-in-out infinite",
        wave: "wave 3.2s ease-in-out infinite",
        flame: "flame 1.6s ease-in-out infinite",
      },
    },
  },
  plugins: [],
};
export default config;
