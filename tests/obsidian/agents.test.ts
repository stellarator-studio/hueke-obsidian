import { readdirSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { AGENT_FILES, writeAgentFiles, type AgentFileAdapter } from "../../srcs/obsidian/agents";

const PLUGIN = "config/plugins/hueke";
const ROOT = `${PLUGIN}/.agents/hueke`;

/** A vault in memory, with its folders, that notes each change made to it. */
let files: Map<string, string>;
let folders: Set<string>;
let changes: string[];

const parent = (path: string): string => path.slice(0, path.lastIndexOf("/"));

const adapter: AgentFileAdapter = {
  exists: (path) => Promise.resolve(files.has(path) || folders.has(path)),
  list: (path) =>
    Promise.resolve({
      files: [...files.keys()].filter((x) => parent(x) === path),
      folders: [...folders].filter((x) => parent(x) === path),
    }),
  mkdir: (path) => {
    expect(folders).toContain(parent(path));
    folders.add(path);
    return Promise.resolve();
  },
  read: (path) => Promise.resolve(files.get(path) ?? ""),
  remove: (path) => {
    changes.push(`remove ${path}`);
    files.delete(path);
    return Promise.resolve();
  },
  rmdir: (path) => {
    changes.push(`rmdir ${path}`);
    for (const x of [...files.keys()]) if (x.startsWith(`${path}/`)) files.delete(x);
    for (const x of [...folders]) if (x === path || x.startsWith(`${path}/`)) folders.delete(x);
    return Promise.resolve();
  },
  write: (path, text) => {
    expect(folders).toContain(parent(path));
    changes.push(`write ${path}`);
    files.set(path, text);
    return Promise.resolve();
  },
};

const written = (): Record<string, string> =>
  Object.fromEntries([...files].map(([path, text]) => [path.slice(PLUGIN.length + 1), text]));

beforeEach(() => {
  files = new Map();
  folders = new Set([PLUGIN]);
  changes = [];
});

describe("the instructions for AI agents in the plugin's folder", () => {
  it("has every file Core ships", () => {
    const shipped = readdirSync("node_modules/@hueke/hueke/assets/.agents/hueke", {
      recursive: true,
      encoding: "utf8",
    }).filter((x) => x.endsWith(".md"));
    const paths = shipped.map((x) => `.agents/hueke/${x.replaceAll("\\", "/")}`);
    expect(Object.keys(AGENT_FILES).sort()).toEqual(paths.sort());
  });

  it("writes them once, and not again while they are the same", async () => {
    await writeAgentFiles(adapter, PLUGIN);
    expect(written()).toEqual(AGENT_FILES);
    changes = [];
    await writeAgentFiles(adapter, PLUGIN);
    expect(changes).toEqual([]);
  });

  it("writes only a file that differs", async () => {
    await writeAgentFiles(adapter, PLUGIN);
    files.set(`${ROOT}/AGENTS.md`, "older");
    changes = [];
    await writeAgentFiles(adapter, PLUGIN);
    expect(changes).toEqual([`write ${ROOT}/AGENTS.md`]);
    expect(written()).toEqual(AGENT_FILES);
  });

  it("removes what an older version left, and nothing outside its folder", async () => {
    await writeAgentFiles(adapter, PLUGIN);
    files.set(`${ROOT}/references/old.md`, "old");
    folders.add(`${ROOT}/gone`);
    files.set(`${ROOT}/gone/old.md`, "old");
    files.set(`${PLUGIN}/.agents/mine.md`, "mine");
    files.set(`${PLUGIN}/data.json`, "{}");
    changes = [];
    await writeAgentFiles(adapter, PLUGIN);
    expect(changes.sort()).toEqual([`remove ${ROOT}/references/old.md`, `rmdir ${ROOT}/gone`]);
    expect(written()).toEqual({ ...AGENT_FILES, ".agents/mine.md": "mine", "data.json": "{}" });
  });
});
