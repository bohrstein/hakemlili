# packages/forms: guide for agents

The desk: the one screen every reviewer works on, as a React renderer, plus the media viewers it uses. The root
`AGENTS.md` still holds; this file is what is specific here. The contract is `docs/product/forms.md` (answer types,
layouts, presets, the simplicity rules, the keyboard). The look of the room is in `docs/design/direction.md`. This file
points at them and does not repeat them.

## Where things are

| Path | What |
|---|---|
| `src/desk/state.ts` | `deskStep(state, event, context)`: the desk's rules as a pure function. One event in, the next state and the effects out |
| `src/desk/Desk.tsx` | Renders that state and performs the effects (submit, undo, lock); the keyboard, swipe, clicks on items (`clickItem`) and layout live here |
| `src/desk/questions.tsx` | One component per answer type |
| `src/desk/labels.ts` | `DeskLabels`: every word the desk shows |
| `src/desk/reorder.ts` | Pure geometry of dragging a ranking's named target (`dropAt`); the drag itself is in `Named` (`questions.tsx`); a named target is `[data-rank-target]`, which the desk reports to core as `handle`, as it does `[data-wipe-handle]` |
| `src/media/` | The stage and its viewers for image, audio, video and text; playback sync, prefetch, the text view; the magnifier (`magnifier.ts` geometry, `prefs.ts` the browser-remembered display settings, guarded), the before/after wipe (`wipe.ts`, `WipeView`; its handle is `[data-wipe-handle]`, which the desk reports to core as `handle`) |

## Rules that bite here

1. **The rules live in `deskStep`, not in the component.** A new behaviour (a key, a lock, a focus move) is a case in
   `state.ts` with a test in `state.test.ts`; the component only renders. The keymap comes from `@hakemli/core`'s pure
   function: nobody writes key handlers per form, and a form whose keys collide is invalid.
2. **Data arrives through props, and nothing is fetched here.** `Desk` gets `form`, `tasks`, `labels`, `mode` and
   callbacks; the app does the database calls. No `@hakemli/db` or `@hakemli/connectors` import (eslint). In `preview`
   mode nothing is written and `onSubmit` is never called.
3. **No text of its own.** Every word is a `DeskLabels` entry filled from the app's `desk` catalog
   (`apps/web/lib/useDeskLabels.ts`, `messages/tr.json` and `en.json`). A new word means a field in `DeskLabels`, an
   entry in both catalogs and the test labels (`desk/__tests__/labels.ts`).
4. **Blind data stays blind.** A task carries no `variant`, and nothing here may show or guess one. The order of a pair
   or a set is drawn per reviewer and answers are stored against the item's slot, never the place on screen
   (`flipped`, `order`).
5. **Customer media is never proxied.** A `ViewPart.src` is the app's media route, which redirects to a signed link; the
   viewers use plain `<img>`, `<video>` and `<audio>`. No `next/image`, no fetching bytes through our server (root rule 3).
6. **The desk is the room.** Its root carries `data-theme="dark"` whatever the theme around it; use tokens only and no
   `dark:` class. Rules of one screen, one task, no scrolling: media fits the viewport. On a touch screen
   (`pointer-coarse:`) every target is at least 44 px and nothing needs a key.

## Tests and checking

- `pnpm test` in this package. Pure rules are tested through `deskStep`; components through `renderToStaticMarkup`
  (no DOM library). Layout is checked in the browser, not by tests.
- Look at `/dev/forms` (every preset on the desk with sample tasks) and `/dev/desk` (the media viewers) in
  `apps/web`, at desktop and at 375 by 812, with the keyboard only and by touch, before you call a change done.
- Adding an answer type, a preset or a layout touches more than this package: the list is in
  `packages/core/AGENTS.md`.
