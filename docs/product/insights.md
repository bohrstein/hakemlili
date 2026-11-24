# Insights

In Review Desk the insights page was written by hand for one dataset. In Hakemli the same page is generated from the
form and the dataset's fields.

```
measure (from each question)  x  dimension (from each field or segment)  ->  evidence (the items behind the number)
```

## Storage

Every answer is one row in `answers`, whatever the form: study, task, response, question key, optional item, and a
value in one of `value_key`, `value_num`, `value_text`. A response with three questions writes three rows; a multi
writes one row per label it picked, so a label's frequency is a count of rows. This uniform shape is what makes generic
insights possible. The item is the task's item in a single layout and the chosen slot's item in a pair or a set (none
for a tie or for a question that does not pick between the items), so a pair's win rate per variant, and a set's share
per variant, is a join on the item. A ranking writes one row per item with its place in `value_num` (1 the best); a
best-worst two rows, `value_key` `best` and `worst`, each against its item.

## Measures

| Answer type | Measure | Phase |
|---|---|---|
| `choice` | Share of each option with a confidence interval; a rate for binary | 1a |
| `multi` | Label frequency; co-occurrence in Phase 2 | 1a |
| `scale` | Mean, distribution, share of the top two points | 1a |
| `choice` in a pair | Win rate per variant, win matrix, Bradley-Terry ranking | 1a |
| `choice` in a set that picks an item | Share of each compared variant with its interval, the ones nobody picked at 0 | 2 (built, `P2-02`) |
| `text` | Searchable list; theme summary in Phase 3 | 1a |
| `slider` | Mean with its interval, median, histogram in tens (`0–9` ... `90–100`) | 2 (built, `P2-01`) |
| `rank` | Mean place per variant with its interval and how often it was first; taken apart into the duels of every two variants (win rate, win matrix, Bradley-Terry) | 2 (built, `P2-03`) |
| `best_worst` | Per variant: (times best - times worst) / times shown, from -1 to +1, with its interval | 2 (built, `P2-03`) |
| `multi_slider` | Per variant: mean score with its interval, median; with a hidden reference, every other variant's score less the reference's in the same answer, and how often the reference got 90 or more | 2 (built, `P2-04`) |
| `mark` | Heat map on images, timeline on audio and video | 3 |

Statistics live in `packages/core/src/stats` as pure functions with tests: Wilson interval for proportions, bootstrap
interval for Bradley-Terry scores.

## Dimensions

| Source | Examples | Phase |
|---|---|---|
| Item fields | Variant, family, style, duration bin, difficulty, language | 1a |
| Study context | Import, slice, date | 1a |
| Reviewer | Per person; only for internal studies | 1a |
| Reviewer segment | Age range, gender, district; never below 5 people | 2 |

## Query contract

One function answers every insight question. The page, exports, frozen reports and later the API all call it.

```ts
type InsightQuery = {
  study: string;
  question: string;                       // question key
  measure: 'share' | 'mean' | 'distribution' | 'win_rate' | 'frequency' | 'rank' | 'best_worst' | 'scores' | 'agreement' | 'cooccurrence' | 'list';
  by?: string[];                          // 0..2 dimensions: 'field:<key>' | 'variant' | 'import' | 'reviewer'
  filters?: Record<string, Scalar[]>;     // same keys as `by`
};
type InsightRow = {
  group: Record<string, Scalar>;          // one value per `by` dimension
  n: number;                              // responses behind the row
  value: number | Record<string, number>; // per the measure
  low?: number; high?: number;            // confidence interval when it applies
};
```

- Implemented as the SQL function `console_insight`; it enforces membership and never returns a hidden variant to a
  caller who may not see it (members may; link holders see what the report froze).
- `list` returns item ids so the page can open the items behind a bar with their media.

As built (`P1A-10`, D-034): `console_insight(query)` answers with counts per group, and core's `insightRows` turns
them into `InsightRow`s, so every statistic lives in `core/src/stats` and is tested there.

