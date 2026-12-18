import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts", ".icloud-dupes/**", "**/* 2.*"]),
  {
    rules: {
      // Off: React Compiler style rules that flag the app's established patterns (reset state when a prop
      // changes, read the clock during render, set a ref-like value before state exists); rewriting
      // ~28 places would risk behavior for no bug found. Revisit if the React Compiler is turned on.
      "react-hooks/set-state-in-effect": "off",
      "react-hooks/purity": "off",
      "react-hooks/immutability": "off",
      // `const { x: _x, ...rest } = obj` is how a field is dropped on purpose.
      "@typescript-eslint/no-unused-vars": ["warn", { ignoreRestSiblings: true, varsIgnorePattern: "^_" }],
    },
  },
  {
    // Test scripts use `cond || fail(...)`-style checks and loose fakes for IndexedDB.
    files: ["scripts/**"],
    rules: {
      "@typescript-eslint/no-unused-expressions": "off",
      "@typescript-eslint/no-explicit-any": "off",
    },
  },
]);
