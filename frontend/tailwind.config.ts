import tailwindAnimate from "tailwindcss-animate";
import plugin from "tailwindcss/plugin";
import type { Config } from "tailwindcss";
import { cssVariables } from "./src/theme/cssVariables";
import { DEFAULT_THEME, THEMES } from "./src/theme/themes";
import { STEPS } from "./src/theme/types";

// Every colour class resolves to a CSS variable that the theme fills in
// (src/theme/cssVariables.ts), so a theme is one file of values and no markup changes.
const v = (name: string) => `rgb(var(--${name}) / <alpha-value>)`;
const scale = (name: string) => Object.fromEntries(STEPS.map(step => [step, v(`${name}-${step}`)]));
const pair = (name: string) => ({ DEFAULT: v(name), foreground: v(`${name}-foreground`) });

const config: Config = {
  darkMode: ["class"],
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    container: {
      center: true,
      padding: "2rem",
      screens: {
        "2xl": "1400px",
      },
    },
    // The whole palette: Tailwind's own colour families (slate, blue, …) are not
    // available, so a class cannot name a colour the theme does not own.
    colors: {
      transparent: "transparent",
      current: "currentColor",
      inherit: "inherit",
      white: "#ffffff",
      black: "#000000",
      neutral: scale("neutral"),
      brand: scale("brand"),
      compare: scale("compare"),
      danger: scale("danger"),
      alt: scale("alt"),
      positive: v("positive"),
      negative: v("negative"),
      tooltip: { ...pair("tooltip"), muted: v("tooltip-muted"), faint: v("tooltip-faint") },
      level: {
        country: pair("level-country"),
        region: pair("level-region"),
        municipality: pair("level-municipality"),
        regso: pair("level-regso"),
        deso: pair("level-deso"),
      },

      border: v("border"),
      input: v("input"),
      ring: v("ring"),
      background: v("background"),
      foreground: v("foreground"),
      primary: pair("primary"),
      secondary: pair("secondary"),
      destructive: pair("destructive"),
      muted: pair("muted"),
      accent: pair("accent"),
      popover: pair("popover"),
      card: pair("card"),
    },
    extend: {
      fontFamily: {
        sans: ["var(--font-sans)"],
      },
      fontSize: {
        "2xs": `${THEMES[DEFAULT_THEME].text.tick}px`,
      },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
      },
      keyframes: {
        "accordion-down": {
          from: {
            height: "0",
          },
          to: {
            height: "var(--radix-accordion-content-height)",
          },
        },
        "accordion-up": {
          from: {
            height: "var(--radix-accordion-content-height)",
          },
          to: {
            height: "0",
          },
        },
      },
      animation: {
        "accordion-down": "accordion-down 0.2s ease-out",
        "accordion-up": "accordion-up 0.2s ease-out",
      },
    },
  },
  plugins: [
    tailwindAnimate,
    // The default theme on :root, and every theme under its own data-theme value.
    plugin(({ addBase }) => addBase({
      ":root": cssVariables(THEMES[DEFAULT_THEME]),
      ...Object.fromEntries(Object.entries(THEMES).map(([id, t]) => [`:root[data-theme="${id}"]`, cssVariables(t)])),
    })),
  ],
};

export default config;
