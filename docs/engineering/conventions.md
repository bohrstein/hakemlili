# Conventions

## Package boundaries

Dependencies point one way. A package may import only from packages to its right.

```
apps/web, apps/share  ->  forms  ->  ui  ->  core
                      ->  db     ->  core
                      ->  connectors (server only)  ->  core
```

| Package | May contain | Must not contain |
|---|---|---|
| `core` | Pure functions, types, zod schemas | React, Next, network, file system, `Date.now()` or randomness without an injected source |
| `ui` | Tokens, base components | Data fetching, product logic |
| `forms` | The desk and its parts | Supabase calls (data arrives through props and callbacks) |
| `db` | Migrations, typed RPC wrappers, test harness | UI |
| `connectors` | Cloud SDK calls, signing | Anything importable from client code (`server-only` guard) |
| `apps/*` | Routes, pages, wiring | Business rules that belong in `core` or in SQL |
| `tools/*` | Scripts a person runs on their machine: converters and reports over files they exported | Anything an app or package imports; UI; a cloud SDK; any connection to an old system |
| `tools/cli` | `hakemli`, the command line: our API over HTTPS with an organization key (D-044), through `db`'s typed wrappers; the blind-copy plan | UI; a cloud SDK; a session or a service key |

If logic can be a pure function, it goes to `core` with tests. This is how Review Desk kept its keymaps and dealing
testable, and it stays the rule.

## Workspace mechanics

- A package exports its TypeScript source. There is no package build; apps compile packages through
  `transpilePackages` in `next.config.mjs`. When an app starts importing a package, add it to that list and to the
  app's `dependencies` as `workspace:*`.
- Package boundaries are enforced by `no-restricted-imports` in `eslint.config.mjs`. A new package gets its own entry.
- Every package and app takes its test setup from `vitest.shared.ts`. Do not write include patterns per package.
- Apps are type-checked with `tsconfig.check.json`, which does not read `.next`. Type page and layout props
  explicitly; do not use Next's generated `PageProps` or `LayoutProps` helpers.
- `connectors` starts with `import 'server-only'`; a client component that reaches it fails the build. Keep that line
  first (a test checks it).
- `ui` and `forms` compile JSX themselves in tests (`"jsx": "react-jsx"` in their `tsconfig.json`). React is installed
  once for the workspace; a package that needs it lists it as a dependency in the same version range as the apps.

## TypeScript

- `strict` on. No `any` without a one-line reason. No non-null `!` on data that crossed a boundary.
- Parse everything that enters from outside (requests, RPC results, manifests, URL params) with zod at the edge; inside,
  use the parsed types.
- Types that mirror the database live in `packages/db`; domain types live in `packages/core`.
- Prefer small modules with named exports. No default exports except where Next requires them.

## React and Next

- Server components by default; `'use client'` only on the interactive leaf.
- Client data through TanStack Query hooks that call the typed RPC wrappers. No ad hoc `fetch` to Supabase in
  components.
- Route handlers: check the session first, parse input, then act. Return a neutral error; log the cause without secrets.
- A console page starts with `requireOrg(slug, { min })` (`apps/web/lib/session.ts`): it sends a visitor to sign in,
  answers 404 to a non-member or a role that does not reach `min`, and returns the person and their membership.
- The database is called only through the typed wrappers of `@hakemli/db`, on the server with `serverSupabase()` and in
  a client component with `browserSupabase()` inside a TanStack Query hook. A refusal arrives as a `DbError`; show
  ``t(`errors.${code}`)``, never the database's message.
- Every form has `method="post"`, also when a client handler submits it: a form sent before the page has woken up must
  not put what was typed into the URL.
- A step that is a different form gets its own `key`, so its first field mounts fresh and takes focus.
- A key is bound with `useKey` (`apps/web/lib/useKey.ts`): it stays out of the way while a field has focus, a modifier
  is held or a dialog is open. Show the same key on the control with `kbd`.
- URL is state for filters and breakdowns, so every view is a link.

## UI

The look is "the analysis theme" (D-045): white paper, black ink, hairline borders and nothing else on the interface,
so that the data carries the colour. Its reference is the look of artificialanalysis.ai, rebuilt with free faces and
our own tokens; nothing of that site (its files, faces, marks or pictures) is copied. The idea, the screens it is
meant for and the pictures of them are in `../design/direction.md`. Every token and component is live on `/dev/ui`,
with a page skeleton to start a screen from.

