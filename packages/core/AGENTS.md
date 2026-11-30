# packages/core: guide for agents

Pure, tested logic that every app and package shares: forms and their keymaps, study specs and tasks, dealing and
sampling, statistics and insights, the manifest, money and number formats, the reviewer's profile rules. The root
`AGENTS.md` still holds; this file is what is specific here. Rules: `docs/engineering/conventions.md` ("Package
boundaries", "TypeScript"). The contracts this package implements: `docs/product/forms.md`, `studies.md`, `insights.md`,
`money.md`. It points at them and does not repeat them.

## Where things are

| Folder | What |
|---|---|
| `src/forms/` | The form schema (`schema.ts`), the built presets (`PRESET_KEYS`), `resolveForm`, `validateAnswers`, the keymap, the time estimate |
| `src/studies/` | The study spec and its validation, tasks and groups, the board, suggestions, the reviewer's reward (`reward.ts`) |
| `src/slices/` | Slice selection and the md5 that SQL shares (`md5.ts`) |
| `src/stats/`, `src/insights/` | Intervals, agreement, pair and item measures; the query contract, rows, summaries, frozen snapshots |
| `src/manifest/`, `src/reviewer/` | Manifest parsing; the reviewer's profile, `ageBand` and consents |
| `src/*.ts` | `dealing`, `format` (`formatMoney`), `locale`, `headers` (`securityHeaders`), `media` (`mediaPath`), `roles`, ... |
| `src/node/` | The only place that may use Node: vault, tokens, scripts. Imported as `@hakemli/core/node` |

Everything public is exported from `src/index.ts`; a new module is exported there. The product's name is the one
constant `PRODUCT_NAME`.

## Rules that bite here

1. **Pure means eslint refuses the rest.** No `window`, `document`, `fetch`, `process` or `Buffer`; no `Date.now()`,
   `new Date()` without an argument or `Math.random()`. Take `now` or a seed or a hash as an argument. No React, no
   cloud SDK and no import of `ui`, `forms`, `db` or `connectors`. Only `src/node/` may touch Node.
2. **Some code has a twin in SQL, and the two must agree.** Seeded order uses `md5Hex`, `md5Hash` and `compareBytes`
   (`slices/md5.ts`; D-029); a database test runs both over the same rows. The form and study-spec rules are checked
   again in the database (`study_spec_problem` and the `desk_*` functions). A change to one side is a migration on the
   other, so read `packages/db/AGENTS.md` and write both in one change.
3. **Money is an integer in minor units with a currency** (`formatMoney`, `rewardPerTask`). No floats. A reviewer's reward
   is computed in integers and rounded up, so no kuruş is lost.
4. **Parse what comes from outside with zod at the edge** and use the parsed types inside. Domain types live here;
   types that mirror the database live in `packages/db`.
5. **Tests**: `__tests__/<module>.test.ts` beside the module, one file per module, run with `pnpm test` in this package.
   Pure functions get table-style cases, edge cases and a determinism check (same seed, same result). Fixtures are
   neutral (`model-a`, `model-b`, `me@example.com`).

## Adding or changing an answer type, a preset or a layout

It is never only this package. `grep -rl best_worst packages apps` lists every layer the last one touched; the layers are:

- here: `forms/schema.ts`, `presets.ts`, `answers.ts` (what counts as an answer), `keymap.ts`, `estimate.ts`, then
  `insights/` and `stats/` for how it is measured;
- `packages/forms`: the desk (`state.ts`, `questions.tsx`, `Desk.tsx`) and its labels;
- `packages/db`: a migration for `desk_submit`'s checks and for the results, and its tests;
- `apps/web` (the form editor, the results card, the overview, the catalogs) and `apps/share` (frozen snapshots);
- `docs/product/forms.md`, plus an entry in `docs/architecture/decisions.md` when a rule changes (a layout's rules, such
  as "a set has no draw", are decisions: D-042, D-043).

Build only what the current phase lists (root rule 11), and ask when a task would change a recorded decision.
