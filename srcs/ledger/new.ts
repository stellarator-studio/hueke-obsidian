// A new ledger: the path of its root file, from what is typed and the ledger scope, and the text
// it starts with, which Core writes as it writes any other change. Draws nothing.

import {
  addRecords,
  Hueke,
  parse,
  setOption,
  type AccountType,
  type DeclarationData,
} from "@hueke/hueke";
import { applyPatches } from "./patch";
import { inScope, scopeEntries } from "./roots";
import { isLedgerPath } from "./store";

const NAME = "main.hueke";

/** Where a new ledger goes unless another path is typed: the first place the scope looks in. */
export function usualPath(scope: string): string {
  const first = scopeEntries(scope)[0];
  if (first === undefined) return NAME;
  return isLedgerPath(first) ? first : `${first}/${NAME}`;
}

/**
 * The vault path typed for a new ledger, with the extension added when it is left out; a path
 * ending in "/" is a folder. "\" separates names too, and a no-break space is a space, as the
 * platform takes them. Empty when nothing is typed.
 */
export function ledgerPath(typed: string): string {
  const parts = typed
    .normalize("NFC")
    .replace(/[\u00a0\u202f]/g, " ")
    .split(/[\\/]/)
    .map((part) => part.trim());
  const names = parts.filter((part) => part !== "");
  if (names.length === 0) return "";
  if (parts.at(-1) === "") names.push(NAME);
  const path = names.join("/");
  return isLedgerPath(path) ? path : `${path}.hueke`;
}

/** Whether a name in the path starts with ".": hidden, or a step out of the vault, as "..". */
export function isHiddenPath(path: string): boolean {
  return path.split("/").some((name) => name.startsWith("."));
}

/** The scope with a new root added, when it does not look there yet; else as it is. */
export function scopeWith(scope: string, path: string): string {
  return inScope(path, scopeEntries(scope)) ? scope : `${scope.trimEnd()}\n${path}`;
}

/** A ledger of one file with this text. */
function ledgerOf(path: string, text: string): Hueke {
  const ledger = new Hueke();
  ledger.load(path, parse(path, text));
  ledger.init(path);
  return ledger;
}

/** The account roots typed for a new ledger, by type; one left out or empty is the built-in one. */
export type RootNames = Readonly<Partial<Record<AccountType, string>>>;

/** The account roots every ledger has, in Core's order. */
export function builtinRoots(): Hueke["roots"] {
  return ledgerOf(NAME, "").roots;
}

/** Names for the account roots in one language, which need not be one of the interface's. */
interface RootLanguage {
  /** The language named in itself. */
  readonly label: string;
  /** Its code, the same as the interface language's where it is one. */
  readonly code: string;
  /** Empty for the built-in names. */
  readonly names: RootNames;
}

/** The names in Han characters, the same in Mandarin, Taigi and Hakka. */
const HAN_NAMES: RootNames = {
  asset: "資產",
  liability: "負債",
  equity: "權益",
  income: "收入",
  expense: "支出",
};

/** The languages that name the account roots. The names are written to the ledger as they are. */
export const ROOT_LANGUAGES: readonly RootLanguage[] = [
  { label: "English", code: "en", names: {} },
  {
    label: "Español",
    code: "es",
    names: {
      asset: "Activos",
      liability: "Pasivos",
      equity: "Patrimonio",
      income: "Ingresos",
      expense: "Gastos",
    },
  },
  { label: "中文", code: "zh", names: HAN_NAMES },
  { label: "台文", code: "nan", names: HAN_NAMES },
  {
    label: "Tâi-gí",
    code: "nan-Latn",
    names: {
      asset: "Tsu-sán",
      liability: "Hū-tsè",
      equity: "Khuân-ik",
      income: "Siu-ji̍p",
      expense: "Tsi-tshut",
    },
  },
  { label: "客文", code: "hak", names: HAN_NAMES },
];

/** The name typed for a type; empty for the built-in one, also when that is what is typed. */
function ownName(names: RootNames, type: AccountType, builtin: string): string {
  const typed = names[type]?.trim() ?? "";
  return typed === builtin ? "" : typed;
}

/**
 * The names with those left empty, or in another of the languages, put in this one; a name of the
 * user's own stays.
 */
export function withRootsIn(names: RootNames, language: RootLanguage): RootNames {
  const own = builtinRoots().flatMap(({ name, type }) => {
    const typed = ownName(names, type, name);
    const known = typed === "" || ROOT_LANGUAGES.some((l) => l.names[type] === typed);
    return known ? [] : [[type, typed] as const];
  });
  return { ...language.names, ...Object.fromEntries(own) };
}

/**
 * The declarations of the roots typed, leaving out those that are built in with that type, then of
 * an account at each of the five roots, to choose from and to put others under.
 */
function rootRecords(names: RootNames): DeclarationData[] {
  const roots = builtinRoots().map(({ name, type }) => ({
    type,
    name,
    typed: ownName(names, type, name),
  }));
  return [
    ...roots.flatMap(({ type, typed }) =>
      typed === "" ? [] : [declaration("account-root", [typed, type])],
    ),
    ...roots.map(({ name, typed }) => declaration("account", [typed || name])),
  ];
}

function declaration(kind: "account" | "account-root", args: readonly string[]): DeclarationData {
  return { kind, args, lines: [], postings: [] };
}

/**
 * Why each root typed cannot be used, by type: Core cannot read it, as a root or in the name of an
 * account under it, or another type has the same name, typed or built in.
 */
export function rootProblems(names: RootNames): ReadonlyMap<AccountType, "unreadable" | "taken"> {
  const problems = new Map<AccountType, "unreadable" | "taken">();
  const ledger = ledgerOf(NAME, "");
  const used = ledger.roots.map(({ name, type }) => ({
    type,
    name: names[type]?.trim() || name,
  }));
  for (const { name, type } of used) {
    if ((names[type]?.trim() ?? "") === "") continue;
    const records = [
      declaration("account-root", [name, type]),
      declaration("account", [`${name}:A`]),
    ];
    try {
      addRecords(ledger, { source: NAME, records });
    } catch {
      problems.set(type, "unreadable");
      continue;
    }
    if (used.some((other) => other.type !== type && other.name === name))
      problems.set(type, "taken");
  }
  return problems;
}

/**
 * The text of a new ledger: its time zone, which Core warns about when a ledger has none, then the
 * account roots named otherwise than the built-in ones, then the account at each root. Throws on
 * what Core refuses to write.
 */
export function newLedgerText(path: string, zone: string, names: RootNames = {}): string {
  const text = applyPatches("", "", setOption(ledgerOf(path, ""), "timezone", zone)) ?? "";
  const patch = addRecords(ledgerOf(path, text), { source: path, records: rootRecords(names) });
  return applyPatches(text, text, [patch]) ?? text;
}

/** The device's time zone. */
export function deviceZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}