The company console and staff ops wear a second skin (D-051, `data-skin="console"`): a blue-slate "night" and "day"
palette, in the spirit of the Tokyo Night editor theme. Everything below describes the default skin (paper and room,
D-045) unless it says "in the console".

Five rules carry the whole thing:

1. **The interface is black and white.** Paper is white, ink is black, sheets are told apart by a hairline, not a
   shadow. No neutral carries a colour of its own. *In the console* the neutrals are blue-slate (hue 215 to 250
   degrees, at most 45 % saturated; a test holds them to it) and nothing else in the product is tinted.
2. **Colour is data.** Six data colours paint the series of a chart and the square before a section title
   (`SectionTitle`, `DataSquare`). They never carry meaning alone: every series is named in a legend or a label.
3. **One violet.** The marker (`mark`) shows what you chose: the picked answer, the selected tile, a selection, what
   is done of a task. A page may also promote one action in it (`Button variant="accent"`). The committed action is
   ink (`primary`), one per view; where you are is a black pill on a grey track (navigation, a view switch). *In the
   console* the marker, the primary action and links are one blue (`mark` = `primary` = `nav`) and the news label is
   purple.
4. **Status tones say the state of a thing.** `good` (green: an outcome, healthy, done), `bad` (red: failure, needs a
   fix), `warn` (amber: paused, needs attention) and `info` (cyan: in progress, pending). They are never decoration and
   a tone is always shown by a word or a glyph as well as by colour (`Status` is a dot and a word; `Badge` a tag).
   Blue is selection, focus, links and the one primary action; data colours are chart series. In the console, links in
   a table cell are ink and turn blue with an underline on hover (`CELL_LINK`); a table header is muted on a stronger
   line (`--hk-th-ink`, `--hk-th-rule`); a row that needs attention may be tinted (`TR tone="bad" | "warn"`), sparingly.
   The paper look has the same four tones (`warn` and `info` are product-wide tokens) and keeps its ink headers.
5. **The desk is the room.** Its root carries `data-theme="dark"` and `data-skin="room"`, whatever the theme and skin
   around it (also inside the console): media is judged on a neutral dark surround with no colour from the interface.
   A test fails when a `data-theme="dark"` root lacks `data-skin="room"`.

### Tokens

Thirty colours, each with a paper (light) and a room (dark) value, and a day (light) and a night (dark) value in
the console skin. The table gives the default skin; the console's values follow it.

| Token | Paper | Room | Use |
|---|---|---|---|
| `canvas` | `#ffffff` | `#111111` | The page |
| `surface` | `#ffffff` | `#181818` | Sheets: cards, tables, fields, dialogs |
| `fill` | `#f1f2f4` | `#232323` | Table headers, tracks, hover, soft buttons, the row the keyboard is on |
| `line` | `#d9d9d9` | `#2e2e2e` | Hairlines: card and field borders, rows. At 60 % it is the track of a pill group |
| `line-strong` | `#949494` | `#737373` | A field under the pointer; dashed outlines. 3:1 on the page and on a sheet |
| `ink` | `#000000` | `#f5f5f5` | Text; the focus ring |
| `muted` | `#6b6b6b` | `#a3a3a3` | Secondary text. Reads on every surface (4.5:1 or better) |
| `dim` | `#949494` | `#6e6e6e` | Placeholders and decoration only: below body-text contrast on purpose |
| `mark` | `#8842fd` | `#b48cff` | The marker: what you chose; one promoted action. A line, a fill or a word |
| `on-mark` | `#ffffff` | `#111111` | Text on the marker |
| `primary` | `#000000` | `#f5f5f5` | The committed action; where you are in navigation |
| `on-primary` | `#ffffff` | `#111111` | Text on it |
| `brand`, `on-brand` | `#000000`, `#ffffff` | `#2e2e2e`, `#f5f5f5` | The logo's pill, and its letters and mark |
| `accent` | `#741a66` | `#e676fd` | A label that is news: an update, a change, a note. Text, never a fill |
| `good`, `bad` | `#127436`, `#c81e1e` | `#5cc98a`, `#ff8a80` | The state of a thing: outcome, health (green, red) |
| `warn`, `info` | `#8a5a00`, `#0b5f8a` | `#e0b060`, `#7cc8f0` | Attention, paused (amber); in progress, pending (cyan) |
| `data-1` to `data-6` | `#8842fd`, `#fde002`, `#ff7734`, `#b1fdeb`, `#e676fd`, `#ceff73` | the same | Series of a chart, the square before a title, the new badge (`data-4`) |
| `on-data` | `#000000` | `#000000` | Text on a light data colour (2 to 6); `data-1` is the marker and takes `on-mark` |
| `chrome` | `#f1f2f4` | `#181818` | The sidebar (console skin). Paper and room use the nearest neutral |
| `select` | `#f1f2f4` | `#232323` | The selected navigation row (console skin) |
| `wash` | `#f1f2f4` | `#232323` | The hover wash on navigation rows (console skin) |
| `nav` | `#000000` | `#f5f5f5` | Selection, link and active-navigation text and icons (console skin: the blue) |

