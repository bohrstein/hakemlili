# packages/ui: guide for agents

Design tokens and base components. The look is "the analysis theme" (D-045): a black-and-white interface, so that the
data carries the colour. The root `AGENTS.md` still holds; this file is what is specific here. The rules and every
token's value are in `docs/engineering/conventions.md` ("UI"); the idea and the screens are in
`docs/design/direction.md`. This file points at them and does not repeat them.

## Where things are

| Path | What |
|---|---|
| `src/theme.css` | The tokens the browser uses: 30 colours, each with a paper and a room value and, in the console skin, a day and a night value, handed to Tailwind under their names |
| `src/tokens.ts` | The same values as data, for what cannot load the stylesheet (charts, the share pages, the tab icon) |
| `src/<Component>.tsx` | One base component per file, all exported from `src/index.ts` |
| `src/icons.ts` | The one place icons are named: Phosphor, one line per glyph |
| `src/logo.ts`, `Brand.tsx` | The logo as data and as a component: the only SVG in the product that is not an icon |
| `apps/web/app/dev/ui` | `/dev/ui`: every token and component, in both skins and themes (`Showcase.tsx`, development only) |

## Rules that bite here

1. **Only the tokens exist.** Tailwind's default palette and shadows are removed, so `bg-red-500` and `shadow-xl` make
   nothing. A test (`tokens.test.ts`, "colour discipline") reads every source file of every app and package and fails on
   a colour written by hand: a hex value, `rgb()`, a palette class, black or white, a default shadow. Change a colour
   in `theme.css` and `tokens.ts` together; another test keeps the two equal and checks every contrast claim.
2. **No component branches on the theme.** There is no `dark:` class. If a component must look different in the room,
   a token is wrong or missing. The desk is the room: its root carries `data-theme="dark"` and `data-skin="room"` (a test checks every desk root), so
   it stays grey inside the console skin.
3. **A component holds no sentence.** Labels, including the ones only a screen reader hears (`closeLabel`,
   `dismissLabel`, a table's `label`), arrive as props from the app's catalog. A lint rule refuses text in JSX.
4. **Icons come from `@hakemli/ui` only.** Add a glyph as one line in `icons.ts`, size it with a class, and never draw
   an SVG by hand. Prefer a word or a key cap to an icon. No second icon family.
5. **Use the browser's own parts**: `<dialog>`, `<select>`, radio buttons, popover. They bring focus, Escape, the
   phone's picker and the top layer, which is why there is no component library. Class names go through `cn`.
6. **A new base component** is exported from `src/index.ts`, takes its text as props, is put on `/dev/ui`, and is looked
   at in both themes at desktop and at phone width. Its pure parts are tested as functions, and what a keyboard or a
   screen reader is given (label wiring, roles, tab order) through `renderToStaticMarkup` in `markup.test.tsx`.
7. **Colour carries meaning only with a word or a glyph beside it.** Green, red, amber and cyan (`good`, `bad`, `warn`, `info`) are the state of a thing and never decoration; the
   violet marker is what you chose; controls are 36 px tall and at least 44 px on a touch screen.

## Tests

`pnpm test` in this package. There is no DOM library: markup is checked from the HTML a component renders, looks are
checked on `/dev/ui`. Break a protection once on purpose (a stray colour, a contrast floor) and watch its test fail.
