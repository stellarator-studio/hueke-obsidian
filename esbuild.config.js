// Bundles the plugin into dist/ with hueke inlined. Obsidian provides `obsidian` and
// CodeMirror at run time, so they stay external. With HUEKE_PLUGIN_DIR set, the built files
// are also copied there, such as a vault's .obsidian/plugins/hueke/. A build that is not watched
// ends main.js with the licenses of the packages in it, as they require of copies.

import {
  appendFileSync,
  copyFileSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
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

/** The licenses of the packages that went into the bundle, as one comment that stays in it. */
function licenses(metafile) {
  const folders = Object.values(metafile.outputs)
    .flatMap((output) => Object.entries(output.inputs))
    .filter(([, { bytesInOutput }]) => bytesInOutput > 0)
    .map(([path]) => /^.*node_modules\/(?:@[^/]+\/)?[^/]+(?=\/)/.exec(path)?.[0])
    .filter((folder) => folder !== undefined);
  const texts = [...new Set(folders)].map((folder) => {
    const { name, version } = JSON.parse(readFileSync(join(folder, "package.json"), "utf8"));
    const file = readdirSync(folder).find((f) => /^licen[sc]e(\.|$)/i.test(f));
    if (file === undefined) throw new Error(`${name} has no license file`);
    const text = readFileSync(join(folder, file), "utf8").replaceAll("\r\n", "\n").trim();
    if (text.includes("*/")) throw new Error(`${name}'s license would end the comment`);
    return `${name} ${version}\n\n${text}\n`;
  });
  return `/*!\nThis file includes the following packages.\n\n${texts.sort().join("\n---\n\n")}*/\n`;
}

const install = {
  name: "install",
  setup(build) {
    build.onEnd((result) => {
      if (result.errors.length > 0) return;
      if (!watch) appendFileSync(join("dist", "main.js"), licenses(result.metafile));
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
  loader: { ".svg": "text", ".md": "text" },
  external: ["obsidian", "@codemirror/*"],
  sourcemap: watch ? "inline" : false,
  minify: !watch,
  metafile: true,
  logLevel: "info",
  plugins: [install],
});

if (watch) await context.watch();
else {
  await context.rebuild();
  await context.dispose();
}
