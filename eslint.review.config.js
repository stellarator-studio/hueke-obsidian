// The source code part of Obsidian's automated review of community plugins, run here before a
// release is reviewed there; its lint of the styles is not. It follows the scanner's configuration
// that eslint-plugin-obsidianmd documents (docs/configuration.md, "Community plugin scanner
// configuration"), with the rules for newly submitted plugins. An error there keeps a release from
// being installed from Obsidian, and is an error here; some errors here are only warnings there.
//
// The plugin stays at the version the scanner runs, 0.5.0, which may be behind the latest: later
// ones let pass some of what the scanner reports. To raise it, compare what it finds with a review
// there, and this file with that document.

import obsidianmd from "eslint-plugin-obsidianmd";
import { defineConfig, globalIgnores } from "eslint/config";

/** The same severity for several rules. */
const all = (severity, names) => Object.fromEntries(names.map((name) => [name, severity]));

export default defineConfig([
  // What the scanner leaves out, as far as this repository has it, and what is not committed.
  globalIgnores([
    ".work",
    "dist",
    "**/tests/**",
    "**/i18n/**",
    "**/vite*",
    "**/{esbuild,eslint}.*",
  ]),
  { languageOptions: { parserOptions: { projectService: true } } },
  ...obsidianmd.configs.recommended,
  {
    files: ["**/*.ts"],
    rules: {
      ...all("error", [
        "no-eval",
        "@typescript-eslint/no-implied-eval",
        "no-unsanitized/method",
        "no-unsanitized/property",
        "obsidianmd/regex-lookbehind",
        "obsidianmd/no-forbidden-elements",
        // For the plugins submitted last.
        "obsidianmd/settings-tab/no-manual-html-headings",
        "obsidianmd/settings-tab/no-problematic-settings-headings",
        "obsidianmd/sample-names",
        "obsidianmd/no-sample-code",
        "obsidianmd/platform",
        "obsidianmd/no-plugin-as-component",
        "obsidianmd/detach-leaves",
        "obsidianmd/no-static-styles-assignment",
        "obsidianmd/no-view-references-in-plugin",
        "obsidianmd/no-unsupported-api",
      ]),
      ...all("off", [
        "no-undef",
        "@typescript-eslint/restrict-template-expressions",
        "@typescript-eslint/no-base-to-string",
        "import/no-unresolved",
      ]),
    },
  },
  // The scanner checks these two files in its own way; a problem in them stops a release as well.
  { files: ["manifest.json"], rules: { "obsidianmd/validate-manifest": "error" } },
  { files: ["LICENSE"], rules: { "obsidianmd/validate-license": "error" } },
  {
    linterOptions: { reportUnusedDisableDirectives: "off", reportUnusedInlineConfigs: "off" },
  },
]);
