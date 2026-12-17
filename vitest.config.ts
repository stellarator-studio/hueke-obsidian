import { readFileSync } from "node:fs";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // SVG files are imported as their text, as esbuild's `text` loader does for the plugin.
  plugins: [
    {
      name: "svg-text",
      enforce: "pre",
      load(id) {
        return id.endsWith(".svg")
          ? `export default ${JSON.stringify(readFileSync(id, "utf8"))};`
          : null;
      },
    },
  ],
  // A form starts at the time of the device, in its zone: that of the tests' ledgers.
  test: { include: ["tests/**/*.test.ts"], env: { TZ: "Asia/Taipei" } },
});
