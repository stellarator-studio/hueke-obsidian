# hueke-obsidian

Obsidian plugin for Hueke: reads plain-text `.hueke` ledgers in the vault with [hueke](../hueke) and shows them in views.

## Features

- Finds the ledgers in the vault: every `.hueke` file that no other file includes is a ledger root. The settings can limit the search to folders, or name root files directly. Ledgers reload when a `.hueke` file changes.
- Opens `.hueke` files in the editor with syntax highlighting, and underlines the ledger's diagnostics.
- Display settings: income and expense shown from the owner's side (income positive, expense negative; on by default), and negative figures with a minus sign or in parentheses. States are icons: cleared ✓, not cleared ○, planned (clock), cancelled ✕.
- Interface languages: English, Spanish, Formosan Taigi and Formosan Hakka. An "Interface language" setting chooses one; by default it follows Obsidian's language, and every language other than Spanish, Taigi and Hakka falls back to English. Ledger content and Core's diagnostic messages are shown as written. Taigi is shown in Han characters or in Tâi-lô; Hakka (Sixian) in Han characters.
- Views, each from the command palette ("Hueke: …"), showing by default the ledger of the last `.hueke` file opened. Each tab of the ledger page has its own command, which opens the page at that tab; the account and reconcile commands open the account tab's postings and reconcile modes.

| View | Shows |
| --- | --- |
| Hueke ledger | One ledger in tabs, chosen from the view's ⋯ menu or from its title; the ⋯ menu also hides the amounts and shows the catalog. The view's header names the tab after the page, as a note's names its folder (`Hueke ledger / Calendar`). A pinned header has the ledger in its corner, which opens a menu to choose another or open Hueke's settings, and what is the tab's own, such as the month or the query's subject; moving between tabs and queries goes into Obsidian's back and forward history. A transaction, and the records linked to one, open in a dialog over the page, the rest dimmed; one opened from another stacks above it, and dialogs are not part of the history. **Calendar**, shown first: a month in whole weeks (days of the months around it dimmed; choosing one moves to its month; a day with a Balance assertion has a pink dot in its corner), with the month as the pinned title, ‹ › beside it and a month picker under it; the chosen day's transactions below: those with a time of day on a timeline, and above it, apart, those written with a date only and then the day's Balance assertions, each opening its account's tab scrolled to it. The calendar is precise to the day: transactions whose time covers several days, such as a month, and events (transactions with no postings, such as a trip) are bars across their days, like a calendar's all-day events, thin lines on a narrow screen; the chosen day lists those that cover it first. An event's card has an `Event` chip, its days, its tags and, when it defines an anchor that records carry, what the transactions with it as their primary tag spent (else what the records carrying the tag spent) and how many records they all are; it opens the query on that tag. **Account**, after the calendar: with no account chosen, every account's balance as a collapsible tree, as of today or of the date the time condition gives, assets, liabilities and equity only, or every account's change in a period; an obligation account is one row and its obligations are not listed; an account opens it on the tab (its postings are described under the query below). **Overview**: the chosen period as the pinned title, between ‹ ›, which all its views follow; the title opens a menu of the period length (week, month, quarter or year). Under it, three views chosen as tabs. *Chart*: income and expense on the accounting time in every period of the ledger, as bars, with the net worth at each period's end as a line, in a chart that scrolls sideways by dragging or swiping, with lines where a year starts; clicking a period chooses it. Under it the chosen period as one table of two sides, row by row: the change of the assets beside the income, of the liabilities beside the expense, then under a rule the net worth's change beside the net, and the equity's; then income and expense by category as two donuts; when the ledger has primary tags, a switch, on by default, first gives each primary tag a share of its own, named by the record that defines it and opening the query on the tag. *Account changes*: how much each account changed in the chosen period, on the accounting time, as a tree. *Cash flow*: each asset account's net change in the chosen period, on the effective time, as a tree. **Obligations**: each entity's obligations, the one with the most recent posting first, opening to their postings, newest first; an obligation's own name is never shown, and a posting's title opens its linked records. **Linked records** (a dialog): an obligation's repayment and payment history, together with the records that tags other than plain ones link by the same ID, such as a refund with the transaction it refunds and how far it is refunded. A card has one mark for them: on an obligation, whether it is settled; else "Linked records". **Custom reports**: saved queries grouped by account, entity, tag, time period or metadata, totalled or counted, as a table or bar chart, saved in the plugin settings; a report's accounts and filters are its conditions. **Diagnostics**: every diagnostic of the ledger, by severity; the status bar's count opens it. **Query**: what happened under a set of conditions, where accounts, entities, tags (a tag also finds the transactions whose primary tag has its name) and breakdown names are conditions like any other, to combine freely, and commodities can be required together, as for exchanges; without any it does not search. The pinned title is the subject: one account's breadcrumb, which moves up and down the account tree; else the one entity, tag or breakdown name; else, with no account, the top of the breadcrumb, to choose one. It lists what it finds, without totals: an entity's declaration or the record that defines a tag, then a timeline. When that record is an event, it is the event's summary instead: its card, then the transactions whose primary tag it is and, apart, what carries the tag otherwise, each with its expense and income by commodity and how many they are, and the timeline notes the days before and after the event in orange. For a tag used as a primary tag, the income and expense of the transactions whose primary tag it is follow by category as two donuts, whatever the other conditions, with a menu to switch the commodity when they have several. Under one account, the timeline has its postings, sub-accounts included, with a running balance, and above it each day's net change as a calendar heatmap, green above zero and red below as amounts are shown (blue and orange with the color-blind setting), scrolling sideways, under one tab per commodity with its total; clicking a day scrolls the timeline to it; the Balance assertions on the account and under it stand at the end of their day, marked by a pink `balance` chip, red when it does not hold, with what Core reported on them; a pad's generated transaction is shown on its Balance's card instead of as postings of its own. A transaction's card shows its primary tag as a chip after the time. With no account, a transaction that itself names the entity and carries the tag chosen is one card with all its postings, and a posting that does so on its own is a card of its own. With a breakdown name, the timeline lists breakdown lines: when, where, quantity, unit price and total, whichever account they are in, with totals by commodity. The account tab switches to **Reconcile**, as of a date: opening, postings since the last Balance, closing, asserted amount, difference, and postings not yet cleared. **Transaction** (a dialog): one transaction in full, its title bar reading `Transaction | <kind> <description>` when it has a kind, such as Event, or a description; its primary tag is listed first among its tags; its source opens its place in the ledger file, and its accounts, tags and entities open the query on them, or, on an obligation or a tag of another scope, the linked records. The overview, obligations, custom reports and query tabs each keep their own conditions (the overview only a commodity; the reconcile mode only its date): the filter button left of the ⋯ menu opens a panel at the top of the pinned header, like a note's find bar, and applied conditions show as removable chips on its first row, left of the ledger. Accounts are chosen from a tree, and commodities, entities, tags and breakdown names from a list, those used most first, each with a search and several at once. The time is a date as of which or a period, chosen as tabs, in one field: clicking it opens a picker of years, months or days, with a dot where the ledger has transactions, while the text stays free to type; for a period, two picks make a range. Under the field, as it is typed, how many transactions the time finds, or that it cannot be read. The `.hueke` files open in source mode (a setting, on by default), so Live Preview does not draw `#tag` and `- ` lines as Markdown. Opens from Hueke's icon in the ribbon, from the header button of a root file, or from a root file's menu. |
| Hueke catalog | What the ledger has, by kind: accounts, entities, tags, commodities, metadata keys, breakdown names, files. In the right sidebar. A click on an account, entity, tag, commodity or breakdown name opens the query on it; on a phone the drawer then closes. The files are the ledger's root and the files it includes, as a tree of includes, each with how many transactions it writes; a click opens the file. A file included but not found is marked so, and opens the `include` line that names it. |

