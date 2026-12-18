// Core's instructions for AI agents, kept as files in the plugin's folder: Obsidian installs only
// the plugin's own three files, so the instructions travel in `main.js` and are written from it.

import agents from "@hueke/hueke/assets/.agents/hueke/AGENTS.md";
import recipes from "@hueke/hueke/assets/.agents/hueke/references/recipes.md";
import syntax from "@hueke/hueke/assets/.agents/hueke/references/syntax.md";

/** What this needs of Obsidian's `DataAdapter`. The vault itself does not list hidden folders. */
export interface AgentFileAdapter {
  exists(path: string): Promise<boolean>;
  list(path: string): Promise<{ files: string[]; folders: string[] }>;
  mkdir(path: string): Promise<void>;
  read(path: string): Promise<string>;
  remove(path: string): Promise<void>;
  rmdir(path: string, recursive: boolean): Promise<void>;
  write(path: string, text: string): Promise<void>;
}

/** The folder that holds only these files: anything else in it is from an older version. */
const ROOT = ".agents/hueke";

/** The folder in it that the other instructions refer to. */
const REFERENCES = `${ROOT}/references`;

/** Each file's text, by its path in the plugin's folder. */
export const AGENT_FILES: Readonly<Record<string, string>> = {
  [`${ROOT}/AGENTS.md`]: agents,
  [`${REFERENCES}/recipes.md`]: recipes,
  [`${REFERENCES}/syntax.md`]: syntax,
};

/**
 * Keeps the instructions in the plugin's folder: removes what an older version left there, then
 * writes the files that are missing or differ.
 */
export async function writeAgentFiles(
  adapter: AgentFileAdapter,
  pluginFolder: string,
): Promise<void> {
  const at = (path: string): string => `${pluginFolder}/${path}`;
  const makeFolder = async (path: string): Promise<void> => {
    if (!(await adapter.exists(at(path)))) await adapter.mkdir(at(path));
  };
  await makeFolder(".agents");
  await makeFolder(ROOT);
  // Before writing: where case is ignored, an old name that differs only in it is the same file.
  const files = new Set(Object.keys(AGENT_FILES).map(at));
  const folders = new Set([at(REFERENCES)]);
  await removeOthers(adapter, at(ROOT), files, folders);
  await makeFolder(REFERENCES);
  for (const [file, text] of Object.entries(AGENT_FILES)) {
    const path = at(file);
    if ((await adapter.exists(path)) && (await adapter.read(path)) === text) continue;
    await adapter.write(path, text);
  }
}

/** Removes what is in a folder, and in the kept folders in it, and is not to be kept. */
async function removeOthers(
  adapter: AgentFileAdapter,
  folder: string,
  keptFiles: ReadonlySet<string>,
  keptFolders: ReadonlySet<string>,
): Promise<void> {
  const { files, folders } = await adapter.list(folder);
  for (const file of files) if (!keptFiles.has(file)) await adapter.remove(file);
  for (const path of folders)
    if (keptFolders.has(path)) await removeOthers(adapter, path, keptFiles, keptFolders);
    else await adapter.rmdir(path, true);
}
