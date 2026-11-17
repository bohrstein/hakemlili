# Testing

## Three rules that come first

1. Run tests with `pnpm test` inside the package, or `pnpm check` at the root. Never run bare `vitest`.
2. Never skip, delete or loosen a failing test to get green. Report it and stop.
3. Tests live in a `__tests__` folder beside the module, one test file per module.

## Kinds of test

| File | Runs in | Needs |
|---|---|---|
| `foo.test.ts` | `pnpm test`, `pnpm check`: the gate | Nothing outside the repository. Database tests use the scratch database the harness starts |
| `foo.local.test.ts` | `pnpm test:local` | Something outside the repository: a development bucket, a hosted project, a real browser (headless Chrome for the report sandbox). Never part of the gate |

## What to test, by layer

| Layer | Test |
|---|---|
| `core` | Everything. Pure functions get table-style cases, edge cases and determinism checks (same seed, same result) |
| SQL | Tenancy, role gates, function authorization, invariants from `../architecture/data-model.md`, idempotent migrations |
| `connectors` | Signing and validation logic with the AWS SDK mocked (`vi.spyOn(S3Client.prototype, 'send')`; presigning is real and offline). Every thrown error is checked for secrets with `expectClean`. One `local` test against a real development bucket |
| `ui` | Pure parts (keyboard logic, toast list, tokens, contrast) as functions. What a screen reader and a keyboard are given (label wiring, roles, tab order) from the HTML a component renders with `renderToStaticMarkup`, no DOM library. Looks are checked on `/dev/ui` in the browser |
| Catalogs | One test per app: same keys, no empty text, same arguments in every locale |
| Route handlers | Status codes for every branch (400 bad input, 401 no session, 404 not allowed, 503 dependency failed), headers, that no secret reaches a log |
| `forms` | Keymap and focus flow through the pure functions; a few component tests for submit and undo. Layout is checked in the browser |
| Pages | Verified in the browser preview, with a screenshot in the report, not with snapshot tests |

## Style

- A test name is a sentence about behaviour: `it('carries on with the group taken first that is not finished')`.
- Arrange with small builders (`group(1, 'ss.')`), not large fixtures.
- Time and randomness are injected: pass `now` and a hash or seed. No `Date.now()` in `core`.
- Fixtures are neutral: `model-a`, `model-b`, `me@example.com`. No real model names, emails or media.
- One behaviour per test; several expectations are fine when they describe the same behaviour.

## Prove the test, not only the code

When a test guards a protection (an isolation rule, an allow-list, a key check, a contrast floor), break the protection
once on purpose, see the test fail, and restore it. Say in the report which breakages you tried. A guard whose test
never failed is not known to be guarded.

## Parity tests

Logic that replaces Review Desk or eval-share code keeps the old cases as proof of equal behaviour. When a module is
generalized (the keymap, the dealing, the filters), copy the old test cases into the new module's test file as a
`describe('parity: review desk')` block and make them pass through the new API. The mapping from old to new tests is in
`porting.md`.

## Database tests

SQL tests live beside the migrations (`packages/db/migrations/__tests__/NNNN_what.test.ts`) and start their own scratch
Postgres. See `database.md` for the helpers and the list of what every schema change must test.

## Before reporting a task as done

```bash
pnpm check
```

Then state in the report: which tests you added, what they prove, and anything you verified by hand (with how).
