// Fields the forms share: an account, or a new one, and the unit of a step.

import { t } from "../../../i18n";
import { halfWidth } from "../../../ledger/input";
import { isBelow, obligationAccounts } from "../../../ledger/navigation";
import { accountMarker } from "../../../ledger/tree";
import type { Host } from "../../host";
import { accountItems } from "../../items";
import { addText, chipField, menuChip, type ChipFieldOptions } from "../chips";
import type { PageContext } from "../context";
import { accountProblem } from "./foot";

/**
 * How a form's account is chosen, `field` being its name: a level of accounts at a time, or a new
 * one, from its own form over this one, and chosen once it is written. An obligation, which is not
 * listed, and a new one, which Core takes as declared, are taken as typed.
 */
export function accountChoice(
  c: PageContext,
  field: string,
): Omit<ChipFieldOptions, "selected" | "onChange"> {
  const { ledger } = c;
  return {
    items: accountItems(ledger),
    levels: t("account.all"),
    marker: (id) => accountMarker(ledger, id),
    read: halfWidth,
    problem: (name) => accountProblem(ledger, name),
    add: addText(field),
    single: true,
    sheet: field,
    newItem: {
      text: t("accountForm.new"),
      run: (name, take) => {
        const known =
          ledger.accounts.some((a) => a.id === name) ||
          obligationAccounts(ledger).some((o) => isBelow(name, o));
        if (known) {
          take(name);
          return;
        }
        const created = (account: string): void => {
          take(account);
          // The form was drawn again as the ledger reloaded, before it had the account.
          c.redraw();
        };
        c.popup({ kind: "accountForm", seed: { name, created } });
      },
    },
  };
}

/** The steps a rule or a billing cycle repeats by. */
const UNITS = ["day", "week", "month", "quarter", "year"] as const;
export type CycleUnit = (typeof UNITS)[number];

/** The unit of a step, after its number: `1 month`. */
export function unitChip(
  parent: HTMLElement,
  host: Host,
  value: CycleUnit,
  onChange: (unit: CycleUnit) => void,
): void {
  menuChip(parent, host, {
    choices: UNITS.map((u) => ({ value: u, title: t(`cycle.unit.${u}`) })),
    value,
    field: t("ruleForm.every"),
    always: true,
    onChange,
  });
}

/** The account a Balance pads from; left out, the ledger's own, which the dashed chip then names. */
export function padAccountChip(
  parent: HTMLElement,
  c: PageContext,
  value: string,
  onChange: (account: string) => void,
): void {
  const choice = accountChoice(c, t("options.padAccount"));
  const { padAccount } = c.ledger.settings;
  chipField(parent, {
    ...choice,
    selected: value === "" ? [] : [value],
    add: padAccount === undefined ? choice.add : `${choice.add} (${padAccount})`,
    onChange: (selected) => {
      onChange(selected[0] ?? "");
    },
  });
}
