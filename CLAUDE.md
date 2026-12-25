# Hueke for Obsidian

An Obsidian plugin that reads plain-text Hueke ledgers (`.hueke` files) in the vault and shows them in views. The accounting itself is in hueke (`../hueke`); this plugin only loads, presents and navigates. The project is early; most design is not final.

## Language

- Code, identifiers, comments, commit messages, README: English.
- User-facing text goes through `t()` in `srcs/i18n/`. The interface languages are English, Spanish, Formosan Taigi and Formosan Hakka; an "Interface language" setting chooses one, by default following Obsidian's language. Every language code other than Spanish, Taigi and Hakka falls back to English, Chinese included. Obsidian has no Taigi or Hakka, so those are reached only through the setting. Taigi is written in Han characters (`nan`, "台文") or in Tâi-lô (`nan-Latn`, "Tâi-gí"); Hakka (`hak`, "客文（四縣）") only in Han characters. `nan.ts` gives every message as a `{ hani, latn }` pair that lines up syllable by syllable (`srcs/i18n/script.ts`; a test checks every pair). A new key goes into every locale file, in both scripts for Taigi. Core's diagnostic messages are always English and shown as they are.

## Relation to hueke

- The plugin calls hueke's public API (`srcs/index.ts` there) and nothing else. It never imports from hueke's `srcs/cli/` or internal paths; when it needs a rule Core has, the rule is exported from Core first.
- hueke is installed from npm as `@hueke/hueke`, in the range `package.json` gives (`~0.2.0`: any later 0.2.x) at the version `pnpm-lock.yaml` fixes, and bundled into `main.js`; `pnpm update @hueke/hueke` takes the newest in the range. Core's API for the plugin is the locked version's, not `../hueke`'s current branch.
- To try an unreleased Core, `pnpm hueke:link` links `../hueke` (and `pnpm core` then builds it); `pnpm hueke:unlink` goes back. Never commit while linked: `pnpm check` fails then. Code that needs an unreleased API is committed together with the version bump once Core releases it.
- Core's documents (`../hueke/docs/`) are the specification for what the API returns. A change the plugin needs in Core follows Core's own workflow: change Core's docs first, then its code (see `../hueke/CLAUDE.md`).
- What Core implements depends on its version; check the feature status in Core's docs at that version's tag (`0.0.1`, …) before building on a feature. Features marked `specified` or `draft` there are not available.
- The plugin writes ledger files only by applying Core's text patches, never by editing the text itself: a ledger's settings (`setOption`), a new ledger's time zone, account roots and the account at each (`setOption`, `addRecords`; `srcs/ledger/new.ts`), price records (`addPrice`), declarations of accounts, commodities, entities and metadata keys (`addRecords`), schedules and installment plans (`addRecords`, `replaceRule`; `srcs/ledger/rule-edit.ts`), and transactions and Balances (`addTransaction`, `replaceTransaction`, `removeTransaction`, `markStatus`, `setOccurrence`, `addBalance`). Undoing a write puts back the whole file as it was before, and only while the file is still as written.
- No Markdown code blocks: queries and reports in Obsidian come from the plugin's own views (product decision). Do not add a code-block processor.

## Layout