- **What the database sends**, per group: `n` and `counts` (share, distribution, frequency), `mean` and `sd` (mean),
  the pairs of variants with `a_wins`, `b_wins`, `ties`, `both_bad` (win rate), or up to 200 `entries` with the task,
  its items' ids in slot order, the answer and the reviewer (list). For `rank` and `best_worst`: `items`, per variant
  how often it was named where (a ranking's places `1`, `2`, ...; a best-worst's `best` and `worst`). A ranking also
  answers `win_rate`: every two of its items are a duel the one placed higher won, `a` being the variant of the lower
  slot, with no draws; `n` is then the rankings, not the duels. For `scores` (a score per item): `scores`, per variant
  its n, mean, sd and median; `reference`, the study's hidden reference or null; `against`, every other variant's score
  less the reference's in the same answer (n, mean, sd), read in each group from that group's rows; and
  `reference_high`, how many answers gave the reference 90 or more. For `agreement`: `n` pairable answers, `units` (tasks,
  or a task's items for a score per item, answered twice or more) and the `coincidences`, every ordered pair of two
  answers' values in a unit weighted 1 / (answers in it - 1). For `cooccurrence`: `together`, every two labels of one
  response and how many picked both. A share's or a distribution's `n` is the responses
  that answered; a frequency's is every response in the group, so a label's share is out of all of them.
- **Dimensions.** A field is read from the item, in a pair or a set from slot a's item; a list field counts once for
  each element; no field, an empty list or null is the null group. `variant` breaks down single items only: a pair's and
  a set's variants are what they compare, so both refuse it. A set's pick is counted by the picked item's variant
  (`share`, `distribution` and the answers of `list` name the variant, never the slot). `import` is the label of the import that last wrote the item;
  `reviewer` the reviewer's address (every study is internal in Phase 1a). Groups come in the order of the first
  dimension's value, then the second's.
- **What core adds (`P2-03`).** A ranking's mean place per variant and a best-worst's score, each with a normal interval
  kept inside what it can be (1 to the number of places; -1 to +1), in `stats/items.ts`; the table rows both pages draw
  (`rankLines`, `endsLines`) are in `insights/summary.ts`. A score per item's means and gaps get normal intervals, the
  means kept inside 0 to 100 (`P2-04`, `scoreLines`).
- **What core adds.** A share and a frequency get a Wilson interval per key; a mean an interval by the normal
  approximation; a win rate counts a tie or "both bad" as half a point for each side, with a Wilson interval, plus the
  win matrix and Bradley-Terry strengths (Hunter's MM, summing to 1) with a 95% percentile bootstrap of 200 seeded
  resamples. `InsightRow` gains `intervals`, `ranking`, `matrix` and `entries` for these.

## The page

Phase 1a:

- one card per question, generated from the form;
- one breakdown control listing every dimension field;
- filters and breakdown live in the URL, so a view is a link;
- click any bar or cell to open the items behind it, with media and, for internal studies, who answered what;
- export as CSV and JSON.

As built (`P1A-11`, D-035), at `/c/[org]/studies/[id]`, the page a published study opens on, its definition one tab away
(D-047; the old `/results` address redirects here). Before the first answer the page says there are none yet:

- **A card per question.** The headline figure with its interval, n and the 95% level: for a pair's choice the variant
  preferred most (its win rate), for a choice the option chosen most, for a tags question the label chosen most (out of
  all responses), for a scale the mean, for a text the number of answers. Under it one split bar (a pair: the first
  variant's wins, the draws, the second's; a draw is a tie or "both bad", as the win rate counts them; a choice of up to
  three options: each option), or the Bradley-Terry ranking for more than two variants, or a bar per option, label or
  scale value, or the first three texts.
- **The view in the address.** `?by=field:topic` and `filters={"field:topic":["iade"]}` (JSON); anything malformed is
  left out. The breakdown lists the dataset's dimension fields, `variant` for single items, `import` and `reviewer`. A
  pair or a set never offers or keeps `variant`.
- **A set's pick.** The headline is the variant picked most, with its share and interval; under it a bar per compared
  variant in the order of the spec's `compare`, a variant nobody picked at 0 %. Each bar opens the answers that picked
  it.
- **A ranking.** The headline is the variant with the lowest mean place, and that place with its interval. Under it a
  table of every compared variant, the best first: mean place with its interval, how often it was put first, and its
  share of the duels it was in. A variant's name opens the rankings that put it first. In a breakdown a place further
  down is worse (red).
- **A best-worst.** The headline is the variant with the highest score, signed, from -1 to +1. Under it a table of
  every compared variant by score, with how often it was the best and the worst, under the names the form gives the two
  ends; each of those opens the answers behind it. An interval of no width (every answer the same) is not shown.
- **A score per item.** The headline is the best mean score of a variant that is not the hidden reference. Under it a
  table of every compared variant by mean, the hidden reference among them and marked: mean with its interval, median,
  and with a hidden reference each other variant's gap to it with its interval; under the table, how many answers gave
  the hidden reference 90 or more (MUSHRA's screening: a reviewer who often does not is not hearing the difference).
- **An answer about a set's items** (a pick, a ranking, a best-worst, a score per item) is written by variant wherever
  it is shown, never by slot or place: `m1 › m2 › m3`, `orig 100 · m1 70 · m2 40`.
- **The breakdown table.** Per group: n, the headline's number and its difference from the whole, in points (units for a
  mean), as a bar from a centre line: right when higher, left when lower, green when better, red when worse; more of an
  option the form marks `bad` is worse. "Filter" narrows the page to the group; "See the answers" opens them.
- **The answers.** Any bar, legend entry or row opens the answers behind it: each item's id, variant and first output
  through the media route, the answer and the reviewer. The database sends at most 200 per group; a bar's answers are
  those of them that gave its answer, and the dialog says when there are more.
- **Directional.** A headline or group with fewer than 30 responses carries "directional".
- **Exports.** Each card downloads what it shows, made in the browser from the rows on screen: CSV (one line per
  group, n, then each key's value and interval; a text question's answers one per line; a byte order mark first, so
  a spreadsheet reads Turkish letters) and JSON (the query and its rows). Their n adds up to the screen's.

Phase 2:

- the breakdowns that differ most rise to the top ("in style X the good rate is 20 points lower"), only with enough
  responses;
- reliability indicators: interval on every number, inter-rater agreement, "not enough data" labels, and for A/B an
  explicit "difference is not significant";
- cross-study view per variant; reviewer segment breakdown;
- a pinned view can be frozen into a report and shared by link.

As built (`P2-05`; the reviewer segment breakdown waits for reviewer profiles, Phase 1b):

- **Differences that stand out.** Above the cards, for every question whose card is a share, a label's frequency, a
  mean or a win rate: each group of each dimension the page is not narrowed by, set against the rest of the answers
  under the page's filters (core's `leads`; the rest is the whole less the group, count by count). Kept when both sides
  have 30 answers or more and the difference's 95% interval leaves out zero: Newcombe's hybrid score interval for two
  shares (a win rate as the variant's points, a draw half), Welch's for two means. At most three a question, the largest
  first; a click narrows the page to the group. The section says each time that these are places to look. A frozen page
  has no such section: it keeps one breakdown, not all of them.
- **Reviewer agreement.** Under the headline of a choice (nominal), a scale, a slider or a score per item (interval,
  item by item): Krippendorff's alpha, from the coincidence matrix the database counts (measure `agreement`) over the
  tasks answered by two reviewers or more, with how many such tasks. Its level (0.8 or more high, from 0.667 tentative,
  below that low) only from ten tasks; nothing at all for a study answered once a task. Frozen with the view, as counts.
- **Not enough data.** A number from fewer than five answers is not shown: the headline reads "–" and "not enough
  data" with its n, no bar or table is drawn under it, and a breakdown row shows its n and the words, no number and no
  difference. From five to twenty-nine a number is "directional", as before.
- **Not a significant difference.** A pair's leader whose win rate's interval still holds a half is labelled so, on
  the live and the frozen page.
- **Labels picked together.** Under a multi's labels, its five most frequent pairs with their share of all responses
  (measure `cooccurrence`, at most fifty pairs a group). Frozen with the view.
- **Variants across studies.** A dataset's "Variants" tab: a row per variant, a column per published study of the
  dataset (the latest eight), each read in its first question's card measure (a single item's study by variant, a
  pair's and a set's in the whole; core's `variantAsk` and `variantColumn`). The best of a column is set in ink.

## Frozen snapshot

As built (`P1A-13`, D-037): an editor freezes the view on a results page ("Rapor olarak kaydet") into a report of kind
`snapshot`, which is shared by link like an uploaded report (`security.md`, "Share links").

- **What is frozen.** The web server asks `console_insight` for every question under the view (the same measure, the
  breakdown, the filters, and the card's second count: a scale's spread, a ranking's duels) and keeps the counts the database gave, with the questions' words, the
  view and its dimensions' names, in core's `ResultsSnapshot`. Sealed like any report, bound to its organization and
  slug (a slug of the title and the moment, so two freezes never replace each other).
- **What is not.** Who answered: a view by reviewer cannot be frozen, and a list keeps only how many answered, not the
  texts or the items behind them. No media, no script.
- **How it is drawn.** The share server draws the page from the frozen counts with core's `insightRows` and summary
  functions (`insights/summary.ts`, the same as the console's cards) and the same seed, so the frozen page shows what
  the live page showed at that moment, intervals included, and later answers change nothing. Plain HTML and CSS under a
  policy that runs no script.

## Honesty rules

- Every number shows its `n`, and none is shown from fewer than five answers ("not enough data", `P2-05`).
- Results from a small panel are labelled "directional". A 30-100 person İzmir panel does not represent Türkiye and the
  page says so.
- Anonymous answers (Phase 2) are shown separately from verified reviewers.
- Automatically highlighted differences are leads to look at, not conclusions.

## Segments (P1B-11, D-046)

A panel study's results break down and filter by the answering people's bands: age range, gender, province, education,
occupation, and the kind of participant (a member of the company, a reviewer, someone without an account). The bands
are copied when an answer is written (`response_segments`), so a later change of profile leaves past results as they
were. Whenever a segment is a dimension or a filter, a group of fewer than five people is left out of every measure,
and the answer says how many groups were left out; a filter that narrows to fewer than five leaves nothing. A panel
study is never broken down by reviewer address, and its text answers name nobody. The results page offers the
segments in place of the reviewer for a panel study and says that small groups are not shown; the frozen page names
the bands in words. Core: `SEGMENT_KEYS`, `segmentOf`, `MIN_SEGMENT_PEOPLE`.
