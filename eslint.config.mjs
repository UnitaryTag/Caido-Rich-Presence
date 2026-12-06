import {
  defaultConfig,
  designPlugin,
  designRules,
} from "@caido/eslint-config";

/** @type {import('eslint').Linter.Config } */
export default [
  ...defaultConfig(),
  {
    files: ["packages/frontend/src/**/*.{ts,vue}"],
    plugins: { design: designPlugin },
    rules: designRules,
  },
  {
    // The backend runs in Caido's QuickJS/LLRT runtime, not a browser.
    files: ["packages/backend/src/**/*.ts"],
    rules: { "compat/compat": "off" },
  },
]
