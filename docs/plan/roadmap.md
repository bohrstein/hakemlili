# Roadmap

A phase starts when the previous one meets its exit criteria. There are no dates: pace depends on team size. Tasks for
Phase 0, 1a and 1b are in `implementation-plan.md`.

## Phases

| Phase | Name | Needs the company | Builds | Exit criteria |
|---|---|---|---|---|
| 0 | Foundation | No | Monorepo; tenancy schema and RLS; sign-in; S3 connector and media route; manifest import; hubx items imported; protection baseline | hubx's items are browsable in the console with media. A member of another organization can see none of it (tested). Advisers' questions are sent |
| 1a | hubx internal use | No | Form engine (4 answer types, single and pair, 14 presets); slices; studies; desk; results page; report links; datasets across buckets and clouds; Google Cloud Storage connections (D-040) | hubx sets up an A/B study without help, finishes it with its own team, and shares the result by link. Old tools are retired; their data is not migrated (D-039) |
| 1b | Paid pilot, İzmir | **Yes** | Reviewer accounts by invite; consent; closed panel; quality v1; earnings table; cash payout batch; ops screens; price estimate; first invoices | One paid hubx study is complete. The first payout day matches the records to the kuruş. Pilot metrics are measured |
| 2 | Bank payouts and open tests | Yes | IBAN and Pluxee payouts; phone and identity verification; open registration; anonymous public tests; demographic quotas and segments; phone-first desk; set layouts (ranking, best-worst, slider); double-entry ledger; CLI and agent skill; advanced insights | Most payouts go by bank or Pluxee. Quality checks remove careless answers before payment |
| 3 | Second company, all of Türkiye | Yes | Self-serve onboarding; card top-up; automatic invoices; subscription plans; open reviewer pool; Azure connector (Google Cloud comes in 1a, D-040); public API, webhooks, MCP server, SSO; marking answer type; USD price list | A second and a third company top up and publish without talking to us |
| 4 | Mobile and abroad | Yes | Reviewer mobile app; second currency and foreign payouts; analytics database | Most tasks are done on phones. The first foreign payout is made |

## Pilot metrics (Phase 1b)

Targets are proposals to confirm with the user after the first study.

| Metric | Shows | Starting target |
|---|---|---|
| Total cost per response, including tax and operator hours | Real unit cost | Measure first |
| Rejection rate | Whether quality checks and reward are tuned | Under 10% |
| Reviewers returning for a second study | Panel retention | Over 60% |
| Time to complete 2,500 responses with 30 people | The speed promise | Under 72 hours |
| Measured time versus estimate | Whether prices are right | Within 20% |
| Inter-rater agreement | Reliability of results | Measure first |
| A second company pays | Demand beyond hubx | Condition for Phase 3 |

## Deferred on purpose

Approved by the user. Do not pull these forward. (On 2026-11-24 the user pulled forward the reviewer side of Phase 1b
with open registration, segments and public tests, D-046. On 2026-11-15 the user started the part of Phase 2 that needs no
company, D-042: the set layouts and their answer types, the Phase 2 insights, the phone-first desk, the CLI and agent
skill. The other rows stand.)

| Item | Until | Why |
|---|---|---|
| Double-entry ledger | Phase 2 | A 30-person cash pilot needs only an earnings table |
| CLI and agent skill | Phase 2 | In Phase 1a hubx puts a manifest in the bucket and the console imports it |
| Auto-highlighted differences, reliability indicators, cross-study view | Phase 2 | One card per question with field breakdowns is enough at first |
| English console text | The second company | The catalog structure exists from Phase 0 |
| Set layouts and their answer types | Phase 2 | Not needed by the first studies |
| Marking | Phase 3 | Largest UI cost of all answer types |
| Public API, webhooks, MCP server | Phase 3 | After the spec format has proven itself in the console |

## What blocks what

- **The company** (H-10) blocks Phase 1b going live: invoices, opening reviewer registration (the privacy notice must
  name a data controller), payouts. The reviewer side itself is built before it (D-046), and stays closed on the hosted
  project until then.
- **Code transfer** (H-01) blocks moving code or data out of hubx accounts, not development.
- **The accountant's answers** block publishing prices and the first payout day.
- **The broker role** (H-05) blocks production use of keyless access; the interim static key covers hubx's own bucket.
