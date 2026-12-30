import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist"] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
    plugins: {
      "react-hooks": reactHooks,
      "react-refresh": reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "react-refresh/only-export-components": [
        "warn",
        { allowConstantExport: true },
      ],

      // Unused variables: allow _-prefixed names to mark intentionally unused
      // parameters (e.g. interface-required params that aren't needed yet).
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_" },
      ],

      // Always use braces around control-flow bodies (if/else/for/while).
      "curly": "error",

      // Colours belong to the theme, so that a theme can change them all.
      "no-restricted-syntax": [
        "error",
        {
          selector: "Literal[value=/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/]",
          message: "No hex colours outside src/theme: use CT, theme.neutral[…] or a theme class (text-neutral-500).",
        },
      ],
    },
  },
  {
    // The theme's values, and the parties' own colours, which no theme decides.
    files: ["src/theme/**", "src/datasets/parties.ts", "tailwind.config.ts"],
    rules: { "no-restricted-syntax": "off" },
  }
);
