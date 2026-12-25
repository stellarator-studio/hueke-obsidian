// The form of a transaction, in a dialog over the page: a new one, one to change, or a copy of
// one. It gives Core the transaction as written (a Raw record) and writes the patch Core makes
// (hueke docs/core/transactions.md, "Writing transactions"): a change starts from the
// transaction's `origin` and replaces only what the form holds, so what it does not hold stays as
// written. The form is rows of chips (chips.ts), each value as a card shows it: the description
// as a title, with the comments under it, then the time, the status with the ID, the entities, the
// tags and the metadata, and the postings. The header and each posting have fields that are seldom
// needed: those with a value are shown, and the dashed chips of the others, once asked for, in one
// row after them. Beside the postings' heading it says whether they balance. A new one can be
// written with the form staying open for the next, on the same day and paid from the same account.
// A refund is a new one that starts as the original turned, and names it by its ID, which the
// original is given in the same write when it has none.
// Over a period of a schedule or an installment plan is what its rule says (period-rule.ts), and
// under each field that says otherwise, the rule's value with the way back to it.

import {
  addTransaction,
  compareValues,
  multiplyValues,
  negateValue,
  replaceTransaction,
  serialize,
  type Hueke,
  type PostingData,
  type PriceData,
  type Transaction,
  type TransactionData,
} from "@hueke/hueke";
import { t, type MessageKey } from "../../../i18n";
import {
  editedLines,
  isBlankLine,
  lineFigure,
  linesOf,
  NO_LINE,
  turnedLine,
  type LineInput,
  type LineParts,
} from "../../../ledger/breakdown-lines";
import { today } from "../../../ledger/calendar";
import { movedDocument } from "../../../ledger/documents";
import { isFileKey, metadataKey, metadataName, misfit } from "../../../ledger/metadata";
import { transactionIndex } from "../../../ledger/memo";
import { pastDescriptions, pastFor } from "../../../ledger/past";
import {
  periodRecord,
  plannedPeriod,
  recordOf,
  rulePeriod,
  type RulePeriod,
} from "../../../ledger/periods";
import { namingPatch, refundAnchor, refundPostings, refundWord } from "../../../ledger/refunds";
import { reportCommodity } from "../../../ledger/valuation";
import {
  amountParts,
  balanceOf,
  clockNow,
  halfWidth,
  isWritableMeta,
  NO_TIME,
  readAmount,
  timeParts,
  timeText,
  turnedNumber,
  typedAmount,
  zoneNow,
  type TimeParts,
  type Weighed,
  numberText,
} from "../../../ledger/input";
import { rateText, referenceLabel, referenceText } from "../../../ledger/notes";
import { isFundingAccount } from "../../../ledger/sides";
import {
  commentText,
  editedNotes,
  isBlankMeta,
  metasOf,
  type Meta,
} from "../../../ledger/record-notes";
import {
  editedNames,
  isPlainTag,
  noWords,
  referenceOf,
  wordsIn,
  wordsOf,
  wordsRecord,
  type Names,
  type Words,
} from "../../../ledger/record-words";
import type { StatusKind } from "../../../ledger/status";
import { accountType } from "../../../ledger/tree";
import { targetFile } from "../../../ledger/write";
import { clear, createDiv, createEl } from "../../dom";
import type { FormSeed } from "../../host";
import {
  addText,
  amountChip,
  chipField,
  addChip,
  flagChip,
  lineChip,
  menuChip,
  metaChip,
  noteInput,
  rateChip,
  textChip,
  type AmountPlace,
  type FilledAmount,
  type Rate,
} from "../chips";
import {
  entityItems,
  commodityItems,
  isPlain,
  breakdownItems,
  metaItems,
  metaKeyItems,
  pastItems,
  tagNameItems,
  type PickerItem,
} from "../../items";
import { entityChip, iconButton } from "../controls";
import {
  accountProblem,
  amountProblem,
  FormFoot,
  recordProblem,
  formField,
  formHeading,
  formRow,
  problemLine,
  type Field,
} from "./foot";
import { accountChoice } from "./fields";
import type { PageContext, PopupContent } from "../context";
import { isTouch } from "../pickers/sheet";
import { ruleBlock, ruleNote, type RuleChange } from "../period-rule";
import { suggestInput } from "../pickers/suggest";
import { statusIcon } from "../status";
import { timeChip, timeField } from "./time-field";

/** A header mark: none, cleared, planned or cancelled. */
type Mark = "" | "*" | "!" | "#";
const MARKS: readonly {
  readonly value: Mark;
  readonly status: StatusKind;
  readonly key: MessageKey;
  readonly icon: string;
}[] = [
  { value: "", status: "pending", key: "status.pending", icon: "circle" },
  { value: "*", status: "cleared", key: "status.cleared", icon: "check" },
  { value: "!", status: "planned", key: "status.planned", icon: "clock" },
  { value: "#", status: "cancelled", key: "status.cancelled", icon: "ban" },
];

/** A field, or a part of a posting, and why Core cannot read what is in it, if it cannot. */
interface Check {
  readonly tell: Field["tell"];
  readonly problem: () => string | undefined;
}

/** One posting of the form: what it holds, and the posting it started from, if any. */
interface Row {
  account: string;
  /** The number as the page shows it: with its sign turned where amounts are shown so. */
  number: string;
  commodity: string;
  /** Cleared by itself, apart from the transaction's mark. */
  cleared: boolean;
  cost: Rate;
  price: Rate;
  /** Its own effective time, if any. */
  time: TimeParts;
  readonly words: Words;
  readonly meta: Meta[];
  comment: string;
  readonly lines: LineInput[];
  /** Whether the dashed chips of its fields without a value are shown. */
  open: boolean;
  /** Kept as written, apart from what the form holds and, when needed, the mark. */
  readonly origin?: PostingData;
  /** Its account and amount, while the form is drawn, and its other parts. */
  line?: Check;
  parts: Check[];
  /** Says under its line what is wrong in them. */
  tell?: Field["tell"];
  /** Under its line, what the rule of the period says instead. */
  was?: HTMLElement;
  /** Its amount, while the form is drawn. */
  amount?: AmountPlace;
  /** Draws its amount and its other parts again, while the form is drawn. */
  swapped?: () => void;
}

/**
 * Where a posting's parts are drawn: its entities and ID in its first row, its comments under its
 * line, its other parts in `box`, its breakdown lines in `lines`, and the dashed chips of those it
 * has not in `adds`.
 */
interface MorePlaces {
  readonly words: HTMLElement;
  readonly note: HTMLElement;
  readonly box: HTMLElement;
  readonly adds: HTMLElement;
  readonly lines: HTMLElement;
}

/** A posting of the form with an account, and nothing else yet but what it started from. */
function rowOf(account: string, origin?: PostingData, turned = false): Row {
  return {
    account,
    number: "",
    commodity: "",
    cleared: origin?.cleared === true,
    cost: rateOf(origin?.cost),
    price: rateOf(origin?.price),
    time: origin?.effective === undefined ? NO_TIME : timeParts(origin.effective),
    words: origin ? wordsOf(origin) : noWords(),
    meta: origin ? metasOf(origin) : [],
    comment: origin ? commentText(origin) : "",
    lines: origin ? linesOf(origin.lines, turned) : [],
    open: false,
    parts: [],
    ...(origin && { origin }),
  };
}

