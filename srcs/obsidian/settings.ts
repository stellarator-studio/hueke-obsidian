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
import { openNewLedger } from "../ui/views/new-ledger";
import type HuekePlugin from "./main";

/**
 * How a .hueke file opens: in its reading view, or in source mode, or as Obsidian opens notes.
 * Except with Obsidian's way, editing one is in source mode, so Live Preview does not render
 * `#tag` or `- ` lines.
 */
export type OpenMode = "reading" | "source" | "default";

const OPEN_MODES: readonly OpenMode[] = ["reading", "source", "default"];

/** The shared settings, with the scope as vault paths, and those of Obsidian's editor. */
export interface HuekeSettings extends LedgerSettings {
  readonly openMode: OpenMode;
}

export const DEFAULT_SETTINGS: HuekeSettings = { ...DEFAULT_LEDGER_SETTINGS, openMode: "reading" };

/**
 * Settings read back from saved data. From earlier versions, a single `root` becomes the scope,
 * and `sourceMode` turned off becomes Obsidian's way of opening files.
 */
export function settingsFrom(data: unknown): HuekeSettings {
  const d = savedObject(data);
  const scope = savedText(d, "scope", savedText(d, "root", ""));
  const openMode =
    OPEN_MODES.find((m) => m === d.openMode) ??
    (d.sourceMode === false ? "default" : DEFAULT_SETTINGS.openMode);
  return { ...ledgerSettingsFrom({ ...d, scope }), openMode };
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
      if (message === undefined)
        list.createEl("li", {
          text: this.plugin.settings.hiddenLedgers.includes(root)
            ? t("settings.roots.hidden", { root })
            : root,
        });
      else
        list.createEl("li", {
          cls: "hueke-root-failed",
          text: t("settings.roots.failed", { root, message }),
        });
    }

    this.#newLedger();
    for (const field of loading?.fields ?? []) this.#field(field);
    for (const group of SHARED_SETTINGS) {
      if (group === loading) continue;
      new Setting(containerEl).setName(t(group.title)).setHeading();
      for (const field of group.fields) this.#field(field);
    }

    new Setting(containerEl).setName(t("settings.editor")).setHeading();

    new Setting(containerEl)
      .setName(t("settings.openMode"))
      .setDesc(t("settings.openMode.desc"))
      .addDropdown((d) => {
        for (const mode of OPEN_MODES) d.addOption(mode, t(`settings.openMode.${mode}`));
        d.setValue(this.plugin.settings.openMode).onChange(async (value) => {
          const openMode = OPEN_MODES.find((m) => m === value);
          if (openMode) await this.plugin.update({ openMode }, false);
        });
      });
  }

  /** A button that creates another ledger, beside those found. */
  #newLedger(): void {
    new Setting(this.containerEl).addButton((b) =>
      b.setButtonText(t("newLedger.title")).onClick(() => {
        openNewLedger(this.plugin.host, () => {
          // The list of ledgers found has the new one.
          // eslint-disable-next-line @typescript-eslint/no-deprecated
          this.display();
        });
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
