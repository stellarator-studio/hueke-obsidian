import js from "@eslint/js";
import prettier from "eslint-config-prettier";
import tseslint from "typescript-eslint";

// The plugin runs on Obsidian mobile too, where Node is not available.
const NO_NODE = { group: ["node:*", "fs", "path"], message: "Obsidian mobile has no Node." };
// Everything outside srcs/obsidian/ is shared with other platforms, such as a web page.
const SHARED = [
  NO_NODE,
  { group: ["obsidian"], message: "Only srcs/obsidian/ uses Obsidian." },
  { group: ["**/obsidian/*"], message: "Shared code does not depend on the plugin." },
];
// The ledger model draws nothing, so it is tested on its own.
const LEDGER = [
  ...SHARED,
  { group: ["@codemirror/*"], message: "srcs/ledger/ draws nothing." },
  { group: ["**/ui/*"], message: "srcs/ledger/ does not depend on the views." },
];

export default tseslint.config(
  { ignores: [".work/", "dist/"] },
  js.configs.recommended,
  tseslint.configs.strictTypeChecked,
  {
    languageOptions: { parserOptions: { projectService: true } },
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
    },
  },
  {
    files: ["*.js"],
    extends: [tseslint.configs.disableTypeChecked],
    languageOptions: { globals: { process: "readonly", console: "readonly" } },
  },
  // A later block replaces the rule of an earlier one, so each repeats the patterns before it.
  {
    files: ["srcs/**/*.ts"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [NO_NODE] }],
      "no-restricted-globals": ["error", "process", "Buffer"],
    },
  },
  {
    files: ["srcs/ui/**/*.ts", "srcs/i18n/**/*.ts"],
    rules: { "no-restricted-imports": ["error", { patterns: SHARED }] },
  },
  {
    files: ["srcs/ledger/**/*.ts"],
    rules: { "no-restricted-imports": ["error", { patterns: LEDGER }] },
  },
  prettier,
);
