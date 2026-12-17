import { PluginSettingTab, Setting, type App } from "obsidian";
import { t } from "../i18n";
import { savedObject, savedText } from "../ledger/saved";
import {
  DEFAULT_LEDGER_SETTINGS,
  ledgerSettingsFrom,
  SHARED_SETTINGS,
  type LedgerSettings,
  type SettingField,
} from "../ui/settings";
import type HuekePlugin from "./main";

/** The shared settings, with the scope as vault paths, and those of Obsidian's editor. */
export interface HuekeSettings extends LedgerSettings {
  /** Open .hueke files in source mode, so Live Preview does not render `#tag` or `- ` lines. */
  readonly sourceMode: boolean;
}

export const DEFAULT_SETTINGS: HuekeSettings = { ...DEFAULT_LEDGER_SETTINGS, sourceMode: true };

/** Settings read back from saved data; a single `root` from earlier versions becomes the scope. */
export function settingsFrom(data: unknown): HuekeSettings {
  const d = savedObject(data);
  const scope = savedText(d, "scope", savedText(d, "root", ""));
  return { ...ledgerSettingsFrom({ ...d, scope }), sourceMode: d.sourceMode !== false };
}

export class HuekeSettingTab extends PluginSettingTab {
  constructor(
    app: App,
    private readonly plugin: HuekePlugin,
  ) {
    super(app, plugin);
  }

  override display(): void {
    const { containerEl } = this;
    containerEl.empty();

    // The loading settings come first, with where ledgers are looked for and the roots found.
    const loading = SHARED_SETTINGS.find((g) => g.title === "settings.loading");
    new Setting(containerEl).setName(t("settings.loading")).setHeading();

    new Setting(containerEl)
      .setName(t("settings.scope"))
      .setDesc(t("settings.scope.desc"))
      .addTextArea((text) => {
        text.inputEl.rows = 4;
        text
          .setPlaceholder("Finance/ledger\nTrips/japan.hueke")
          .setValue(this.plugin.settings.scope);
        // Reload only when the text is committed, not on every key.
        text.inputEl.addEventListener("change", () => {
          void this.plugin.update({ scope: text.getValue() }, true).then(() => {
            // getSettingDefinitions replaces display from Obsidian 1.13; older versions need this.
            // eslint-disable-next-line @typescript-eslint/no-deprecated
            this.display();
          });
        });
      });

    // The roots found, those that failed to load with why, in the order of their paths.
    const { store } = this.plugin;
    const failures = store.failures;
    const roots = [...store.roots.keys()].sort();
    const found = containerEl.createDiv({ cls: "setting-item-description hueke-roots" });
    found.createDiv({ text: t("settings.roots", { count: roots.length }) });
    const list = found.createEl("ul");
    for (const root of roots) {
      const message = failures.get(root);
      if (message === undefined) list.createEl("li", { text: root });
      else
        list.createEl("li", {
          cls: "hueke-root-failed",
          text: t("settings.roots.failed", { root, message }),
        });
    }

    for (const field of loading?.fields ?? []) this.#field(field);
    for (const group of SHARED_SETTINGS) {
      if (group === loading) continue;
      new Setting(containerEl).setName(t(group.title)).setHeading();
      for (const field of group.fields) this.#field(field);
    }

    new Setting(containerEl).setName(t("settings.editor")).setHeading();

    new Setting(containerEl)
      .setName(t("settings.sourceMode"))
      .setDesc(t("settings.sourceMode.desc"))
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.sourceMode).onChange(async (sourceMode) => {
          await this.plugin.update({ sourceMode }, false);
        }),
      );
  }

  /** One of the shared settings, as Obsidian draws a setting. */
  #field(field: SettingField): void {
    const setting = new Setting(this.containerEl).setName(t(field.name)).setDesc(t(field.desc));
    const { settings } = this.plugin;
    switch (field.kind) {
      case "toggle":
        setting.addToggle((toggle) =>
          toggle.setValue(field.get(settings)).onChange(async (v) => {
            await this.plugin.update(field.set(v), field.reload);
          }),
        );
        break;
      case "choice":
        setting.addDropdown((d) => {
          for (const [value, text] of field.options()) d.addOption(value, text);
          d.setValue(field.get(settings)).onChange(async (v) => {
            const change = field.set(v);
            await this.plugin.update(change, field.reload);
            // The page itself is in the language just left.
            // eslint-disable-next-line @typescript-eslint/no-deprecated
            if (change.language !== undefined) this.display();
          });
        });
        break;
      case "text":
        setting.addText((text) => {
          text.setPlaceholder(field.placeholder).setValue(field.get(settings));
          // Saved only when the text is committed, not on every key.
          text.inputEl.addEventListener("change", () => {
            void this.plugin.update(field.set(text.getValue()), field.reload);
          });
        });
        break;
    }
  }
}
