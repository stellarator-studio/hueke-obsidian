import { readFileSync } from "node:fs";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // SVG and Markdown files are imported as their text, as esbuild's `text` loader does for the plugin.
  plugins: [
    {
      name: "file-text",
      enforce: "pre",
      load(id) {
        return id.endsWith(".svg") || id.endsWith(".md")
          ? `export default ${JSON.stringify(readFileSync(id, "utf8"))};`
          : null;
      },
    },
  ],
  // The timers are those of `window`, which the tests, run without a page, do not have otherwise.
  // A form starts at the time of the device, in its zone: that of the tests' ledgers.
  test: {
    setupFiles: ["tests/window.ts"],
    include: ["tests/**/*.test.ts"],
    env: { TZ: "Asia/Taipei" },
  },
});