/** Whether a posting has nothing in it: a place to fill in, which is not written. */
function isBlankRow(row: Row): boolean {
  return (
    row.origin === undefined &&
    [
      row.account,
      row.number,
      row.cost.number,
      row.price.number,
      timeOf(row.time),
      row.comment,
      ...Object.values<string>({ ...row.words }),
      ...row.meta.flatMap((m) => [m.key, m.value]),
    ].every((v) => v === "") &&
    !row.cleared &&
    row.lines.every((l) => isBlankLine(l))
  );
}

/** How many postings a new transaction has places for: most have two. */
const NEW_POSTINGS = 2;

/** What the next transaction starts from, after one written with the form staying open. */
interface Carried {
  readonly time: TimeParts;
  /** The account it was paid from, "" for none, and which of the new one's postings it goes in. */
  readonly account: string;
  readonly at: number;
}

/** What a description chosen filled in, to tell it from what was typed since. */
interface FilledIn {
  readonly words: Partial<Words>;
  /** Unless there were some already: the postings now, as `#postingsText` has them, and before. */
  readonly postings?: { readonly text: string; readonly before: readonly Row[] };
}

export class TransactionForm implements PopupContent {
  #ready = false;
  /** The transaction changed, with its ID; none for a new one or a copy. */
  #origin: TransactionData | undefined;
  #id = "";
  #time: TimeParts = NO_TIME;
  /** The accounting time; none until asked for. */
  #accounting: TimeParts | undefined;
  #mark: Mark = "";
  #description = "";
  readonly #words: Words = noWords();
  /** The comments of the header and under it, one a line. */
  #comment = "";
  #meta: Meta[] = [];
  #rows: Row[] = [];
  /** Whether the dashed chips of the header's fields without a value are shown. */
  #open = false;
  #file = "";
  readonly #foot = new FormFoot();
  /** What the rule says, when the transaction changed is a period of one. */
  #rule: RulePeriod | undefined;
  /** Under the fields of the header, by name, what the rule says instead. */
  readonly #was = new Map<string, HTMLElement>();
  /** The header's fields, by name. */
  readonly #checks = new Map<string, Check>();
  /** Beside the postings' heading: whether they balance. */
  #balance: HTMLElement | undefined;
  #seed: FormSeed;
  /** Set once a transaction was written with the form staying open. */
  #carried: Carried | undefined;
  /** For a refund: the original as it was written then, and the ID that names it. */
  #refunded: { readonly origin: TransactionData; readonly anchor: string } | undefined;
  /** Set once a description chosen filled in the rest. */
  #filledIn: FilledIn | undefined;
  /** Set when the form starts over: the next drawing puts the cursor in the description. */
  #focus = false;

  constructor(seed: FormSeed) {
    this.#seed = seed;
  }

