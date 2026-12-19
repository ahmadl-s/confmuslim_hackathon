import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./lib/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-inter)", "system-ui", "sans-serif"],
      },
      // Short highlight for a newly arrived card; used only as motion-safe:animate-new-card.
      keyframes: {
        "new-card": {
          "0%, 40%": { backgroundColor: "#ccfbf1" }, // teal-100
          "100%": { backgroundColor: "#ffffff" },
        },
      },
      animation: {
        "new-card": "new-card 2.5s ease-out 1",
      },
    },
  },
  plugins: [],
};

export default config;
