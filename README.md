# hueke-obsidian

Obsidian plugin for [Hueke](https://github.com/stellarator-studio/hueke), double-entry bookkeeping in plain text: reads the `.hueke` ledgers in the vault and shows them in views.

> [!WARNING]
> Hueke for Obsidian is in alpha. Views, settings and behavior may change from one version to the next, and the interface text has not been proofread in any language, English included.

## Installation

In Obsidian, search for "Hueke" under Settings → Community plugins → Browse, install it and enable it. To install it by hand instead, download `main.js`, `manifest.json` and `styles.css` from the [latest release](https://github.com/stellarator-studio/hueke-obsidian/releases/latest) into `.obsidian/plugins/hueke/` in the vault, then enable "Hueke" under Settings → Community plugins.

The plugin works on desktop and mobile.

## Features

### Ledgers

- Finds the ledgers in the vault: every `.hueke` file that no other file includes is a ledger root. The settings can limit the search to folders, or name root files directly. Ledgers reload when a `.hueke` file changes.
- With no ledger in the vault, the ledger page has a button that creates one: a `.hueke` file with a time zone, at first the device's, and names for the account roots, such as `資產` for `Assets`. The names are filled in in the interface language, or in another chosen for them alone; a root left empty keeps its built-in name. Each of the five roots is declared as an account too. Obsidian's new tab, the ledger page's settings menu and the plugin's settings create one too.
- The ledger page's settings menu lists the three ledgers used last. "Manage ledgers" there opens the page that lists them all, the one shown until a ledger is chosen, each with a switch that hides it from the menu; the hidden ones are folded together. A hidden ledger's files are left as they are, and it still opens.
- Group ledgers (Hueke's [`docs/core/group-ledgers.md`](https://github.com/stellarator-studio/hueke/blob/0.2.0/docs/core/group-ledgers.md)): a group ledger that a shared account refers to belongs to that ledger; one that nothing refers to is a ledger of its own.
- Receivables and payables are the accounts declared with `obligation` in the ledger (Hueke's [`docs/core/obligations.md`](https://github.com/stellarator-studio/hueke/blob/0.2.0/docs/core/obligations.md)); an account only named like one is an ordinary account.

### Editor

- Opens `.hueke` files in the editor with syntax highlighting, and underlines the ledger's diagnostics.
- Lists the ledger's names while one is typed: accounts, commodities, entities after `@`, tags after `#` and `^`, and metadata keys and values after `;;`, those used most first.
- The files open in their reading view (a setting: reading view, source mode, or Obsidian's default). Editing is in source mode, except with Obsidian's default, so Live Preview does not draw `#tag` and `- ` lines as Markdown.
- A file's reading view lists the file itself, apart from the ledger page: the file's place in its ledger (which file includes it, what it includes), the ledger settings (the root file lists every setting in effect, written or by default), and every directive in written order, one line each, filtered by kind. A line opens its text, colored as in the editor, with its diagnostics; Balance assertions show whether they hold, and a transaction, account or commodity opens its dialog. On a phone the file's name is its title, as a note's is.

### Display

- Income and expense shown from the owner's side (income positive, expense negative; on by default), and negative figures with a minus sign or in parentheses.
- States are icons: cleared ✓, not cleared ○, planned (clock), cancelled ✕. A card has one only when planned or cancelled; cleared or not is told where one reconciles and in the transaction's dialog.
- A transaction that is a period of a schedule or an installment plan has a chip, `Recurring` or `Installment`, dashed while Hueke posts it by itself and nothing is written for it.
- A transaction's card has its plain tags as chips; a posting's card also the other side of its transaction, such as `→ Expenses:Food`.
- Amounts are written rounded to two places past their commodity's precision, such as `333.33 NTD` for a third of 1,000 NTD, and through the commodity's format when it has one; a posting card's cost and price are shown as written.
- A transaction card's amount is the money that came in or went out to make it, read from the assets and liabilities: a purchase in JPY paid by a card in TWD is the TWD that left the card. A move between one's own funds shows how much moved, and an exchange what came in, with what was given small above it.
- Money coming in and going out, and a posting raising or lowering its account, are in the heatmap's colors: green with a plus sign and red, or blue and orange with the color-blind setting.
- A time written in another zone than the ledger's shows that zone as a chip with its city, such as `Tokyo`, before the time.
- A date on a timeline opens the calendar on that day.
- An account is shown by its display name, when it has one, at its level in the lists of accounts, the catalog, the account path, the account trees and the overview's charts; the lists have the name the ledger writes beside it, and a search finds either. Cards, chips and transactions keep the full account name.
- A value chosen from many, such as an account or a time zone, opens a list with a search: in place or under its button, and on a touch screen from the bottom, with the search above the keyboard.
- The layout follows the width of each view, so the views work on phones and in narrow sidebars.

### Languages

English, Spanish, Formosan Taigi and Formosan Hakka. An "Interface language" setting chooses one; by default it follows Obsidian's language, and every language other than Spanish, Taigi and Hakka falls back to English. Ledger content and Core's diagnostic messages are shown as written. Taigi is shown in Han characters or in Tâi-lô; Hakka (Sixian) in Han characters. None of the interface languages has been proofread yet.

### Writing to the ledger

The plugin writes ledger files only through Hueke's text patches. What it can write:

- **Transactions**: a new one, from the calendar's ＋ (not on a phone), the ledger page's ⋯ menu or the command "New transaction"; and changing, copying, refunding, marking cleared, planning, cancelling or removing one, from its dialog. In the form, a posting's price or cost can be swapped with its amount, as `3900.6 NTD @@ 18,000 JPY` for `18,000 JPY @ 0.2167 NTD`. In a new one, the description lists those written before; choosing one fills in the entities, tags, accounts and amounts of its last transaction, where nothing was filled in yet. The form previews the text it will write; "Write and add another" keeps it open for the next one, on the same day and paid from the same account. A refund starts as the original turned, or what is left of it to refund, and names it by its ID, which the original is given in the same write when it has none. A planned transaction can be said to have occurred from the Calendar tab. A transaction changed is written again in Hueke's standard form, with its comments, metadata and breakdown kept in their places.
- **Balance assertions** and **cleared marks**: from the Reconcile tab, where every posting of a period can also be marked at once. What is left of an obligation can be written off from its linked records, as a Balance of zero whose pad moves it to another account.
- **Schedules** and **installment plans**: a new one, or a change to one, from the Planning tab. A change is from the next period on, unless another period or all of them are chosen. Other amounts of a schedule from a period on end it before that period and begin another schedule; what is written of a period stays with it.
- **Periods** of a schedule or an installment plan: one Hueke posted by itself can be edited, marked cleared, planned or cancelled like a written transaction, and one overdue or next can be recorded. The form shows what the schedule or plan says and what differs from it. While the period is not cleared, only what differs is written, and the rest follows the schedule or plan; cleared, it is written in full.
- **Documents**: a transaction or a posting names a file kept with it, such as a receipt, by the metadata `document`, whose values are the vault's files, those changed last first. It is written as a path from the ledger file's folder.
- **Declared metadata**: a key the root file declares with `metadata <key>` is shown by its display name, and its type decides what its values are chosen from: the vault's files for `file`, its choices for `choice`. A `file` or `url` opens where metadata is shown, and the form says when a value does not fit its type.
- **Accounts**: a new one, with an opening balance or a billing cycle if wanted, from the ledger page's ⋯ menu, or where a form chooses an account. The account it goes under is chosen first, one level at a time, then its name typed.
- **Commodities**, **entities** and **metadata keys**: a declaration, from the first row of the catalog's list, or from where one, or an account, is said to have none.
- **Ledger settings** and **prices**: from their dialogs.

Before it writes a transaction, a Balance assertion, a declaration, a schedule or an installment plan, the plugin loads the ledger with the change in memory and lists the problems the change would add, if any; it then writes only when asked again. A ledger setting or a price is written at once. The notice after writing, whatever was written, has an Undo button, which puts the file back as long as it has not changed since. Other transactions that Hueke generates, such as a pad's, are changed at their source. Everything else is changed in the ledger text.

A setting names the file new transactions and Balance assertions go to; without one they go to the ledger's root. A recorded period goes there too; schedules and installment plans themselves always go to the root.

### Instructions for AI agents

When it loads, the plugin keeps Hueke's instructions for AI agents in its own folder, at `.obsidian/plugins/hueke/.agents/hueke/AGENTS.md` (with the vault's configuration folder, if it is not `.obsidian`). They teach an agent to read ledgers with the `hueke` command and to write them as text. To use them, point the agent at that file, such as from an `AGENTS.md` at the root of the vault.

The files follow the plugin's version: changes made to them are undone, and other files put in `.agents/hueke/` are removed, the next time the plugin loads. Instructions of your own belong elsewhere.

## Views

Each view opens from the command palette, as "Hueke: Open ledger", "Hueke: Open catalog" and one command per tab. The ledger page opens on the ledger opened last; until one is, it lists the ledgers to choose from. The catalog shows the page's ledger, or else that of the last `.hueke` file opened.

### Hueke ledger

One ledger in tabs. It opens from Hueke's icon in the ribbon, from the header button of a root file, or from a root file's menu, and each tab has its own command, which opens the page at that tab.

The tabs follow the day's work: write what happened on the **Calendar**, **Reconcile** it with the bank, look back in the **Overview**, and look ahead in **Planning**; then those to look things up: **Account** and **Query**. The diagnostics open from the status bar, the settings menu or their command.

- The ledger is chosen from the settings menu, which the page's name in the view's title opens, or in "Manage ledgers"; that menu also has the ledger's settings and Hueke's. The ⋯ menu shows the catalog, and the eye button in the header hides the amounts; on a phone that is in the ⋯ menu too, and the command "New transaction" can be put on Obsidian's navigation bar.
- The view's header names the tab after the page, as a note's names its folder (`Hueke ledger / Calendar`).
- A pinned header has the conditions set, and what is the tab's own, such as the month or the query's subject.
- Moving between tabs and queries goes into Obsidian's back and forward history.
- Transactions and the other records open in dialogs over the page, the rest dimmed; one opened from another stacks above it, and dialogs are not part of the history. Postings and transactions open the transaction dialog; only there, and in the diagnostics, does a click open the ledger file at its line.

#### Calendar

Shown first. A month in whole weeks, with the month as the pinned title, ‹ › beside it and a month picker under it. A button under it folds it to the chosen day's week, which ‹ › then move by.

- **To do**, under the month, when there is any: one line with how many wait and how many of them are overdue, which opens the list. In it are planned transactions whose day has passed or comes within a week, each with a button that says it occurred; periods of schedules and installment plans due by then with nothing written, with a button to record those that do not post by themselves; and statements not settled that are due by then. What is overdue comes first.
- Planned transactions are drawn faint among the others, and so are the periods of schedules and installment plans with nothing written yet; one overdue is red. On the chosen day such a period is a card like the others, with a button to record it unless it posts by itself.
- Days of the months around are dimmed; choosing one moves to its month. A day with a Balance assertion has a pink dot in its corner.
- The chosen day's transactions are listed below: those with a time of day on a timeline, and above it, apart, those written with a date only and then the day's Balance assertions, each opening its account's Balance records scrolled to it.
- The calendar is precise to the day: transactions whose time covers several days, such as a month, and events (transactions with no postings, such as a trip) are bars across their days, like a calendar's all-day events, thin lines on a narrow screen. The chosen day lists those that cover it first.
- An event's card has an `Event` chip, its days, its tags and, when it defines an anchor that records carry, what the transactions with it as their primary tag spent (else what the records carrying the tag spent) and how many records they all are; it opens the query on that tag.

#### Account

- With no account chosen: every account's balance as a collapsible tree, as of today or of the date the time condition gives, assets, liabilities and equity only. An obligation account is one row and its obligations are not listed.
- With one account: its postings, sub-accounts included, with a running balance. Above them, each day's net change as a calendar heatmap, green above zero and red below as amounts are shown (blue and orange with the color-blind setting), scrolling sideways, under one tab per commodity with its total; clicking a day scrolls the timeline to it.
- The Balance assertions on the account and under it stand at the end of their day, marked by a pink `balance` chip, red when it does not hold, with what Core reported on them. A pad's generated transaction is shown on its Balance's card instead of as postings of its own.
- A button opens the account's reconciliation, and a settings button the account dialog: its declaration, type, anchor, obligation, pad account, main commodity, metadata and diagnostics, read only.

#### Reconcile

With no account chosen, three views as tabs, **Accounts**, **Obligations** and **Balance records**, as of the same date, today unless another is chosen.

- **Accounts**: the asset and liability accounts, as of a date, in three groups: those with something left to do, such as postings not cleared or a Balance that does not hold; those reconciled; and those never reconciled. Each has its balance in the books.
- With one account, as of a date: type the bank's balance to see how far the books are from it; mark postings cleared, add a missing transaction, and write the balance as an assertion. Below are the opening, the postings of the period and the closing, and apart, the earlier postings not yet cleared. The period is a calendar month, up to the date; ‹ › and a menu move between months, and the date with them, so the next account opens on the same month. An account with a billing cycle is reconciled a statement at a time instead, with what is paid of it and what is left.
- **Obligations**: each entity with the total left of its obligations, the one with the most recent posting first, opening to them, one a row: when it began and what about, as its first transaction says, whether it is settled, and what is left. An obligation's own name is never shown; a row opens its linked records, with its payments.
- **Balance records**: the accounts with a Balance assertion that has a problem, the latest first, each with how many do and the last one's difference; those whose assertions all hold are folded under them. An account opens all its Balance assertions on a timeline.

#### Overview

The chosen period as the pinned title, between ‹ ›, which all its views but the custom reports follow; the title opens a menu of the period length (week, month, quarter or year). Under it, three views chosen as tabs, the first two with how many accounts are left to reconcile by the period's end on top:

- **Chart**: income and expense on the accounting time in every period of the ledger, as bars, with the net worth at each period's end as a line, in a chart that scrolls sideways by dragging or swiping, with lines where a year starts; clicking a period chooses it. Under it, the chosen period as one table of two sides, row by row: the change of the assets beside the income, of the liabilities beside the expense, then under a rule the net worth's change beside the net, and the equity's. Then income and expense by category as two donuts; when the ledger has primary tags, a switch, on by default, first gives each primary tag a share of its own, named by the record that defines it and opening the query on the tag.
- **Account changes**, as a tree, of either **All accounts**, how much each changed in the chosen period, on the accounting time; or the **Cash flow**, each asset account's net change in it, on the effective time.
- **Custom**: saved queries grouped by account, entity, tag, time period or metadata, totalled or counted, as a table or bar chart, saved in the plugin settings. A report's accounts and filters are its conditions.

#### Planning

What is estimated or still to come, as of today, in two views chosen as tabs: the holdings, and the schedules and installment plans (**Recurring & installments**).

**Holdings**: every commodity in the asset accounts but the one they are valued in, stocks and foreign cash alike.

- Two cards have the market value in all, and the unrealized gain with its rate and the cost. Each commodity has its value, quantity, unit price and gain, the largest value first. It is valued in the report commodity, or in another chosen from the menu.
- What cannot be converted, or whose cost the ledger does not tell, says so, and is listed as left out of the totals. The fallback prices and the reference rates give a value now, never a cost.
- A click on a commodity opens a field to try out another unit price, which counts at once in the totals and in what is converted through that commodity. It is never saved.

**Recurring & installments**: the schedules, then the installment plans, each with how it repeats, its next period or how many are overdue, and for a plan how many of its periods have happened. A button adds one, and a click opens one:

- What it says: how it repeats, from when until when, its accounts and amounts, whether it posts by itself or waits to be recorded, and the periods it skips or changes. A plan also has its principal, interest and fee, and what is repaid and left. The pencil in the header changes it.
- Its periods, the latest first, each with its number, day, state and amount, and what it has otherwise than the schedule or plan says. One with a transaction opens it; one overdue or next without a transaction has a button to record it.

Hueke posts the periods up to today in the ledger's time zone; the ledger loads again when the day changes.

#### Query

What happened under a set of conditions. Accounts, entities, tags (a tag also finds the transactions whose primary tag has its name) and breakdown names are conditions like any other, to combine freely, and commodities can be required together, as for exchanges; without any condition it does not search. A status is a condition too: not cleared, cleared, planned or cancelled.

- The pinned title is the subject: one account's breadcrumb, which moves up and down the account tree; else the one entity, tag or breakdown name; else, with no account, the top of the breadcrumb, to choose one.
- It lists what it finds, without totals: an entity's declaration or the record that defines a tag, then a timeline.
- When that record is an event, it is the event's summary instead: its card, then the transactions whose primary tag it is and, apart, what carries the tag otherwise, each with its expense and income by commodity and how many they are; the timeline notes the days before and after the event in orange.
- For a tag used as a primary tag, the income and expense of the transactions whose primary tag it is follow by category, whatever the other conditions: tabs choose income or expense, with a donut for each commodity.
- A transaction's card shows its primary tag as a chip after the time. With no account, a transaction that itself names the entity and carries the tag chosen is one card with all its postings, and a posting that does so on its own is a card of its own.
- With a breakdown name, the timeline lists breakdown lines: when, where, quantity, unit price and total, whichever account they are in, with totals by commodity.
- A group ledger's `shared:<name>` is a tag like a plain one.

#### Diagnostics

Every diagnostic of the ledger, by severity; the status bar's count opens it.

#### Conditions

The custom reports, the obligations, and the account and query tabs each keep their own conditions.

- The filter button left of the ⋯ menu opens a panel at the top of the pinned header, like a note's find bar, and applied conditions show as removable chips on its first row.
- Accounts are chosen one level at a time: pressing one with accounts under it opens its level, where it comes first, and the search looks only under the level open. Commodities, entities, tags and breakdown names are chosen from a list, those used most first, with a search. Several can be chosen at once.
- The time is a date as of which or a period, chosen as tabs, in one field. Clicking it opens a picker of years, months or days, where those without transactions are faint, while the text stays free to type; for a period, two picks make a range. Under the field, as it is typed, how many transactions the time finds, or that it cannot be read.

#### Dialogs

- **Transaction**: one transaction in full, laid out as the form that writes one, with only the fields that have something in them: its description, after its kind, such as Event, and its comments come first, where the form has them, and the title bar reads `Transaction` alone. A breakdown lists each item with its total; the full table, with quantities and unit prices, is under Details. Its primary tag is listed first among its tags; its source opens its place in the ledger file, a `document` in the metadata opens the file or web address it names, wherever metadata is shown, and its accounts, tags and entities open the query on them, or, on an obligation or a tag of another scope, the linked records.
- **Linked records**: an obligation's repayment and payment history, together with the records that tags other than plain ones link by the same ID, such as a refund with the transaction it refunds and how far it is refunded. A card has one mark for them: on an obligation, whether it is settled; else "Linked records".
- **Ledger settings**: the ledger's options (time zone, pad account, first day of the week, strict mode, merged income and expense, number format), each written into the root file as it is changed.
- **Metadata**: a metadata key's declaration, type, choices and metadata, read only, and the values the ledger writes for it, each with how many times and whether it does not fit the type. A key without a declaration can be given one there, and a new one from the catalog.
- **Commodity**: a commodity's declaration, parent and children, precision, format with an example, aliases, metadata, transactions and diagnostics, read only; then how much is held, what it cost and what its sales gained, its price now, which can be written to the ledger, tried out, or given a fallback for when the ledger tells none, and its trades and past prices as one list, the newest first.

A transaction converted from a group ledger has a "Shared" chip on its shared account. An actual payment and the converted transaction it pays are one card at the payment's time, with the postings of both, and one posting on the shared account, with no "Linked records" mark between them; the transaction dialog adds the payment's time and source.

### Hueke catalog

What the ledger has, by kind: accounts, entities, tags, commodities, metadata keys, breakdown names, files, and a search of the files' text. In the right sidebar. On phones and tablets, from Obsidian 1.16 on, the kinds and the search are in the ⋯ menu at the bottom of the sidebar.

- A click on an account, entity, tag or breakdown name opens the query on it, and on a commodity its dialog, with its settings, how much is held and what it cost, its trades with what each sale gained, and its prices; on a metadata key, its dialog, with its declaration, its type and the values written for it. On a phone the drawer then closes.
- A search goes by the names an entry has, such as a commodity's code, display name and aliases.
- The files are the ledger's root and the files it includes, as a tree of includes, each with how many transactions it writes; a click opens the file. A file included but not found is marked so, and opens the `include` line that names it.
- The group ledgers the root's shared accounts refer to stand under the root at their accounts, marked as group ledgers; one not found opens its account.
- Obsidian's search does not look into `.hueke` files. The catalog's text search does: it finds the lines of the ledger's files that have the search in them, by file, and a click opens the file at the line. A search of another kind offers to search the text instead, and "Hueke: Search ledger text" opens it.

## Development

### Requirements

- Node 22.12 or later and pnpm, as for hueke. The conda environment `hueke` provides Node; corepack provides pnpm.
- hueke comes from npm as `@hueke/hueke`, at the version `pnpm-lock.yaml` fixes within the range in `package.json`; `pnpm update @hueke/hueke` takes the newest in the range. To work against an unreleased hueke, check out [hueke](https://github.com/stellarator-studio/hueke) next to this repository (`../hueke`); see "Unreleased hueke" below.

### Setup

```sh
conda activate hueke
pnpm install --frozen-lockfile
pnpm build
```

### Scripts

| Script | What it does |
| --- | --- |
| `pnpm core` | Builds `../hueke` when it is linked; does nothing otherwise |
| `pnpm build` | Runs `core`, typechecks, and bundles the plugin into `dist/` (`main.js`, `manifest.json`, `styles.css`) |
| `pnpm dev` | Runs `core` once, then rebuilds the plugin on every change |
| `pnpm typecheck` | `tsc`, then the shared code alone without Obsidian's types (`tsconfig.shared.json`) |
| `pnpm lint` | ESLint |
| `pnpm lint:obsidian` | The source code part of Obsidian's review of community plugins, without its lint of the styles (`eslint.review.config.js`). What is an error in the review, which keeps a release from being installed from Obsidian, is one here |
| `pnpm test` | Vitest |
| `pnpm format` / `pnpm format:check` | Prettier |
| `pnpm hueke:link` / `pnpm hueke:unlink` | Switches `@hueke/hueke` to `../hueke` and back to the version from npm |
| `pnpm check` | Runs `core`, typecheck, lint, the errors of `lint:obsidian`, format check and tests, then fails if hueke is still linked. Run it before every commit. |

### Unreleased hueke

The plugin builds against a published hueke. When it needs something hueke has not released yet:

```sh
pnpm hueke:link     # builds ../hueke and links it in place of the npm package
pnpm dev            # core rebuilds ../hueke first while it is linked
pnpm hueke:unlink   # back to the version in package.json
```

Linking writes an override into `pnpm-workspace.yaml` and `pnpm-lock.yaml`; unlinking removes it. `pnpm check` fails while the link is there, so it is never committed. Plugin code that needs the unreleased API waits for the hueke release that has it: raise the range in `package.json` then, so that it starts at that release, and commit both together.

### Installing into a vault

Put the plugin folder of a test vault in `.env` (gitignored), and `build` and `dev` copy the built files there:

```sh
cp .env.example .env   # then edit HUEKE_PLUGIN_DIR in .env
pnpm dev
```

`HUEKE_PLUGIN_DIR` can also be set for one run, which takes precedence over `.env`: `HUEKE_PLUGIN_DIR=/path/to/vault/.obsidian/plugins/hueke pnpm build`.

Then enable "Hueke" under Community plugins. It finds the ledgers in the whole vault; the "Ledger scope" setting limits the search. When Obsidian runs on Windows and the repository is in WSL, copy rather than symlink.

### Layout

| Path | Contents |
| --- | --- |
| `srcs/ledger/` | Loading, finding roots, the loaded ledgers, filters, formatting, dashboard data, reports, calendar and highlighting tokens; draws nothing, tested on its own |
| `srcs/i18n/` | Interface text, one file per locale |
| `srcs/ui/` | The views and the editor extension, without Obsidian; a platform supplies a `Host` and an icon drawer |
| `srcs/obsidian/` | The Obsidian plugin: commands, vault and workspace events, settings tab, and an `ItemView` around each view |
| `assets/` | `styles/`, one file per component; `styles.css` imports them in order, and the build inlines them into `dist/styles.css` |
| `tests/` | Tests of `srcs/ledger/`, `srcs/i18n/` and the parts of `srcs/ui/` that run without a DOM, with ledger text through the parser |

## Privacy

The plugin works offline: it uses no network and sends no data, and it reads and writes only files in the vault.

## License

MIT; see [LICENSE](LICENSE). The released `main.js` includes [hueke](https://github.com/stellarator-studio/hueke) (MIT), [antlr4ng](https://www.npmjs.com/package/antlr4ng) (BSD-3-Clause), and [temporal-polyfill](https://www.npmjs.com/package/temporal-polyfill) with temporal-utils (MIT); their licenses are at its end.