| Path | Contents |
| --- | --- |
| `srcs/ledger/` | Loading, finding roots, `store.ts` (the loaded ledgers), the files of a ledger as a tree of includes (`files.ts`), filters, formatting (`format.ts`), amounts added up by commodity (`amounts.ts`), places in files (`place.ts`), posting rows (`rows.ts`), the order of a transaction's postings and its headline amount (`sides.ts`), states (`status.ts`), the periods of schedules and installment plans (`periods.ts`, `period-list.ts`) and changing one (`rule-edit.ts`), dashboard data, the balance sheet of its treemap (`sheet.ts`), the periods charts add up by (`buckets.ts`), applying a write to the files and undoing it (`apply.ts`), reports, obligations, calendar, highlighting tokens, what a place in the text wants completed (`complete.ts`), the descriptions used before (`past.ts`), values kept per ledger (`memo.ts`), the order of names and dates in lists (`order.ts`), reading saved data (`saved.ts`). Draws nothing: no Obsidian, CodeMirror or `srcs/ui/` imports |
| `srcs/i18n/` | Interface text: `en.ts` defines the keys, each other locale gives every key; `script.ts` has Taigi's two scripts and how they line up |
| `srcs/ui/` | The views, independent of the platform: `panel.ts` (what every view shares), `items.ts` (what lists offer: accounts, commodities, entities, tags, metadata), `views/` (one file per view or tab, plus shared controls; `context.ts` has what the page gives its tabs and dialogs and asks of them; `names.ts` what periods, statements, and the types of accounts and metadata keys are called; `figures.ts` the color and sign of amounts that go up or down; the account tab and its parts in `views/account/`, the reconcile tab's in `views/reconcile/`, the query tab's parts in `views/query/`, the overview's in `views/overview/`, the forms that write records and what they share in `views/forms/`, the charts in `views/charts/`, the pickers in `views/pickers/`), `settings.ts` (the shared settings, and `SHARED_SETTINGS`, which every platform's settings page draws), `host.ts` (what the views need from the platform), `editor.ts` (the CodeMirror extension for `.hueke` files), `completion.ts` (the names listed while typing in one), `dom.ts`, `icons.ts` and `icon.ts` (Hueke's icon, from Core's `assets/hueke.svg`) |
| `srcs/obsidian/` | The Obsidian plugin: `main.ts` (commands, vault and workspace events, the host), `view.ts` (an `ItemView` around a panel), `suggest.ts` (Obsidian's popup for the names listed while typing), `write.ts` (writing ledger files, with the notice that undoes it), `agents.ts` (Core's instructions for AI agents, kept as files in the plugin's folder), `settings.ts` (the settings tab and Obsidian-only settings) |
| `assets/` | The plugin's styles: `styles/` has one file per component; `styles.css` imports them in order, and the build inlines them into `dist/styles.css`. Hueke's icon is Core's (`@hueke/hueke/assets/hueke.svg`) |
| `tests/` | Tests of `srcs/ledger/`, `srcs/i18n/`, `srcs/ui/` (what runs without a DOM) and `srcs/obsidian/agents.ts`, mirroring them; what they share (a ledger from text, common declarations, files in memory) is in `tests/helpers.ts` |
| `.work/` | Plans and notes; gitignored. `.work/spec.md` is the decided behavior; `.work/notes/` keeps the history, including the former Traditional Chinese text (`zh-tw.ts`) |

Ask before adding new top-level directories.

## Code conventions

- TypeScript strict with `exactOptionalPropertyTypes`: optional fields never take `undefined`; leave the field out.
- No Node APIs in `srcs/` (lint enforces it): the plugin also runs on Obsidian mobile. `isDesktopOnly` stays `false`.
- Only `srcs/obsidian/` uses Obsidian; everything else is meant to be shared with other platforms, such as a web page. Lint rejects `obsidian` imports outside it, and `pnpm typecheck` also compiles the shared code alone (`tsconfig.shared.json`), which rejects Obsidian's additions to `HTMLElement` (`createEl`, `empty`, `setText`, …). Shared views build elements with `srcs/ui/dom.ts`, draw icons with `icon()` from `srcs/ui/icons.ts`, and reach the platform only through `Host`.
- Presentation only: the views never compute accounting results themselves when Core has an API for it. Formatting helpers in `srcs/ledger/format.ts` follow the CLI's output (Core's `docs/cli.md`, "Output").
- Amounts are decimal strings; never compute with them as `number`. Add, multiply, negate and compare them with Core's value arithmetic (`sumValues`, `multiplyValues`, `negateValue`, `compareValues`). The only exception is chart geometry (`srcs/ui/views/charts/`); every amount shown as text goes through the presenter (`srcs/ledger/display.ts`), which rounds it to two places past its commodity's precision for display only, with whole-number arithmetic (`roundedValue` in `srcs/ledger/format.ts`); computing, comparing and drawing use the exact value, except where a mark must agree with the text, such as a difference written as `0.00` (`Presenter.rounded`). A posting card's cost and price line is shown as written.
- Tests take ledger text as input and go through Core's parser, not hand-built models.
- What a view works out from a ledger alone, such as the catalog or the tag list, is kept per ledger with `perLedger`, or per ledger and a key such as a period length with `perLedgerKey` (`srcs/ledger/memo.ts`), so redrawing does not work it out again.
- Tabs, dialogs and what they share import `views/context.ts`, never `views/page.ts`: the page knows them, not they the page. Nor does one tab or dialog import another for a small thing both need: that goes in a module of its own.
- What each device keeps for itself, the ledgers shown on it, is told apart from the other settings by `savedApart` (`srcs/ui/settings.ts`) and saved outside the plugin's `data.json`, which a sync carries to other devices.
- The ledger page is reached through a `PageLink` (`srcs/ui/host.ts`): views ask the host or the page to open one; nothing outside `srcs/ui/views/page.ts` builds the page's state.
- A value is chosen in one of three ways. From many, or where a search helps: the search list, opened by a chip (`chipField`, `settingChip`) or a button (`finder`), which is a sheet from the bottom on a touch screen. Accounts are gone through one level at a time there (`levels`), and a form can add one (`accountChoice`). From a few fixed ones: the platform's menu (`Host.showMenu`), opened by a chip (`menuChip`, `menuField`) or a button. Where any text will do: a text field with suggestions (`suggestInput`). No `<select>` or `<datalist>` in the views; only a platform's own settings page uses its dropdowns.
- Code, tests and comments contain no development IDs (milestone, decision or use-case numbers). Describe the situation instead.

## Environment

- Node and pnpm come from the conda environment `hueke` (`../hueke/environment.yml`); pnpm is provided by corepack.
- `.env` (gitignored, see `.env.example`) sets `HUEKE_PLUGIN_DIR`; `build` and `dev` copy the built files there.

## Branches

- Work happens on `feature-mvp`. Merge into `dev` with `--no-ff` only when the user says a stage is done; `main` only on the user's word.
- Commit or push only when the user asks.

## Subagents

- Reading or comparing documents (Core's `docs/`, `.work/spec.md`) uses few subagents: at most four, each covering several related documents, or none when the work fits in the main session. Do not start one per document.

## Checks

- Before committing, run `pnpm check`: it builds `../hueke` when linked, runs typecheck, lint, the source code lint of Obsidian's review (`lint:obsidian`, errors only), format check and tests, and fails while hueke is linked.
- After an implementation, before committing, a subagent reviews the diff without asking: against Core's docs for the API used, and against the conventions above. It reports findings; the main session decides on and makes the fixes.