The console skin (D-051), day then night; the source is `CONSOLE_COLORS` in `tokens.ts`:

| Token | Day | Night |
|---|---|---|
| `chrome` | `#e6e8f0` | `#16161e` |
| `canvas` | `#f4f5f9` | `#171922` |
| `surface` | `#ffffff` | `#1e2130` |
| `fill` | `#e9ebf2` | `#292e42` |
| `line` | `#d3d7e4` | `#363c55` |
| `line-strong` | `#7a82a8` | `#737aa2` |
| `ink` | `#1e2235` | `#e6e9f2` |
| `muted` | `#5a6283` | `#9ca3c4` |
| `dim` | `#7c84a9` | `#6a7299` |
| `select`, `wash` | `#d6e1fb`, `#e2e7f6` | `#283457`, `#212640` |
| `nav`, `mark`, `primary` | `#2959b8` | `#7aa2f7` |
| `on-mark`, `on-primary` | `#ffffff` | `#16161e` |
| `brand`, `on-brand` | `#24283b`, `#f4f5f9` | `#292e42`, `#c0caf5` |
| `accent` | `#6b3fb3` | `#bb9af7` |
| `good`, `bad` | `#2a6f38`, `#b82c4a` | `#9ece6a`, `#f7768e` |
| `warn`, `info` | `#8a5a12`, `#0b6b8a` | `#e0af68`, `#7dcfff` |
| `data-1` to `data-6` | `#7aa2f7`, `#bb9af7`, `#ff9e64`, `#73daca`, `#e0af68`, `#ff007c` | the same |
| `on-data` | `#16161e` | `#16161e` (on all six, `data-1` included) |

- The reference's own values are kept except where they would not read: its secondary text (`#787878`, 4.4:1) became
  `#6b6b6b`, its red (`#ef4444`, 3.8:1) became `#c81e1e`, and its green is darkened, so every text colour is 4.5:1 or
  more on every surface. It has no dark theme; the room is drawn from the same greys.
- The tokens live in `packages/ui/src/theme.css` (what the browser uses) and `packages/ui/src/tokens.ts` (the same
  values as data, for a chart, the browser's theme colour, the tab icon and the share pages, which cannot load the
  stylesheet). A test keeps the two equal and checks every contrast claim above in all four looks (paper, room, day,
  night), that the paper and room neutrals are grey and the console's are in its hue band, and that the six data
  colours are six hues.
- **Only the tokens exist.** Tailwind's default palette and shadows are removed in the theme, so `bg-red-500` and
  `shadow-xl` produce nothing, and a test reads every source file of every app and package and fails on a colour
  written by hand (a hex value, `rgb()`, a palette class, black or white, a default shadow) outside the two token files.
- **Themes.** The system's preference decides, unless the person picks paper or the room in the account menu
  (`ThemeChoice`): the choice is kept in the `hk_theme` cookie and the server writes it as `data-theme` on the page, so
  nothing flashes. `data-theme="light"` or `"dark"` on any element overrides the theme for that element and everything
  inside. One variable (`--hk-dark`) is the whole switch, and each token is worked out again on every themed element,
  so a dark desk sits inside a console. **Skins:** `data-skin="console"` on the console and ops frames swaps the
  tokens for day and night values; `data-skin="room"` (on every desk root, beside its `data-theme="dark"`) keeps the
  default values. The default block is declared first and the console block after it, so an element with both
  attributes is the console.
- **No component branches on the theme.** There is no `dark:` class in this codebase. If a component needs to look
  different in the room, the tokens are wrong or a token is missing.
- Shadows: `shadow-raised` (a tab or a segment lifted off its track) and `shadow-overlay` (a dialog, a menu, a toast)
  only. Cards and tables have a hairline and no shadow. In the console `shadow-raised` is nothing at all and only
  overlays cast one.

### Type, shape, motion

