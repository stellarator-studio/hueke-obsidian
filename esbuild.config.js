// Bundles the plugin into dist/ with hueke inlined. Obsidian provides `obsidian` and
// CodeMirror at run time, so they stay external. With HUEKE_PLUGIN_DIR set, the built files
// are also copied there, such as a vault's .obsidian/plugins/hueke/.

import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import esbuild from "esbuild";

const watch = process.argv.includes("--watch");
const target = process.env.HUEKE_PLUGIN_DIR;
// Files copied into dist/ as they are, by their name there and their source.
const STATIC = { "manifest.json": "manifest.json" };
// The styles: one file that imports the components' files in order, which Obsidian needs as one.
const STYLES = "assets/styles.css";

/** The styles as one file: each `@import` of a component's file replaced by its content. */
function styles() {
  return readFileSync(STYLES, "utf8").replace(/^@import "(.+)";$/gm, (_, path) =>
    readFileSync(join(dirname(STYLES), path), "utf8"),
  );
}

const install = {
  name: "install",
  setup(build) {
    build.onEnd((result) => {
      if (result.errors.length > 0) return;
      for (const [file, source] of Object.entries(STATIC)) copyFileSync(source, join("dist", file));
      writeFileSync(join("dist", "styles.css"), styles());
      if (target === undefined) return;
      mkdirSync(target, { recursive: true });
      for (const file of ["main.js", "styles.css", ...Object.keys(STATIC)])
        copyFileSync(join("dist", file), join(target, file));
      console.log(`copied to ${target}`);
    });
  },
};

const context = await esbuild.context({
  entryPoints: ["srcs/obsidian/main.ts"],
  bundle: true,
  outfile: "dist/main.js",
  format: "cjs",
  platform: "browser",
  // Packages in the bundle use syntax that iOS reads only from 16.4, such as static blocks: one
  // such place and the whole file does not load, so it is rewritten for older ones.
  target: ["es2022", "ios15"],
  loader: { ".svg": "text" },
  external: ["obsidian", "@codemirror/*"],
  sourcemap: watch ? "inline" : false,
  minify: !watch,
  logLevel: "info",
  plugins: [install],
});

if (watch) await context.watch();
else {
  await context.rebuild();
  await context.dispose();
}
