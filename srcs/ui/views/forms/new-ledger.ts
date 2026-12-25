// Creating a ledger: the form, always in a dialog of its own, and what creates one. Its time zone is
// the device's unless another is chosen, and its account roots the built-in ones unless named.

import type { AccountType } from "@hueke/hueke";
import { locale, t } from "../../../i18n";
import { messageOf } from "../../../ledger/format";
import {
  builtinRoots,
  deviceZone,
  isHiddenPath,
  ledgerPath,
  newLedgerText,
  ROOT_LANGUAGES,
  rootProblems,
  scopeWith,
  usualPath,
  withRootsIn,
  type RootNames,
} from "../../../ledger/new";
import { createDiv, createEl, createSpan } from "../../dom";
import type { Host } from "../../host";
import { hiddenWith } from "../../settings";
import { ACCOUNT_TYPES } from "../names";
import { settingChip } from "../chips";
import { button } from "../controls";
import { formField, type Field } from "./foot";
import { zoneItems } from "../../items";

/**
 * Creates a ledger at the path typed, and adds it to the ledger scope when the scope does not
 * look there. Returns its path, or why it could not be created, in words.
 */
async function createLedger(
  host: Host,
  typed: string,
  zone: string,
  roots: RootNames,
): Promise<{ readonly path: string } | { readonly problem: string }> {
  const path = ledgerPath(typed);
  if (isHiddenPath(path)) return { problem: t("newLedger.hidden") };
  try {
    if ((await host.createFile(path, newLedgerText(path, zone, roots))) === "exists")
      return { problem: t("newLedger.exists", { file: path }) };
    const settings = host.settings();
    const scope = scopeWith(settings.scope, path);
    // One hidden at this path before was another ledger.
    const hiddenLedgers = hiddenWith(settings, path, false);
    if (scope !== settings.scope || hiddenLedgers.length < settings.hiddenLedgers.length)
      await host.update({ scope, hiddenLedgers }, scope !== settings.scope);
    return { path };
  } catch (e) {
    // Such as a name the platform does not allow.
    return { problem: messageOf(e) };
  }
}

/** Opens the form in a dialog; `created` gets the new ledger's path once the dialog is closed. */
export function openNewLedger(host: Host, created: (path: string) => void): void {
  const close = host.openDialog({
    title: t("newLedger.title"),
    draw: (el) => {
      drawForm(host, el, {
        created: (path) => {
          close();
          created(path);
        },
        cancel: () => {
          close();
        },
      });
    },
    onClose: () => undefined,
  });
}

/**
 * The form: the path, which starts as the usual one unless a file is there, the time zone, the
 * account roots, and the buttons.
 */
function drawForm(
  host: Host,
  el: HTMLElement,
  o: { readonly created: (path: string) => void; readonly cancel: () => void },
): void {
  const form = createDiv(el, { cls: "hueke-form hueke-new-ledger" });
  // Each part is a field with what it is for right under it.
  const part = (name: string, desc: string): Field => {
    const el = createDiv(form, { cls: "hueke-new-ledger-part" });
    const field = formField(el, name);
    createDiv(el, { cls: "hueke-form-kept", text: desc });
    return field;
  };
  const file = part(t("newLedger.file"), t("newLedger.desc"));
  const usual = usualPath(host.settings().scope);
  const input = createEl(file.row, "input", {
    type: "text",
    cls: "hueke-form-name",
    value: host.store.textOf(usual) === undefined ? usual : "",
    placeholder: "Finance/main.hueke",
    attr: { "aria-label": t("newLedger.file"), spellcheck: "false", autocapitalize: "off" },
  });

  // The device's first in the list, where it is easy to go back to.
  let zone = deviceZone();
  settingChip(part(t("options.timezone"), t("options.timezone.desc")).row, {
    field: t("options.timezone"),
    items: zoneItems([zone]),
    value: zone,
    onChange: (chosen) => {
      zone = chosen;
    },
  });

  const rootFields = new Map<AccountType, Field>();
  const rootInputs = new Map<AccountType, HTMLInputElement>();
  const rootRow = part(t("newLedger.roots"), t("newLedger.roots.desc")).row;
  // Names to start from, in a language of their own: at first the interface's, which stays as it is.
  const languages = createDiv(rootRow, { cls: "hueke-form-row hueke-root-language" });
  createSpan(languages, { cls: "hueke-form-kept", text: t("newLedger.roots.language") });
  let roots: RootNames = {};
  const nameRoots = (code: string): void => {
    const language = ROOT_LANGUAGES.find((l) => l.code === code);
    if (language) roots = withRootsIn(roots, language);
  };
  nameRoots(locale());
  settingChip(languages, {
    field: t("newLedger.roots.language"),
    items: ROOT_LANGUAGES.map(({ code, label }) => ({ id: code, label })),
    value: locale(),
    onChange: (code) => {
      nameRoots(code);
      for (const [type, root] of rootInputs) root.value = roots[type] ?? "";
      follow();
    },
  });
  const names = createDiv(rootRow, { cls: "hueke-root-names" });
  for (const { name, type } of builtinRoots()) {
    const field = formField(names, t(ACCOUNT_TYPES[type]));
    rootFields.set(type, field);
    const root = createEl(field.row, "input", {
      type: "text",
      cls: "hueke-form-name",
      value: roots[type] ?? "",
      placeholder: name,
      attr: { "aria-label": t(ACCOUNT_TYPES[type]), spellcheck: "false", autocapitalize: "off" },
    });
    rootInputs.set(type, root);
    root.addEventListener("input", () => {
      roots = { ...roots, [type]: root.value };
      follow();
    });
  }

  const buttons = createDiv(form, { cls: "hueke-form-buttons" });
  let busy = false;
  const follow = (): void => {
    const problems = rootProblems(roots);
    for (const [type, field] of rootFields) {
      const problem = problems.get(type);
      field.tell(problem && t(`newLedger.roots.${problem}`));
    }
    create.disabled = busy || ledgerPath(input.value) === "" || problems.size > 0;
  };
  const run = async (): Promise<void> => {
    if (create.disabled) return;
    busy = true;
    follow();
    const result = await createLedger(host, input.value, zone, roots);
    busy = false;
    follow();
    if ("problem" in result) file.tell(result.problem);
    else o.created(result.path);
  };
  const create = button(buttons, t("newLedger.create"), () => void run());
  create.classList.add("mod-cta");
  button(buttons, t("form.cancel"), o.cancel);
  input.addEventListener("input", () => {
    file.tell(undefined);
    follow();
  });
  // In the text fields; the lists have their own use of Enter.
  for (const field of [file, ...rootFields.values()])
    field.row.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.isComposing) void run();
    });
  follow();
  input.focus();
}