  title(): string {
    if (this.#seed.mode === "refund") return t("form.refund");
    if (this.#seed.mode !== "edit") return t("form.new");
    return t(this.#seed.planned === undefined ? "form.edit" : "rule.record");
  }

  heading(_c: PageContext, el: HTMLElement): void {
    formHeading(el, t("popup.transaction"), this.title());
  }

  render(c: PageContext, el: HTMLElement): void {
    if (!this.#ready && !this.#start(c)) {
      createDiv(el, { cls: "hueke-empty", text: t("transaction.none") });
      return;
    }
    const form = this.#foot.form(el);
    const mark = (): void => {
      form.classList.toggle("is-marked", this.#mark !== "");
    };
    mark();
    this.#was.clear();
    if (this.#rule) form.classList.add(`is-${this.#rule.rule.kind}`);
    const changed = this.#rule && ruleBlock(c, form, this.#id, this.#rule);
    const adds = createDiv(form, { cls: "hueke-form-row hueke-form-adds" });
    this.#drawTitle(c, form, adds);
    this.#drawTime(c, formRow(form));
    this.#noteUnder("time", form);
    this.#drawStatus(c, formRow(form), adds, mark);
    const entities = formField(formRow(form), t("transaction.entities"));
    this.#drawEntities(c, entities.row, this.#words);
    this.#check("@", entities, () => this.#wordsProblem(c, "@", this.#words.entities));
    this.#noteUnder("entities", form);
    this.#drawOthers(c, form, adds);
    // After every field of the header, though it was made first.
    form.append(adds);
    const heading = createDiv(form, { cls: "hueke-form-section" });
    createEl(heading, "h4", { text: t("transaction.postings") });
    this.#balance = createDiv(heading, {
      cls: "hueke-form-balance",
      attr: { role: "status" },
    });
    this.#drawPostings(c, createDiv(form, { cls: "hueke-form-body" }));
    this.#foot.draw(c, form, {
      ...(this.#seed.mode !== "edit" && {
        file: this.#file,
        onFile: (file: string) => {
          this.#moveTo(c, file);
        },
      }),
      hint: () => {
        const anchor = this.#refunded?.anchor;
        const named = this.#refunded?.origin.anchor !== undefined;
        return anchor === undefined ||
          named ||
          !wordsIn(this.#words.tags).includes(refundWord(anchor))
          ? ""
          : t("form.refund.names", { id: anchor });
      },
      follow: () => {
        this.#drawBalance(c);
        changed?.(this.#changes(c));
      },
      read: () => this.#read(),
      text: () => serialize(c.ledger, this.#toWrite(c)),
      unfilled: () => this.#unfilled(),
      patch: () => this.#patch(c),
      ...(this.#seed.mode !== "edit" && {
        again: () => {
          this.#again(c);
        },
      }),
    });
    if (!this.#focus || this.#foot.busy) return;
    this.#focus = false;
    form.querySelector(".hueke-form-title")?.querySelector("input")?.focus();
  }

  /**
   * Empties the form for the next transaction: only the day and the account paid from stay, and the
   * file written to. Filled in at the next drawing, from the ledger as written.
   */
  #again(c: PageContext): void {
    const at = this.#rows.findIndex((r) => isFundingAccount(c.ledger, r.account.trim()));
    this.#carried = {
      time: this.#time,
      account: this.#rows[at]?.account ?? "",
      at: Math.min(Math.max(at, 0), NEW_POSTINGS - 1),
    };
    this.#seed = { mode: "new" };
    this.#refunded = undefined;
    this.#filledIn = undefined;
    this.#ready = false;
    this.#focus = true;
    this.#accounting = undefined;
    this.#mark = "";
    this.#description = "";
    this.#written = undefined;
    Object.assign(this.#words, noWords());
    this.#comment = "";
    this.#id = "";
    this.#meta = [];
  }

  /** A place under a field of the header for what the rule says instead. */
  #noteUnder(name: string, el: HTMLElement): void {
    if (this.#rule) this.#was.set(name, createDiv(el, { cls: "hueke-form-was" }));
  }

  /**
   * What the form holds otherwise than the rule, said under each field. The day is compared without
   * the time of day, which a rule has not; the amount of a line, with its cost and price.
   */
  #changes(c: PageContext): readonly RuleChange[] {
    if (!this.#rule) return [];
    const { record, lines } = this.#rule;
    const changes: RuleChange[] = [];
    const redrawn = (back: () => void) => (): void => {
      back();
      this.#foot.changed();
      c.redraw();
    };
    const compare = (
      el: HTMLElement | undefined,
      name: string,
      was: string | undefined,
      back: () => void,
    ): void => {
      if (was !== undefined) changes.push({ name, back: redrawn(back) });
      if (el) ruleNote(el, was, redrawn(back));
    };
    const words = wordsOf(record);
    const said = record.description ?? "";
    compare(
      this.#was.get("description"),
      t("form.description"),
      this.#description === said ? undefined : said,
      () => (this.#description = said),
    );
    compare(
      this.#was.get("time"),
      t("transaction.time"),
      this.#time.date === record.effective ? undefined : record.effective,
      () => (this.#time = timeParts(record.effective)),
    );
    const listed = (sigil: string, text: string): string[] =>
      wordsIn(text).map((w) => `${sigil}${w}`);
    compare(
      this.#was.get("entities"),
      t("transaction.entities"),
      this.#words.entities === words.entities ? undefined : listed("@", words.entities).join(" "),
      () => (this.#words.entities = words.entities),
    );
    compare(
      this.#was.get("tags"),
      t("transaction.tags"),
      this.#words.primary === words.primary && this.#words.tags === words.tags
        ? undefined
        : [...listed("^", words.primary), ...listed("#", words.tags)].join(" "),
      () => {
        this.#words.primary = words.primary;
        this.#words.tags = words.tags;
      },
    );
    /** The rule's line as a row, in the place of `from` or at the end. */
    const restore = (at: PostingData, from?: Row): void => {
      const row = this.#rowFrom(c, at, at);
      this.#rows = from ? this.#rows.map((r) => (r === from ? row : r)) : [...this.#rows, row];
    };
    const left = new Set(this.#filled());
    for (const { line, amount } of lines) {
      const row = [...left].find((r) => r.account.trim() === line.account);
      if (!row) {
        changes.push({
          name: line.account,
          back: redrawn(() => {
            restore(line);
          }),
        });
        continue;
      }
      left.delete(row);
      const { cost, price } = line;
      const same = sameFigures(c.ledger, weighed(c, row), {
        ...(line.amount !== undefined && { amount: line.amount }),
        ...(cost && { cost }),
        ...(price && { price }),
      });
      const rates = [
        ...(cost ? [rateText("cost", cost.kind, cost.amount)] : []),
        ...(price ? [rateText("price", price.kind, price.amount)] : []),
      ];
      compare(
        row.was,
        t("col.amount"),
        same ? undefined : [c.show.amount(amount, line.account), ...rates].join(" "),
        () => {
          restore(line, row);
        },
      );
    }
    for (const row of left) {
      if (row.was) ruleNote(row.was, undefined, () => undefined);
      changes.push({
        name: row.account.trim(),
        back: redrawn(() => {
          this.#rows = this.#rows.filter((r) => r !== row);
        }),
      });
    }
    return changes;
  }

  /** Registers a field of the header, read while typing pauses. */
  #check(name: string, field: Field, problem: Check["problem"]): void {
    this.#checks.set(name, { tell: field.tell, problem });
  }

  /**
   * The description, as the title of what is written, and the comments right under it, always
   * there to type in; beside the title, the button that shows `adds`. A new transaction's lists the
   * descriptions written before, and one chosen fills in the rest.
   */
  #drawTitle(c: PageContext, form: HTMLElement, adds: HTMLElement): void {
    const head = createDiv(form, { cls: "hueke-form-head" });
    const title = createDiv(head, { cls: "hueke-form-title" });
    const name = t("form.description");
    let items: readonly PickerItem[] | undefined;
    const input = suggestInput(title, {
      value: this.#description,
      label: name,
      quiet: true,
      acts: true,
      items: () => (items ??= this.#seed.mode === "new" ? pastItems(c) : []),
      onInput: (text) => {
        this.#description = unquoted(text);
        this.#foot.changed();
      },
      onChoose: () => {
        this.#fillFrom(c, input.value);
        // On a phone the keyboard goes: what is left to type is elsewhere.
        this.#focus = !isTouch(form);
        this.#foot.changed();
        c.redraw();
      },
    });
    // Typed with the quotes the ledger writes it in: they are not part of it.
    input.addEventListener("change", () => {
      input.value = this.#description;
    });
    this.#noteUnder("description", head);
    const comment = noteInput(
      head,
      {
        value: this.#comment,
        field: t("form.comment"),
        onChange: (v) => {
          this.#comment = v;
          this.#foot.changed();
        },
      },
      1,
      () => {
        comment.blur();
      },
    );
    moreButton(title, adds, this.#open, (open) => {
      this.#open = open;
    });
  }

  /**
   * Fills in what a past transaction of this description has, as a copy of it would, where nothing
   * was filled in but by an earlier choice: the entities, the primary tag, the tags, and the
   * postings all together.
   */
  #fillFrom(c: PageContext, description: string): void {
    const { ledger } = c;
    const past = pastDescriptions(ledger).get(description);
    if (!past) return;
    const filled = this.#filledIn;
    const rows =
      filled?.postings?.text === this.#postingsText() ? filled.postings.before : this.#rows;
    const accounts = new Set(rows.map((r) => r.account.trim()).filter((a) => a !== ""));
    const { transaction, postings } = pastFor(ledger, past, [...accounts]);
    const { origin } = transaction;
    if (!origin) return;
    const said = wordsOf({ ...origin, tags: origin.tags.filter(isPlainTag) });
    const words: Partial<Words> = {};
    for (const kind of ["entities", "primary", "tags"] as const) {
      const now = this.#words[kind];
      if (now === "" || now === filled?.words[kind]) words[kind] = this.#words[kind] = said[kind];
    }
    // Only accounts chosen: nothing in them is lost.
    const open = rows.every((r) => isBlankRow({ ...r, account: "" }));
    if (open) {
      this.#rows = postings?.map(({ from, account }) => ({
        ...this.#copied(c, transaction, from),
        account,
      })) ?? [...rows];
      this.#nameCommodities(ledger);
    }
    this.#filledIn = {
      words,
      ...(open && { postings: { text: this.#postingsText(), before: rows } }),
    };
  }

  /** What the postings hold, to tell whether anything in them changed. */
  #postingsText(): string {
    return JSON.stringify(
      this.#rows.map((r) => [
        [r.account, r.number, r.commodity, r.cleared, r.cost, r.price, r.time],
        [r.words, r.meta, r.comment, r.lines],
      ]),
    );
  }

  /** The status, which tells `marked` once chosen, and the ID. */
  #drawStatus(c: PageContext, fields: HTMLElement, adds: HTMLElement, marked: () => void): void {
    menuChip(formField(fields, t("transaction.status")).row, c.host, {
      choices: MARKS.map((m) => ({
        value: m.value,
        title: t(m.key),
        icon: m.icon,
        lead: (el: HTMLElement) => {
          statusIcon(el, m.status);
        },
      })),
      value: this.#mark,
      field: t("transaction.status"),
      always: true,
      onChange: (mark) => {
        this.#mark = mark;
        marked();
        this.#foot.changed();
      },
    });
    const id = formField(fields, t("transaction.id"), true);
    this.#drawAnchor(id.row, slot(adds), this.#words);
    this.#check("%", id, () => this.#wordsProblem(c, "%", this.#words.anchor));
  }

  /** The tags and the metadata, each a row of its own, there only with something in it. */
  #drawOthers(c: PageContext, form: HTMLElement, adds: HTMLElement): void {
    const tags = formField(formRow(form), t("transaction.tags"), true);
    this.#drawTags(c, tags.row, this.#words, true, () => slot(adds));
    this.#check(
      "#",
      tags,
      () =>
        this.#wordsProblem(c, "^", this.#words.primary) ??
        this.#wordsProblem(c, "#", this.#words.tags),
    );
    this.#noteUnder("tags", form);
    const meta = formField(formRow(form), t("form.meta"), true);
    this.#drawMeta(c, meta.row, slot(adds), this.#meta);
    this.#check("meta", meta, () => metaProblem(c.ledger, this.#source(c.ledger), this.#meta));
  }

  /**
   * The effective time, and the accounting time once asked for. Drawn again by itself as the
   * accounting time comes or goes; `asked` when it was just asked for.
   */
  #drawTime(c: PageContext, fields: HTMLElement, asked = false): void {
    clear(fields);
    const { ledger } = c;
    const time = formField(fields, t("transaction.time"));
    this.#check("time", time, () =>
      recordProblem(
        ledger,
        `${timeText(this.#time)}${this.#filled().length === 0 ? "" : "\n    A:B  1 X\n    A:C"}`,
      ),
    );
    timeField(time.row, {
      value: this.#time,
      label: t("transaction.effective"),
      placeholder: "2026-10-12",
      ledger,
      onChange: (value) => {
        this.#time = value;
        this.#foot.changed();
      },
    });
    const setAccounting = (value: TimeParts | undefined): void => {
      this.#accounting = value;
      this.#drawTime(c, fields, value !== undefined);
      this.#foot.changed();
    };
    this.#checks.delete("accounting");
    if (this.#accounting === undefined)
      addChip(time.row, addText(t("transaction.accounting")), () => {
        setAccounting(NO_TIME);
      });
    else {
      const label = t("transaction.accounting");
      const field = formField(fields, label);
      askedTime(c, field.row, {
        value: this.#accounting,
        label,
        placeholder: "2026-11",
        open: asked,
        onChange: (value) => {
          this.#accounting = value;
          this.#foot.changed();
        },
        onRemove: () => {
          setAccounting(undefined);
        },
      });
      this.#check("accounting", field, () => {
        const text = timeOf(this.#accounting);
        return text === "" ? undefined : recordProblem(ledger, `2000-01-01=${text}`);
      });
    }
  }

  /** Metadata, each a chip, and in `adds` the chip that adds one; `asking` is the one just added. */
  #drawMeta(
    c: PageContext,
    row: HTMLElement,
    adds: HTMLElement,
    metas: Meta[],
    asking?: Meta,
  ): void {
    for (const el of [row, adds]) clear(el);
    for (const meta of metas) {
      if (meta !== asking && isBlankMeta(meta)) continue;
      const place = metaChip(row, {
        key: meta.key,
        value: meta.value,
        keys: () => metaKeyItems(c.ledger),
        values: (key) => metaItems(c, this.#source(c.ledger), key),
        name: (key) => metadataName(c.ledger, this.#source(c.ledger), key),
        listed: (key) => metadataKey(c.ledger, this.#source(c.ledger), key)?.choices !== undefined,
        onChange: (key, value) => {
          meta.key = key;
          meta.value = value;
          this.#foot.changed();
        },
      });
      if (meta === asking) place.open();
    }
    addChip(adds, addText(t("form.meta")), () => {
      const meta: Meta = { key: "", value: "" };
      metas.push(meta);
      this.#drawMeta(c, row, adds, metas, meta);
    });
  }

  /** Breakdown lines, each a chip on a line of its own, and in `adds` the chip that adds one. */
  #drawLines(
    c: PageContext,
    box: HTMLElement,
    adds: HTMLElement,
    row: Row,
    asking?: LineInput,
  ): void {
    for (const el of [box, adds]) clear(el);
    for (const line of row.lines) {
      if (line !== asking && isBlankLine(line)) continue;
      const place = lineChip(box, {
        value: line.parts,
        names: () => breakdownItems(c.ledger),
        derived: (parts) => derivedTotal(c, parts),
        onChange: (parts) => {
          line.parts = parts;
          this.#foot.changed();
        },
      });
      if (line === asking) place.open();
    }
    addChip(adds, addText(t("transaction.breakdown")), () => {
      const line: LineInput = { parts: NO_LINE };
      row.lines.push(line);
      this.#drawLines(c, box, adds, row, line);
    });
  }

  /**
   * Values written with a sigil, such as entities: chosen from a list or typed, with the sigil or
   * without.
   */
  #drawWords(
    c: PageContext,
    row: HTMLElement,
    name: string,
    value: string,
    set: (v: string) => void,
    o: {
      readonly items: readonly PickerItem[];
      readonly add: string;
      readonly sigil: string;
      /** What else it may be typed with, such as `#` for a primary tag. */
      readonly also?: string;
      readonly chip?: string;
      readonly card?: (el: HTMLElement, id: string) => void;
      readonly single?: boolean;
      readonly oneByOne?: boolean;
      readonly adds?: HTMLElement;
    },
  ): void {
    chipField(row, {
      items: o.items,
      ...(o.chip !== undefined && { chip: o.chip }),
      ...(o.card && { card: o.card }),
      sheet: name,
      read: (text) => {
        const id = halfWidth(text);
        return id.startsWith(o.sigil) || (o.also !== undefined && id.startsWith(o.also))
          ? id.slice(1)
          : id;
      },
      // As it is in a header.
      problem: (id) =>
        /\s/.test(id) ? t("form.noSpaces") : recordProblem(c.ledger, `2000-01-01 ${o.sigil}${id}`),
      selected: wordsIn(value),
      add: o.add,
      label: (id) => `${o.sigil}${id}`,
      ...(o.single && { single: true }),
      ...(o.oneByOne && { oneByOne: true }),
      ...(o.adds && { adds: o.adds }),
      onChange: (selected) => {
        set(selected.join(" "));
        this.#foot.changed();
      },
    });
  }

  #wordsProblem(c: PageContext, sigil: "%" | "@" | "^" | "#", text: string): string | undefined {
    const record = wordsRecord(sigil, text);
    return record === undefined ? undefined : recordProblem(c.ledger, record);
  }

  /** The entities, chosen one at a time: most transactions have one. */
  #drawEntities(c: PageContext, row: HTMLElement, words: Words, adds?: HTMLElement): void {
    this.#drawWords(
      c,
      row,
      t("transaction.entities"),
      words.entities,
      (v) => (words.entities = v),
      {
        items: entityItems(c.ledger),
        add: t("form.addEntity"),
        sigil: "@",
        oneByOne: true,
        ...(adds && { adds }),
        card: (el, id) => {
          const r = referenceOf(id);
          entityChip(el, { ...referenceLabel(c.ledger, r), title: referenceText(r) });
        },
      },
    );
  }

  /**
   * The tags, after the primary one where there can be one: on a transaction, not a posting. Each
   * of the two gets a place of its own for its dashed chip from `place`.
   */
  #drawTags(
    c: PageContext,
    row: HTMLElement,
    words: Words,
    primary: boolean,
    place: () => HTMLElement,
  ): void {
    // One list for both: a primary tag is a plain tag a transaction is filed under.
    if (primary)
      this.#drawWords(
        c,
        row,
        t("transaction.primaryTag"),
        words.primary,
        (v) => (words.primary = v),
        {
          items: tagNameItems(c.ledger, isPlain, true),
          add: t("form.addPrimary"),
          sigil: "^",
          also: "#",
          chip: "hueke-primary-tag",
          single: true,
          adds: place(),
        },
      );
    this.#drawWords(c, row, t("transaction.tags"), words.tags, (v) => (words.tags = v), {
      items: tagNameItems(c.ledger, isPlain),
      add: t("form.addTag"),
      sigil: "#",
      also: "^",
      adds: place(),
    });
  }

  /** The ID others name it by. */
  #drawAnchor(row: HTMLElement, adds: HTMLElement, words: Words): void {
    textChip(row, {
      adds,
      value: words.anchor,
      field: t("transaction.id"),
      sheet: true,
      label: (id) => `%${id}`,
      read: (text) => halfWidth(text).replace(/^%/, ""),
      onChange: (id) => {
        words.anchor = id;
        this.#foot.changed();
      },
    });
  }

  /**
   * The postings, each a card: its first row with its entities, ID and buttons, then its account,
   * chosen a level at a time, and its amount; then the chip that adds one. Drawn again by itself
   * as one is added or removed; `asking` is the posting whose amount is then typed.
   */
  #drawPostings(c: PageContext, body: HTMLElement, asking?: Row): void {
    clear(body);
    const account = accountChoice(c, t("page.tab.account"));
    // Once an account is chosen its amount is typed next; not by touch, where the keyboard goes
    // with the list and comes back when asked for.
    const goesOn = !isTouch(body);
    const list = createDiv(body, { cls: "hueke-form-postings" });
    for (const row of this.#rows) {
      // A posting's rows together, on the columns of the list, set apart from the next.
      const group = createDiv(list, { cls: "hueke-form-group" });
      // Its first row: its entities and ID, then the buttons for it at the end.
      const head = createDiv(group, { cls: "hueke-form-posting-head" });
      const words = createDiv(head, { cls: "hueke-form-posting-words" });
      const tools = createDiv(head, { cls: "hueke-form-tools" });
      const line = createDiv(group, { cls: "hueke-form-posting" });
      const drawAmount = (box: HTMLElement): void => {
        clear(box);
        row.amount = amountChip(box, {
          number: row.number,
          commodity: row.commodity,
          commodities: () => commodityItems(c.ledger),
          usual: this.#commodityFor(c.ledger, row),
          sheet: row.account === "" ? t("col.amount") : row.account,
          onChange: (number, commodity) => {
            row.number = number;
            row.commodity = commodity;
            this.#foot.changed();
          },
        });
      };
      chipField(line, {
        ...account,
        selected: row.account === "" ? [] : [row.account],
        fixed: true,
        cls: "hueke-form-account",
        onChange: (selected) => {
          const before = row.account;
          row.account = selected[0] ?? "";
          if (before !== "" && c.show.flips(before) !== c.show.flips(row.account)) {
            // Shown with the other sign from now on: what is written stays the same.
            row.number = turnedNumber(row.number);
            for (const line of row.lines) line.parts = turnedLine(line.parts);
            drawAmount(box);
          }
          this.#drawMore(c, { words, note, box: more, adds, lines }, row);
          this.#foot.changed();
        },
        onChosen: () => {
          if (row.number !== "") return;
          row.commodity = this.#commodityFor(c.ledger, row);
          drawAmount(box);
          this.#drawBalance(c);
          if (goesOn) row.amount?.open();
        },
      });
      const box = createDiv(line, { cls: "hueke-form-sum" });
      drawAmount(box);
      if (this.#rule) row.was = createDiv(group, { cls: "hueke-form-was" });
      // Its comments under it, as the transaction's are under its description.
      const note = createDiv(group, { cls: "hueke-form-posting-note" });
      const more = createDiv(group, { cls: "hueke-form-row hueke-form-more" });
      // Its breakdown lines on the columns of the postings: a total under the amount.
      const lines = createDiv(group, { cls: "hueke-form-lines" });
      const adds = createDiv(group, { cls: "hueke-form-row hueke-form-more hueke-form-adds" });
      moreButton(tools, adds, row.open, (open) => {
        row.open = open;
      });
      iconButton(tools, "x", t("form.removePosting"), () => {
        this.#rows = this.#rows.filter((r) => r !== row);
        this.#drawPostings(c, body);
        this.#foot.changed();
      });
      this.#drawMore(c, { words, note, box: more, adds, lines }, row);
      // A price or cost traded with the amount: both are drawn again.
      row.swapped = () => {
        drawAmount(box);
        this.#drawMore(c, { words, note, box: more, adds, lines }, row);
        this.#foot.changed();
      };
      const told = createDiv(group, { cls: "hueke-form-told" });
      row.tell = problemLine(told, told);
      row.line = {
        tell: (problem) => {
          line.classList.toggle("has-problem", problem !== undefined);
        },
        problem: () =>
          (row.account === "" && !isBlankRow(row) ? t("form.noAccount") : undefined) ??
          accountProblem(c.ledger, row.account) ??
          amountProblem(c.ledger, writtenNumber(c, row), row.commodity),
      };
      if (row === asking) row.amount?.open();
    }
    let chosen = "";
    chipField(createDiv(body, { cls: "hueke-form-row" }), {
      ...account,
      selected: [],
      onChange: (selected) => {
        chosen = selected[0] ?? "";
      },
      onChosen: () => {
        const row = rowOf(chosen);
        this.#rows.push(row);
        row.commodity = this.#commodityFor(c.ledger, row);
        this.#drawPostings(c, body, goesOn ? row : undefined);
        this.#foot.changed();
      },
    });
  }

  /**
   * What a posting has besides its account and amount: its entities and ID in its first row, its
   * comments always there to type in, the other parts of its line in the order they are written,
   * and its breakdown lines; and in `adds`, in the same order, the dashed chips of those it has
   * not.
   */
  #drawMore(c: PageContext, places: MorePlaces, row: Row): void {
    const { words, note, box, adds, lines } = places;
    for (const el of [words, note, box, adds, lines]) clear(el);
    row.parts = [];
    const { ledger } = c;
    const changed = (): void => {
      this.#foot.changed();
    };
    /** A part, its chips in the row with the others, or in a place of its own. */
    const part = (cls: string, problem: Check["problem"], within = box): HTMLElement => {
      const el = createDiv(within, { cls: `hueke-form-part ${cls}`.trim() });
      row.parts.push({
        tell: (found) => {
          el.classList.toggle("has-problem", found !== undefined);
        },
        problem,
      });
      return el;
    };
    const none = (): undefined => undefined;

    flagChip(part("hueke-form-cleared", none), {
      adds: slot(adds, "hueke-form-cleared"),
      value: row.cleared,
      text: t("status.cleared"),
      lead: (el) => {
        statusIcon(el, "cleared");
      },
      onChange: (cleared) => {
        row.cleared = cleared;
        changed();
      },
    });
    for (const what of ["cost", "price"] as const)
      rateChip(
        part("", () => rateProblem(ledger, row, what)),
        {
          what,
          adds: slot(adds),
          value: row[what],
          usual: reportCommodity(ledger, "") ?? "",
          commodities: () => commodityItems(ledger),
          onChange: (rate) => {
            row[what] = rate;
            changed();
          },
          swap: () => {
            if (swapRate(ledger, row, what)) row.swapped?.();
          },
        },
      );
    // Income and expense follow the transaction's accounting time: Core gives them no other.
    const type = accountType(ledger, row.account);
    if (timeOf(row.time) !== "" || (type !== "income" && type !== "expense"))
      timeChip(
        part("", () => {
          const time = timeOf(row.time);
          return time === ""
            ? undefined
            : recordProblem(ledger, `2000-01-01\n    A:B  1 X [${time}]\n    A:C`);
        }),
        {
          adds: slot(adds),
          value: row.time,
          label: t("transaction.effective"),
          placeholder: "2026-10-12",
          ledger,
          near: () => this.#time.date,
          onChange: (time) => {
            row.time = time;
            changed();
          },
        },
      );
    this.#drawEntities(
      c,
      part("", () => this.#wordsProblem(c, "@", row.words.entities), words),
      row.words,
      slot(adds),
    );
    this.#drawAnchor(
      part("", () => this.#anchorProblem(c, row.words.anchor), words),
      slot(adds),
      row.words,
    );
    this.#drawTags(
      c,
      part("", () => this.#wordsProblem(c, "#", row.words.tags)),
      row.words,
      false,
      () => slot(adds),
    );
    this.#drawMeta(
      c,
      part("", () => metaProblem(ledger, this.#source(ledger), row.meta)),
      slot(adds),
      row.meta,
    );
    const comment = noteInput(
      note,
      {
        value: row.comment,
        field: t("form.comment"),
        onChange: (v) => {
          row.comment = v;
          changed();
        },
      },
      1,
      () => {
        comment.blur();
      },
    );
    this.#drawLines(
      c,
      part("", () => linesProblem(c, row), lines),
      slot(adds),
      row,
    );
  }

  /** Why an ID cannot be a posting's, which has no period after it. */
  #anchorProblem(c: PageContext, anchor: string): string | undefined {
    return anchor === ""
      ? undefined
      : recordProblem(c.ledger, `2000-01-01\n    A:B  1 X %${anchor}\n    A:C`);
  }

  /** The commodity a posting starts with: its account's primary one, else that of the one above. */
  #commodityFor(ledger: Hueke, row: Row): string {
    const above = this.#rows[this.#rows.indexOf(row) - 1]?.commodity ?? "";
    return (
      ledger.accounts.find((a) => a.id === row.account)?.primaryCommodity ??
      (above === "" ? (reportCommodity(ledger, "") ?? "") : above)
    );
  }

  /** The module the transaction is written in, or will be. */
  #source(ledger: Hueke): string {
    const written =
      this.#seed.mode === "edit" ? transactionIndex(ledger).get(this.#seed.id) : undefined;
    return written?.origin ? written.source : this.#file;
  }

  /** Writes to another module, from which the documents named are found by other paths. */
  #moveTo(c: PageContext, file: string): void {
    let moved = false;
    for (const meta of [this.#meta, ...this.#rows.map((r) => r.meta)].flat()) {
      if (!isFileKey(c.ledger, this.#file, meta.key)) continue;
      const value = movedDocument(this.#file, file, meta.value, (path) => c.host.hasFile(path));
      moved ||= value !== meta.value;
      meta.value = value;
    }
    this.#file = file;
    if (moved) c.redraw();
  }

  /** The transaction the form changes or copies; of a period without one, the one planned. */
  #subject(ledger: Hueke, seed: Exclude<FormSeed, { mode: "new" }>): Transaction | undefined {
    const written = transactionIndex(ledger).get(seed.id);
    if (written || seed.mode !== "edit" || seed.planned === undefined) return written;
    return plannedPeriod(ledger, seed.id, seed.planned);
  }

  /** Fills the form from its seed; false when the transaction is no longer in the ledger. */
  #start(c: PageContext): boolean {
    const { ledger } = c;
    this.#file = targetFile(ledger, this.#carried ? this.#file : c.host.settings().transactionFile);
    if (this.#seed.mode === "new") {
      const { time, account = "", at = 0 } = this.#carried ?? { account: this.#seed.account };
      // Written without a time of day, the next is too.
      this.#time = time?.clock === "" ? time : timeNow(ledger, time?.date ?? this.#seed.day);
      this.#rows = Array.from({ length: NEW_POSTINGS }, (_, i) => rowOf(i === at ? account : ""));
      for (const row of this.#rows) row.commodity = this.#commodityFor(ledger, row);
      this.#ready = true;
      return true;
    }
    const derived = this.#subject(ledger, this.#seed);
    const origin = derived && recordOf(ledger, derived, this.#file);
    if (!derived || !origin) return false;
    if (this.#seed.mode === "edit") this.#rule = rulePeriod(ledger, derived, this.#file);
    this.#description = origin.description ?? "";
    // A copy keeps what the transaction says, not what makes it this one: its ID, or tags of other
    // scopes, such as a refund's, which name this one's records.
    this.#written =
      this.#seed.mode === "edit"
        ? origin
        : {
            ...(origin.description !== undefined && { description: origin.description }),
            refs: origin.refs,
            ...(origin.primaryTag && { primaryTag: origin.primaryTag }),
            tags: origin.tags.filter(isPlainTag),
          };
    Object.assign(this.#words, wordsOf(this.#written));
    if (this.#seed.mode === "edit") {
      this.#origin = origin;
      this.#comment = commentText(origin);
      this.#id = this.#seed.id;
      this.#time = timeParts(origin.effective);
      if (origin.accounting !== undefined) this.#accounting = timeParts(origin.accounting);
      this.#meta = metasOf(origin);
      this.#mark = origin.mark ?? "";
      this.#rows = origin.postings.map((p) => this.#rowFrom(c, p, p, commodityOf(derived, p)));
    } else {
      this.#time = timeNow(ledger);
      if (this.#seed.mode === "copy")
        this.#rows = origin.postings.map((p) => this.#copied(c, derived, p));
      else {
        const anchor = refundAnchor(ledger, derived);
        this.#refunded = { origin, anchor };
        this.#words.tags = [...wordsIn(this.#words.tags), refundWord(anchor)].join(" ");
        this.#rows = refundPostings(ledger, derived).map(({ from, amount }) => {
          const back = this.#copied(c, derived, from, amount === "turned");
          if (amount === "turned") back.number = turnedNumber(back.number);
          else if (amount === "none") back.number = "";
          else back.number = numberText(c.show.shown(amount, from.account).value, ledger);
          return back;
        });
      }
    }
    this.#nameCommodities(ledger);
    this.#ready = true;
    return true;
  }

  /** An amount left empty, once typed, is in the commodity a new posting would have. */
  #nameCommodities(ledger: Hueke): void {
    for (const row of this.#rows)
      if (row.number === "" && row.commodity === "")
        row.commodity = this.#commodityFor(ledger, row);
  }

  /** A posting of `tx` for another transaction: its account and amount, `priced` with its rates. */
  #copied(c: PageContext, tx: Transaction, p: PostingData, priced = true): Row {
    const kept: PostingData = {
      cleared: false,
      account: p.account,
      refs: [],
      tags: [],
      lines: [],
      ...(priced && p.cost && { cost: p.cost }),
      ...(priced && p.price && { price: p.price }),
    };
    return this.#rowFrom(c, p, kept, commodityOf(tx, p));
  }

  /**
   * A row of a posting's account and amount; `kept` is what else it starts with, and `commodity`
   * the one it is in, when the amount may be written with a prefix alias.
   */
  #rowFrom(c: PageContext, p: PostingData, kept: PostingData, commodity?: string): Row {
    const line = this.#rule?.lines.find((x) => x.line === p);
    const parts = amountParts(p.amount, commodity ?? line?.amount.commodity);
    const turned = c.show.flips(p.account);
    const row = {
      ...rowOf(p.account, kept, turned),
      number: turned ? turnedNumber(parts.number) : parts.number,
      commodity: parts.commodity,
    };
    // An amount left empty, once typed, is in the commodity the rule gives it.
    if (line && row.number === "") row.commodity = line.amount.commodity;
    return row;
  }

  /** What the header starts from: unchanged, it stays exactly as written. */
  #written: (Names & Pick<TransactionData, "description">) | undefined;

  /** Reads each field by itself, and says under it what is wrong; whether anything is. */
  #read(): boolean {
    let found = false;
    const tell = (check: Check): string | undefined => {
      const problem = check.problem();
      if (problem !== undefined) found = true;
      check.tell(problem);
      return problem;
    };
    for (const check of this.#checks.values()) tell(check);
    for (const row of this.#rows) {
      const problems = [...(row.line ? [row.line] : []), ...row.parts].map(tell);
      row.tell?.(problems.find((x) => x !== undefined));
    }
    return found;
  }

  /** The postings with something in them, which are those written. */
  #filled(): readonly Row[] {
    return this.#rows.filter((r) => !isBlankRow(r));
  }

  /** Whether the form holds nothing but when and how, which is no transaction to add. */
  #unfilled(): boolean {
    return (
      this.#seed.mode !== "edit" &&
      this.#filled().length === 0 &&
      [
        this.#description,
        this.#comment,
        ...Object.values<string>({ ...this.#words }),
        ...this.#meta.flatMap((m) => [m.key, m.value]),
      ].every((v) => v === "")
    );
  }

  /**
   * Says beside the postings' heading whether they balance, what is left, or why that cannot be
   * told; and shows the amount Core fills in on the posting that has none.
   */
  #drawBalance(c: PageContext): void {
    const el = this.#balance;
    if (!el) return;
    const rows = this.#filled();
    const empty = rows.filter((r) => r.number === "");
    const state =
      rows.length === 0 || empty.length > 1
        ? undefined
        : balanceOf(
            c.ledger,
            rows.map((r) => weighed(c, r)),
          );
    const { filled } = state ?? {};
    for (const row of this.#rows)
      row.amount?.fill(
        filled && row === empty[0] && rows.length > 1
          ? {
              value: c.show.value(filled, row.account),
              commodity: filled.commodity,
              negative: c.show.negative(filled, row.account),
            }
          : undefined,
      );
    const say = (): readonly [text: string, kind: string] => {
      if (empty.length > 1) return [t("form.oneEmpty"), "is-off"];
      // One alone without an amount: the next are still to come.
      if (!state || (empty.length === 1 && rows.length === 1)) return ["", ""];
      if (state.problem !== undefined) return [state.problem, "is-off"];
      if (state.left)
        return [t("form.unbalanced", { amounts: c.show.amount(state.left) }), "is-off"];
      return [t("form.balanced"), "is-balanced"];
    };
    const [text, kind] = say();
    el.className = `hueke-form-balance ${kind}`.trim();
    if (el.textContent !== text) el.textContent = text;
  }

  /** The transaction as the form holds it, as written. */
  #draft(c: PageContext): TransactionData {
    const origin = this.#origin;
    const mark = this.#mark === "" ? undefined : this.#mark;
    // A planned or cancelled transaction cannot be cleared.
    const notOccurred = mark === "!" || mark === "#";
    const lost = t("form.unreadable");
    // Unchanged, the description stays as written, even empty or with spaces at its ends.
    const from = this.#written;
    const description =
      this.#description === (from?.description ?? "")
        ? from?.description
        : this.#description.trim() || undefined;
    const postings = this.#filled().map((r): PostingData => {
      if (r.account === "") throw new Error(t("form.noAccount"));
      const o = r.origin;
      const time = timeOf(r.time);
      const { anchor, refs, tags } = editedNames(r.words, o, lost);
      const notes = editedNotes(o ?? { lines: [] }, r.meta, commentNow(r.comment, o));
      const turned = c.show.flips(r.account);
      return {
        cleared: !notOccurred && r.cleared,
        account: r.account.trim(),
        ...weighed(c, r),
        ...(time !== "" && { effective: time }),
        ...(anchor && { anchor }),
        refs,
        tags,
        ...notes,
        lines: editedLines(notes.lines, r.lines, turned),
      };
    });
    const accounting = timeOf(this.#accounting);
    const { anchor, refs, primaryTag, tags } = editedNames(this.#words, from, lost);
    return {
      kind: "transaction",
      effective: timeText(this.#time),
      ...(accounting !== "" && { accounting }),
      ...(mark !== undefined && { mark }),
      ...(anchor && { anchor }),
      ...(description !== undefined && { description }),
      refs,
      ...(primaryTag && { primaryTag }),
      tags,
      postings,
      ...editedNotes(origin ?? { lines: [] }, this.#meta, commentNow(this.#comment, origin)),
    };
  }

  /** What is written for it: of a period not cleared, only what differs from its rule. */
  #toWrite(c: PageContext): TransactionData {
    const draft = this.#draft(c);
    return this.#rule ? periodRecord(c.ledger, this.#rule, draft) : draft;
  }

  /** Core's patch for the transaction as the form holds it; Core throws when it refuses it. */
  #patch(c: PageContext) {
    const transaction = this.#toWrite(c);
    if (this.#seed.mode === "edit") {
      // After a reload the ID may name another transaction, or this one changed in its file.
      const tx = this.#subject(c.ledger, this.#seed);
      const now = tx && recordOf(c.ledger, tx, this.#file);
      if (JSON.stringify(now) !== JSON.stringify(this.#origin)) throw new Error(t("form.stale"));
      // Nothing is written yet of a period Core posted.
      if (tx && !tx.origin) return addTransaction(c.ledger, { source: this.#file, transaction });
    }
    if (this.#seed.mode === "edit")
      return replaceTransaction(c.ledger, { id: this.#id, transaction });
    const added = addTransaction(c.ledger, { source: this.#file, transaction });
    if (this.#seed.mode !== "refund" || !this.#refunded) return added;
    const { origin, anchor } = this.#refunded;
    const original = this.#subject(c.ledger, this.#seed);
    // Named by an ID it is only now given: it must still be the one the form was opened on.
    if (!original || JSON.stringify(original.origin) !== JSON.stringify(origin))
      throw new Error(t("form.stale"));
    const naming = namingPatch(c.ledger, original, anchor, transaction);
    return naming ? [naming, added] : added;
  }
}

/** The commodity a written posting is in, for an amount written with a prefix alias. */
const commodityOf = (tx: Transaction, p: PostingData): string | undefined =>
  tx.postings.find((x) => x.origin === p)?.amount.commodity;

/** A place in a row of dashed chips for those of one field, which keeps their order. */
const slot = (adds: HTMLElement, cls = ""): HTMLElement =>
  createDiv(adds, { cls: `hueke-form-slot ${cls}`.trim() });

/**
 * The button that shows `adds`, the dashed chips of the fields that are seldom needed; those with
 * a value are there without it. It is lit only while they are shown.
 */
function moreButton(
  parent: HTMLElement,
  adds: HTMLElement,
  open: boolean,
  onToggle: (open: boolean) => void,
): void {
  const mark = (shown: boolean): void => {
    adds.classList.toggle("is-open", shown);
    el.classList.toggle("is-active", shown);
    el.setAttribute("aria-expanded", String(shown));
  };
  const el = iconButton(parent, "sliders-horizontal", t("form.details"), () => {
    const shown = !adds.classList.contains("is-open");
    mark(shown);
    onToggle(shown);
  });
  mark(open);
}

/** The time now, or on a day given, as the device has it. */
const timeNow = (ledger: Hueke, day = today()): TimeParts => ({
  date: day,
  clock: clockNow(),
  zone: zoneNow(ledger.settings.timezone),
});

/** A time as written; empty for none. */
const timeOf = (time: TimeParts | undefined): string => (time ? timeText(time) : "");

/** A number as the ledger writes it, from the one the page shows and the form holds. */
const writtenNumber = (c: PageContext, row: Row): string =>
  c.show.flips(row.account) ? turnedNumber(row.number.trim()) : row.number.trim();

/** Whether two postings have the same amount, cost and price; `15000 NTD` is `15,000 NTD`. */
function sameFigures(ledger: Hueke, a: Weighed, b: Weighed): boolean {
  const read = (text: string | undefined): string => {
    if (text === undefined) return "";
    const { number, commodity } = amountParts(text, undefined);
    const amount = readAmount(ledger, number, commodity);
    return amount ? `${amount.value} ${amount.commodity}` : text;
  };
  const same = (x: string | undefined, y: string | undefined): boolean =>
    x === y || read(x) === read(y);
  return (
    same(a.amount, b.amount) &&
    a.cost?.kind === b.cost?.kind &&
    same(a.cost?.amount, b.cost?.amount) &&
    a.price?.kind === b.price?.kind &&
    same(a.price?.amount, b.price?.amount)
  );
}

/** The parts of a posting that count in a balance, as written. */
function weighed(c: PageContext, row: Row): Weighed {
  const number = writtenNumber(c, row);
  const cost = rateData(row.cost, row.origin?.cost);
  const price = rateData(row.price, row.origin?.price);
  return {
    ...(number !== "" && { amount: `${number} ${row.commodity.trim()}`.trim() }),
    ...(cost && { cost }),
    ...(price && { price }),
  };
}

/** A price or cost as the form holds it; without a number, none. */
function rateOf(rate: PriceData | undefined): Rate {
  if (!rate) return { kind: "unit", number: "", commodity: "" };
  return { kind: rate.kind, ...amountParts(rate.amount, undefined) };
}

/** A price or cost as the ledger writes it: unchanged, as it is written. */
function rateData(rate: Rate, written: PriceData | undefined): PriceData | undefined {
  if (rate.number === "") return undefined;
  if (written && JSON.stringify(rateOf(written)) === JSON.stringify(rate)) return written;
  return { kind: rate.kind, amount: `${rate.number} ${rate.commodity}`.trim() };
}

/** Why a posting's price or cost cannot be read. */
function rateProblem(ledger: Hueke, row: Row, what: "cost" | "price"): string | undefined {
  const rate = rateData(row[what], row.origin?.[what]);
  if (!rate) return undefined;
  if (row.number === "") return t("form.rate.alone");
  const text = rateText(what, rate.kind, rate.amount);
  return recordProblem(ledger, `2000-01-01\n    A:B  1 X ${text}\n    A:C`);
}

/**
 * Trades a posting's amount with its price or cost in total: `10 USD @ 32 TWD` becomes
 * `320 TWD @@ 10 USD`, the amount keeping its sign. False when either cannot be read, or when the
 * posting has both a price and a cost, which the other would then no longer fit.
 */
function swapRate(ledger: Hueke, row: Row, what: "cost" | "price"): boolean {
  const rate = row[what];
  if (row[what === "cost" ? "price" : "cost"].number !== "") return false;
  const amount = readAmount(ledger, row.number, row.commodity);
  const each = readAmount(ledger, rate.number, rate.commodity);
  if (row.number === "" || rate.number === "" || !amount || !each) return false;
  // The sign is the value's, wherever it is written, such as in `(-18000)`.
  const minus = compareValues(amount.value, "0") < 0;
  const size = minus ? negateValue(amount.value) : amount.value;
  // Typed as it is where it has no sign of its own to take away.
  const sizeText = minus ? numberText(size, ledger) : row.number;
  const total =
    rate.kind === "unit" ? numberText(multiplyValues(size, each.value), ledger) : rate.number;
  row[what] = { kind: "total", number: sizeText, commodity: row.commodity };
  row.number = minus ? `-${total}` : total;
  row.commodity = rate.commodity;
  return true;
}

/**
 * The total of a breakdown line without one, quantity × unit price, as typed: with the sign shown
 * for its account. Undefined where either is missing or cannot be read, or is an expression, whose
 * figures Core drops from a breakdown line.
 */
function derivedTotal(c: PageContext, parts: LineParts): FilledAmount | undefined {
  if (parts.total !== "" || parts.quantity === "" || parts.price === "") return undefined;
  const price = typedAmount(parts.price);
  if (price.number.includes("(")) return undefined;
  const unit = readAmount(c.ledger, price.number, price.commodity ?? "");
  // The quantity's number, without its unit, such as `3` of `3 cups`.
  const number = /^\s*(-?[\d.,'_]+)(?:\s|$)/.exec(parts.quantity)?.[1];
  if (!unit || number === undefined) return undefined;
  const quantity = readAmount(c.ledger, number, unit.commodity);
  if (!quantity) return undefined;
  const total = { value: multiplyValues(quantity.value, unit.value), commodity: unit.commodity };
  return {
    value: c.show.value(total),
    commodity: total.commodity,
    negative: c.show.negative(total),
  };
}

/** Why a posting's breakdown cannot be read, under its amount as that is. */
function linesProblem(c: PageContext, row: Row): string | undefined {
  const lines = row.lines.filter((l) => !isBlankLine(l));
  if (lines.length === 0) return undefined;
  if (lines.some((l) => l.parts.name === "")) return t("form.line.noName");
  const { amount, cost, price } = weighed(c, row);
  const turned = c.show.flips(row.account);
  const rates = [
    ...(cost ? [rateText("cost", cost.kind, cost.amount)] : []),
    ...(price ? [rateText("price", price.kind, price.amount)] : []),
  ];
  return recordProblem(
    c.ledger,
    [
      "2000-01-01",
      // Without an amount, the other posting has one.
      amount === undefined ? "    A:B" : `    A:B  ${[amount, ...rates].join(" ")}`,
      ...lines.map((l) => `      - ${l.parts.name}  ${lineFigure(l.parts, turned)}`.trimEnd()),
      amount === undefined ? "    A:C  1 X" : "    A:C",
    ].join("\n"),
  );
}

/** Why metadata written in the module at `source` cannot be read, or does not fit its key's type. */
function metaProblem(ledger: Hueke, source: string, metas: readonly Meta[]): string | undefined {
  const written = metas.filter((m) => !isBlankMeta(m));
  if (written.some((m) => !isWritableMeta(ledger, m.key, m.value))) return t("form.meta.badKey");
  for (const { key, value } of written) {
    const type = misfit(ledger, source, key, value)?.type;
    if (type !== undefined)
      return t(`form.meta.misfit.${type}`, { name: metadataName(ledger, source, key) });
  }
  return undefined;
}

/** Comments as the form holds them; none when they are unchanged, and stay as written. */
const commentNow = (
  text: string,
  written: TransactionData | PostingData | undefined,
): string | undefined => (written && commentText(written) === text ? undefined : text);

interface AskedTimeOptions {
  readonly value: TimeParts;
  readonly label: string;
  readonly placeholder: string;
  /** Whether it was just asked for, and its date is picked at once. */
  readonly open: boolean;
  onChange(value: TimeParts): void;
  readonly onRemove: () => void;
}

/** A time that is there only once asked for, with the × that takes it away. */
function askedTime(c: PageContext, row: HTMLElement, o: AskedTimeOptions): void {
  let now = o.value;
  timeField(row, {
    value: o.value,
    label: o.label,
    placeholder: o.placeholder,
    ledger: c.ledger,
    open: o.open,
    onChange: (value) => {
      now = value;
      o.onChange(value);
    },
    // A sheet closed without a time: it was not wanted after all.
    onClose: () => {
      if (row.isConnected && isTouch(row) && timeText(now) === "") o.onRemove();
    },
  });
  iconButton(row, "x", t("filter.remove"), o.onRemove);
}

/** A description as typed, with the quotes the ledger writes it in or without. */
function unquoted(text: string): string {
  const typed = text.trim();
  // Only where the quotes are one pair: `"Hi" and "bye"` is all description.
  const inside = /^"((?:[^"\\]|\\.)*)"$/.exec(typed)?.[1];
  return inside === undefined ? typed : inside.replace(/\\(.)/g, "$1");
}