- **Faces:** Newsreader, a serif, for titles (`type-title`, `type-heading`, `font-serif`), at its regular weight (in the
  console the titles are Geist at weight 600 and smaller, through `--hk-font-title`; a bare `font-serif` is Geist there too);
  Geist for the interface and for large figures (`type-numeral`); Geist Mono for numbers in tables and for keys. They
  stand in for the reference's Victor Serif and Suisse Intl, which are not free to use. Loaded through `next/font` in
  each app's `app/fonts.ts`, with the `latin-ext` subset for Turkish.
- **Scale:** body and interface text is 14 px (`text-sm`), tables, labels and hints 13 px, reading text 16 px
  (`text-base`). A page title uses `type-title`, a section, card or dialog title `type-heading` (or `SectionTitle`,
  which adds the square), the one headline figure of a results view `type-numeral` at `text-7xl` or larger.
- **Measure:** a paragraph stops near 65 characters (`max-w-[65ch]` or less).
- **Controls** are 36 px tall, small ones 32 px, and at least 44 px on a touch screen (`pointer-coarse:min-h-11`).
  Text fields are 16 px on a phone so iOS does not zoom.
- **Corners:** buttons, fields and tiles `rounded-lg` (8 px); cards, tables and code blocks
  `rounded-(--hk-radius-panel)` (8 px); dialogs `rounded-xl`; pills (navigation, view switches) `rounded-full`; tabs
  inside their track `rounded-md`; badges, chart bars and data squares square. In the console the variables change, not
  the classes: `rounded-lg` and `rounded-md` are 4 px, panels 6 px, dialogs 8 px.
- **Navigation and switches:** the console skin (and staff ops) navigates with a left sidebar (D-051), built in
  `apps/web/components/shell/`: 260 px on `chrome`, a 52 px icon rail when collapsed, 32 px rows (20 px icon, 14 px
  label), the head as tall (52 px) as the top bar, hover `wash` with `nav` text, the current page filled `select` with `nav` text and `aria-current`. Data and
  Settings are expandable groups; on a phone the sidebar is a `<dialog>` drawer. View switches inside a page are a grey
  track (`bg-fill`) with the current one a white sheet lifted off it (`Tabs`).
- **Buttons:** `primary` black, `accent` violet (one promoted action), `secondary` white with a hairline, `soft` grey
  (filters, tools), `ghost`, and `danger` (a word in red).
- **Keyboard first:** every action on the desk has a key, shown on the control (`<Kbd>`, or the `kbd` prop of `Button`
  and `Tab`; the caller binds the key). A key cap takes its colours from the text around it.
- **Lines:** a field and a card have the hairline (`line`); a field darkens to `line-strong` under the pointer. Its
  label above names it.
- **Focus:** one ring everywhere, set in the theme: a 2 px ink line just outside the control. A component may move it
  inside its box, never remove it.
- **Motion:** 100 to 200 ms, once, for a state that changed. Nothing loops. `prefers-reduced-motion` turns all of it
  off, in the theme.
- **States:** empty, loading and error states are designed (`EmptyState`, `Skeleton`), not left to defaults. A page
  that is loading shows a skeleton in the shape of its content, not a spinner.
- **Layout:** a grid that is one column on a phone says so (`grid-cols-1`), or one long word makes the page wider than
  the screen. The console's navigation is the sidebar (D-051); the paper and room skins have none.
- **The logo** is `Brand` (and `BrandMark` for the mark alone), drawn from `packages/ui/src/logo.ts`: the one SVG in the
  product that is not an icon, the outlines of the chosen MarketingX concept with its pill and squares redrawn exact.
  The share pages use the same data through `logoSvg`, and each app's `icon.tsx` draws the mark.
- **Icons:** Phosphor, and only through `@hakemli/ui`: `packages/ui/src/icons.ts` names every glyph the product uses
  (one import line each), so an app cannot drift into a second family. Sized with a class. No hand-drawn SVG. Prefer
  a word or a key cap to an icon.
- **Customer media** is shown with plain `<img>`, `<video>` and `<audio>` pointed at `/api/media` (`mediaPath` in
  `core`). Never `next/image`: its optimiser would fetch the file through our server (hard rule 3).
- **Pictures:** the brand photograph is in `apps/web/public/brand`. New pictures are generated in the same world (see
  `../design/direction.md`), saved as JPEG under 500 KB, and shown with `next/image`.

### Base components (`@hakemli/ui`)