The layout follows the width of each view, so the views work on phones and in narrow sidebars. Postings and transactions open the transaction dialog; only there, and in the diagnostics, does a click open the ledger file at its line. Amounts are written rounded to two places past their commodity's precision, such as `333.33 NTD` for a third of 1,000 NTD; a posting card's cost and price are shown as written. The plugin only reads: changes are made in the ledger text.

Receivables and payables are the accounts declared with `obligation` in the ledger (see hueke's `docs/core/obligations.md`); an account only named like one is an ordinary account.

## Development

### Requirements

- Node 22.12 or later and pnpm, as for hueke. The conda environment `hueke` provides Node; corepack provides pnpm.
- hueke comes from npm as `@hueke/hueke`, at the exact version in `package.json`. To work against an unreleased hueke, check it out next to this repository (`../hueke`); see "Unreleased hueke" below.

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
| `pnpm test` | Vitest |
| `pnpm format` / `pnpm format:check` | Prettier |
| `pnpm hueke:link` / `pnpm hueke:unlink` | Switches `@hueke/hueke` to `../hueke` and back to the version from npm |
| `pnpm check` | Runs `core`, typecheck, lint, format check and tests, then fails if hueke is still linked. Run it before every commit. |

### Unreleased hueke

The plugin builds against a published hueke. When it needs something hueke has not released yet:

```sh
pnpm hueke:link     # builds ../hueke and links it in place of the npm package
pnpm dev            # core rebuilds ../hueke first while it is linked
pnpm hueke:unlink   # back to the version in package.json
```

Linking writes an override into `pnpm-workspace.yaml` and `pnpm-lock.yaml`; unlinking removes it. `pnpm check` fails while the link is there, so it is never committed. Plugin code that needs the unreleased API waits for the hueke release that has it: raise the version in `package.json` then, and commit both together.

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
