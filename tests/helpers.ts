// What the tests share: a ledger from one text, loaded through the parser; declarations most
// ledgers start with; ledger files kept in memory.

import { Hueke, parse } from "@hueke/hueke";
import type { LedgerFiles } from "../srcs/ledger/store";

export function ledger(text: string): Hueke {
  const hueke = new Hueke();
  hueke.load("main.hueke", parse("main.hueke", text));
  hueke.init("main.hueke");
  return hueke;
}

export const DECLARATIONS = `option timezone Asia/Taipei

account-root Bank asset

commodity NTD
    precision 0
commodity USD
    precision 2

account Assets:Cash
    primary NTD
account Assets:Receivable
    obligation receivable
`;

/** Ledger files kept in memory, by path. */
export function memory(files: Readonly<Record<string, string>>): LedgerFiles {
  return {
    list: () => Object.keys(files),
    read: (path) => Promise.resolve(files[path]),
  };
}
