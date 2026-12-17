// Creating a ledger: the form, always in a dialog of its own, and what creates one.

import { t } from "../../i18n";
import {
  deviceZone,
  isHiddenPath,
  ledgerPath,
  newLedgerText,
  scopeWith,
  usualPath,
} from "../../ledger/new";
import { createDiv, createEl } from "../dom";
import type { Host } from "../host";
import { hiddenWith } from "../settings";
import { button } from "./controls";
import { formField } from "./form-foot";

/**
 * Creates a ledger at the path typed, and adds it to the ledger scope when the scope does not
 * look there. Returns its path, or why it could not be created, in words.
 */
async function createLedger(
  host: Host,
  typed: string,
): Promise<{ readonly path: string } | { readonly problem: string }> {
  const path = ledgerPath(typed);
  if (isHiddenPath(path)) return { problem: t("newLedger.hidden") };
  try {
    if ((await host.createFile(path, newLedgerText(path, deviceZone()))) === "exists")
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
    return { problem: e instanceof Error ? e.message : String(e) };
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

/** The form: the path, which starts as the usual one unless a file is there, and the buttons. */
function drawForm(
  host: Host,
  el: HTMLElement,
  o: { readonly created: (path: string) => void; readonly cancel: () => void },
): void {
  const form = createDiv(el, { cls: "hueke-form hueke-new-ledger" });
  const file = formField(form, t("newLedger.file"));
  const usual = usualPath(host.settings().scope);
  const input = createEl(file.row, "input", {
    type: "text",
    cls: "hueke-form-name",
    value: host.store.textOf(usual) === undefined ? usual : "",
    placeholder: "Finance/main.hueke",
    attr: { "aria-label": t("newLedger.file"), spellcheck: "false", autocapitalize: "off" },
  });
  createDiv(form, { cls: "hueke-form-kept", text: t("newLedger.desc", { zone: deviceZone() }) });
  const buttons = createDiv(form, { cls: "hueke-form-buttons" });
  let busy = false;
  const follow = (): void => {
    create.disabled = busy || ledgerPath(input.value) === "";
  };
  const run = async (): Promise<void> => {
    if (create.disabled) return;
    busy = true;
    follow();
    const result = await createLedger(host, input.value);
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
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.isComposing) void run();
  });
  follow();
  input.focus();
}
