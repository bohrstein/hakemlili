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

The look is "ink and mark": cool paper, near-black ink, and one highlighter yellow. The idea, the screens it is meant
for and the pictures of them are in `../design/direction.md`. Read it before building a screen.

Four rules carry the whole thing:

1. **Yellow marks; it never acts.** The marker says where you are (current navigation item, open tab, progress) and
   what you chose (the picked answer, the selected tile). It is never a button and never decoration.
2. **Actions are ink.** The primary button is ink on paper and paper on ink. One per view.
3. **Green and red are outcomes.** A positive and a negative answer, success and failure. Nothing else is green or red,
   and a tone is always shown by a glyph or a word as well as by colour.
4. **The desk is the room.** Its root carries `data-theme="dark"`, whatever the theme around it: media is judged on a
   neutral dark surround with no colour from the interface.

### Tokens

Fourteen colours, each with a paper (light) and a room (dark) value.

| Token | Paper | Room | Use |
|---|---|---|---|
| `canvas` | `#f2f3f4` | `#0b0c0d` | The page |
| `surface` | `#fcfcfd` | `#131517` | Sheets: tables, fields, dialogs |
| `fill` | `#e8eaed` | `#1e2124` | Hover, tracks, the row the keyboard is on |
| `line` | `#dfe2e6` | `#272b30` | Hairlines between things; skeletons |
| `line-strong` | `#878d97` | `#626973` | The outline of a control: 3:1 on the page and on a sheet |
| `ink` | `#101214` | `#eff1f3` | Text; the focus ring |
| `muted` | `#555b65` | `#9da4ae` | Secondary text. With `ink`, reads on every surface (4.5:1 or better) |
| `dim` | `#7e858f` | `#6b727c` | Placeholders and decoration only: below body-text contrast on purpose |
| `mark` | `#f2ce3c` | `#f2ce3c` | The marker. A fill, never a line or text, on paper |
| `on-mark` | `#101214` | `#101214` | Text on the marker |
| `primary` | `#101214` | `#eff1f3` | The committed action |
| `on-primary` | `#fcfcfd` | `#0b0c0d` | Text on it |
| `good`, `bad` | `#0a7347`, `#c62f29` | `#3fcf8e`, `#ff6f66` | Outcomes |

- The tokens live in `packages/ui/src/theme.css` (what the browser uses) and `packages/ui/src/tokens.ts` (the same
  values as data, for a chart, the browser's theme colour and the tab icon). A test keeps the two equal and checks
  every contrast claim above in both themes.
- **Only the tokens exist.** Tailwind's default palette and shadows are removed in the theme, so `bg-red-500` and
  `shadow-xl` produce nothing, and a test reads every source file of every app and package and fails on a colour
  written by hand (a hex value, `rgb()`, a palette class, black or white, a default shadow) outside the two token files.
- **Themes.** The system's preference decides; `data-theme="light"` or `"dark"` on any element overrides it for that
  element and everything inside. One variable (`--hk-dark`) is the whole switch, and each token is worked out again on
  every themed element, so a dark desk sits inside a paper console.
- **No component branches on the theme.** There is no `dark:` class in this codebase. If a component needs to look
  different in the room, the tokens are wrong or a token is missing.
- Shadows: `shadow-raised` and `shadow-overlay` only, and only on things that float. Sheets are told apart by a
  hairline and their fill.

### Type, shape, motion

- **Faces:** Bricolage Grotesque for titles and large figures (`type-title`, `type-heading`, `type-numeral`, or
  `font-display`), Geist for the interface, Geist Mono for numbers and keys. Loaded through `next/font` in each app's
  `app/fonts.ts`, with the `latin-ext` subset for Turkish.
- **Scale:** body text is 14 px, labels and hints 13 px, reading text 16 px. A page title uses `type-title`, a section
  or dialog title `type-heading`, the one headline figure of a results view `type-numeral` at `text-7xl` or larger.
- **Controls** are 40 px tall, small ones 32 px, and at least 44 px on a touch screen (`pointer-coarse:min-h-11`).
  Text fields are 16 px on a phone so iOS does not zoom.
- **Corners:** controls `rounded-lg`, sheets and media `rounded-xl`, dialogs `rounded-2xl`, key caps 6 px.
- **Keyboard first:** every action on the desk has a key, shown on the control (`<Kbd>`, or the `kbd` prop of `Button`
  and `Tab`; the caller binds the key). A key cap takes its colours from the text around it.
- **Focus:** one ring everywhere, set in the theme: an ink line with the marker hugging the control inside it. A
  component may move it inside its box, never remove it.
- **Motion:** 100 to 200 ms, once, for a state that changed. Nothing loops. `prefers-reduced-motion` turns all of it
  off, in the theme.
- **States:** empty, loading and error states are designed (`EmptyState`, `Skeleton`), not left to defaults. A page
  that is loading shows a skeleton in the shape of its content, not a spinner.
- **Layout:** a grid that is one column on a phone says so (`grid-cols-1`), or one long word makes the page wider than
  the screen. Console navigation is one line across the top, not a sidebar.
- **Icons:** Phosphor, and only through `@hakemli/ui`: `packages/ui/src/icons.ts` names every glyph the product uses
  (one import line each), so an app cannot drift into a second family. Sized with a class. No hand-drawn SVG. Prefer
  a word or a key cap to an icon.
- **Customer media** is shown with plain `<img>`, `<video>` and `<audio>` pointed at `/api/media` (`mediaPath` in
  `core`). Never `next/image`: its optimiser would fetch the file through our server (hard rule 3).
- **Pictures:** the brand photograph is in `apps/web/public/brand`. New pictures are generated in the same world (see
  `../design/direction.md`), saved as JPEG under 500 KB, and shown with `next/image`.

### Base components (`@hakemli/ui`)

`Button` (and `buttonClass` for a link that looks like one), `Field` with `Input`, `Textarea`, `Select` and `FileInput`, `Table`
(`THead`, `TBody`, `TR`, `TH`, `TD`), `Tabs` (`TabList`, `Tab`, `TabPanel`), `Segmented`, `Tiles`, `Progress`, `Dialog`,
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