`Button` (and `buttonClass` for a link that looks like one), `Field` with `Input`, `Textarea`, `Select` and `FileInput`, `Table`
(`THead`, `TBody`, `TR`, `TH`, `TD`), `Tabs` (`TabList`, `Tab`, `TabPanel`), `Segmented`, `Tiles`, `Card`, `Badge`,
`SectionTitle` and `DataSquare`, `Progress`, `Dialog`,
`ToastProvider` and `useToast`, `EmptyState`, `Skeleton` and `SkeletonText`, `Kbd`, `Brand` and `BrandMark`,
`FrameStrip`, `StandalonePage`, `CodeBlock`, and `cn` for class names.

- A component holds no sentence of its own. Labels, including the ones only a screen reader hears (`closeLabel`,
  `dismissLabel`, a table's or a progress bar's `label`), arrive as props from the app's catalog.
- The dialog, the select, the segmented control and the toast region are the browser's own `<dialog>`, `<select>`,
  radio buttons and popover. They bring focus trapping, Escape, arrow keys, the phone's native picker and the top layer
  for free, which is why there is no component library.
- Every one of them is on `/dev/ui` in `apps/web` (development only; a production build answers 404), with a switch
  for the theme and a working desk task in the room. Add a component there when you add it to the package, and look at
  it in both themes, at desktop and phone width.
- An app's `globals.css` imports Tailwind, then `@hakemli/ui/theme.css`, then names the packages Tailwind must read
  with `@source` (it does not look into `node_modules`, where workspace packages are linked from).

## Text and i18n

- Every UI string comes from a message catalog (`next-intl`): `apps/<app>/messages/tr.json` and `en.json`. Turkish is
  the first locale and must be complete; English keys exist from day one and may hold rough text until the second
  company arrives. A test in each app (`i18n/__tests__/catalogs.test.ts`) fails when the two do not have the same keys,
  when a text is empty, or when a message takes different arguments in the two languages.
- Message keys are typed (`global.d.ts` in each app): a mistyped key in `t('...')` fails `pnpm check`.
- A lint rule refuses text written in JSX and in the attributes a person reads or hears (`aria-label`, `placeholder`,
  `title`, `alt`, `label`) in apps, `ui` and `forms` (the `placeholder` of `next/image` is a setting and is let through). It is a net, not a proof: it cannot see a string built elsewhere
  and passed down. `/dev/ui` is exempt, being a tool in English.
- There is no locale in the URL. A request is answered in Turkish unless the `hakemli_locale` cookie names another
  locale we ship (`resolveLocale` in `core`; `i18n/request.ts` in each app). Dates are shown in `Europe/Istanbul`.
- Plurals and numbers inside a sentence use ICU arguments in the message: `{count, plural, =0 {Görev yok} other {# görev}}`.
  Turkish does not pluralise a noun after a number, so `other` is usually the only branch besides `=0`. Numbers,
  percentages and money outside a sentence (a table cell, a chart label) use `formatNumber`, `formatPercent` and
  `formatMoney` from `core`, which take the locale and, for money, integer minor units.
- A package with text of its own (`forms`, when the desk arrives) ships its catalogs beside its source and the app
  merges them under the package's name. `ui` has no text.
- Turkish UI words follow `../product/glossary.md`.
- Tone: calm, short, plain. Say what happened and what to do. No exclamation marks.
- Never show a model's name or codename. A variant is displayed with the customer's own label, and only where the
  viewer may see it.

## Naming

| Thing | Rule | Example |
|---|---|---|
| Files | kebab-case for routes, PascalCase for components, camelCase for modules | `Player.tsx`, `dealGroups.ts` |
| Tests | `__tests__/<module>.test.ts` beside the module | `core/src/forms/__tests__/keymap.test.ts` |
| SQL tables | plural snake_case | `share_links` |
| SQL functions | audience prefix, verb last | `desk_submit`, `console_study_publish` |
| Migrations | `NNNN_what.sql` | `0004_datasets.sql` |
| Env variables | `HAKEMLI_*`, or `NEXT_PUBLIC_*` when the browser needs them | `HAKEMLI_VAULT_KEY` |
| Product name in code | One constant, `PRODUCT_NAME`, in `core` | |

## Comments and docs

- Comment the why and the invariant, not the what.
- A module that implements a rule from a product document links to it in its header comment.
- When code and a document disagree, fix both in one change.

## Dependencies

Add one only when it removes real work, is maintained, and you can name what it replaces. Say so in your report. No
dependency for something `core` can do in thirty lines.

## Git (only when the user asks for a commit)

- Small commits that each pass `pnpm check`.
- Message: imperative subject under 70 characters, then why. English.
- Never commit `.env*`, signed URLs, exported customer rows or media.
