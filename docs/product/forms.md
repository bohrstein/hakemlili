# Form system

A form says what a reviewer does on one task. We found 21 named evaluation methods across evaluation tools and the ITU
subjective-quality standards and support 20 of them. They are not 20 implementations: every one is a **layout** combined
with one or more questions of nine **answer types**.

```
layout (single | pair | set, optional pinned reference)  x  questions (answer types)  ->  preset
```

The only method left out is the live chat arena, which needs real-time model calls.

## Answer types

| Type | The reviewer | Keyboard | Phase |
|---|---|---|---|
| `choice` | Picks one option | `1`-`9`; in a pair `←` `→` | 1a |
| `multi` | Toggles labels; may allow free tags | The label's letter toggles | 1a |
| `scale` | Gives 1-5 or 1-7 | Digit | 1a |
| `text` | Writes a comment, a correction or what they heard | `Enter` focuses, `Ctrl`+`Enter` submits | 1a |
| `slider` | Gives 0-100 | `←` `→` by 1, with `Shift` by 10; `Enter` goes on | 2 (built, `P2-01`) |
| `rank` | Orders a set's items, the best first | Press item numbers in order; the last one places itself | 2 (built, `P2-03`) |
| `best_worst` | Picks best and worst of a set | First number pressed is best, second is worst | 2 (built, `P2-03`) |
| `multi_slider` | Gives each item of a set its own 0-100 (`multi_ref`) | A digit goes to the item, `←` `→` score it, `Enter` the next item | 2 (built, `P2-04`) |
| `mark` | Points at the problem: words, region, time range | `I` and `O` on video; pointer on images | 3 |

## Layouts

| Layout | Shows | Notes |
|---|---|---|
| `single` | One item | |
| `pair` | Two items of the same case | Which one is on the left is random per reviewer and recorded |
| `set` | N items of the same case, 3 to 8; their order on screen is random per reviewer and recorded | Phase 2 (built, `P2-02`) |
| `reference` (option) | Pins one input role beside the items | Used by reference-based presets |

## Presets

| Key | Name | Layout | Questions | Seen in | Phase |
|---|---|---|---|---|---|
| `binary` | Binary decision | single | choice (2) | Review Desk; Langfuse | 1a |
| `classify` | Classification | single | choice | UGC picks; Rapidata Classify; Argilla | 1a |
| `tags` | Multi-label | single | multi | Review Desk focus points; Argilla | 1a |
| `rating` | Rating | single | scale | Argilla; Label Studio; ITU ACR (MOS) | 1a |
| `rubric` | Rubric | single | several scales | RichHF; LangSmith | 1a |
| `checklist` | Checklist | single | several binary choices | Criterion-agreement tests | 1a |
| `comment` | Free comment | single | text | Argilla; Rapidata Free Text | 1a |
| `real_or_generated` | Real or generated | single or pair | choice | Turing-style tests | 1a |
| `ab` | A/B | pair | choice (a, b) | Label Studio; ITU pair comparison | 1a |
| `ab_tie` | A/B with tie and both bad | pair | choice (a, b, tie, both_bad) | LMArena; Rapidata Compare | 1a |
| `ab_graded` | Graded A/B | pair | scale 1-7 (A much better ... B much better) | ITU CCR | 1a |
| `ab_criteria` | A/B per criterion | pair | one choice per criterion | LangSmith pairwise queue | 1a |
| `ref_rating` | Rating against a reference | single + reference | scale | ITU DCR | 1a |
| `ref_closer` | Which is closer to the reference | pair + reference | choice | ABX in audio testing | 1a |
| `slider` | Continuous score | single | slider | Langfuse numeric score | 2 (built) |
| `best_of_n` | Pick the best | set | choice | Multi-candidate comparisons | 2 (built) |
| `ranking` | Ranking | set | rank | Argilla; Label Studio; Rapidata Rank | 2 (built) |
| `best_worst` | Best-worst | set (4 by default) | best_worst | Best-Worst Scaling | 2 (built) |
| `multi_ref` | Multi-stimulus with hidden reference | set + reference | slider per item | MUSHRA, SAMVIQ | 2 (built) |
| `mark` | Marking | single | mark | Argilla Span; Rapidata Locate; RichHF | 3 |

A preset is a `FormDefinition` with defaults. The company edits question text, options and criteria; it cannot change
the layout or the answer type of the preset's own questions. After them it may add at most one tags question
(`multi`) and one comment question (`text`), optional unless it says otherwise: the old Review Desk form is `binary`
plus free tags plus an optional comment (decision D-025). Only the fourteen Phase 1a presets and Phase 2's built ones (`slider`, `best_of_n`, `ranking`, `best_worst`, `multi_ref`, D-042) exist in code
(`packages/core/src/forms/presets.ts`), each with default labels in Turkish and English.

What each preset fixes:

| Preset | Layout | Own questions | Fixed |
|---|---|---|---|
| `binary` | single | one choice | exactly two options |
| `classify` | single | one choice | two to nine options |
| `tags` | single | one multi | |
| `rating`, `ref_rating` | single | one scale | 1-5 or 1-7; `ref_rating` needs a reference role |
| `rubric` | single | one to eight scales | 1-5 or 1-7 |
| `checklist` | single | one to eight choices | exactly two options each |
| `comment` | single | one text | |
| `real_or_generated` | single or pair | one choice | `real`, `generated` (single) or `a`, `b` (pair) |
| `ab`, `ref_closer` | pair | one choice | `a`, `b`; `ref_closer` needs a reference role |
| `ab_tie` | pair | one choice | `a`, `b`, `tie`, `both_bad` |
| `ab_graded` | pair | one scale | 1-7 |
| `ab_criteria` | pair | one to eight choices | slot keys only, with `a` and `b` |
| `slider` | single | one slider | 0 to 100 |
| `best_of_n` | set of 3 to 8 (4 by default) | one choice | one option per item (`a` to the set's last slot), numbered by place; not edited |
| `ranking` | set of 3 to 8 (4 by default) | one rank | no options: the items are the options |
| `best_worst` | set of 3 to 8 (4 by default) | one best_worst | no options; the names of its two ends (`bestLabel`, `worstLabel`) are the company's. Of three items it is a whole ranking |
| `multi_ref` | set of 3 to 8 (4 by default) + reference | one multi_slider | 0 to 100 for every item; a reference role. The study may hide the reference itself among the items (`pairing.hidden_reference`, `studies.md`) |

A study writes a preset with overrides (`resolveForm`): its `questions` are matched to the preset's own questions by
position, so a key may be renamed; an entry replaces the fields it names and keeps the rest, and `options` replace the
options whole. In a preset with criteria the entries are the criteria. An entry of type `multi` or `text` that the
preset does not use is a companion.

## Form definition

The zod schema in `packages/core/src/forms/schema.ts` is the source of truth. This is the contract:

```ts
type FormDefinition = {
  version: 1;
  preset: string;                       // key from the table above
  layout: 'single' | 'pair' | 'set';
  reference?: { role: string };         // input role pinned beside the items
  show: {
    inputs: 'all' | 'none' | string[];  // input roles shown to the reviewer
    fields: string[];                   // field keys shown; must be `shown` in the dataset
  };
  questions: Question[];                // 1..8
  behaviour?: {
    minViewMs?: number;                 // answers stay locked until this much time has passed
    autoAdvance?: boolean;              // default true
    allowSkip?: boolean;                // default false
  };
};

type Question = { key: string; label: string; required?: boolean } & (
  | { type: 'choice'; options: Option[] }           // in a pair, option keys a | b | tie | both_bad are reserved
  | { type: 'multi'; options: Option[]; allowCustom?: boolean; min?: number; max?: number }
  | { type: 'scale'; min: 1; max: 5 | 7; minLabel?: string; maxLabel?: string }
  | { type: 'text'; maxLength?: number; multiline?: boolean }
);
type Option = { key: string; label: string; tone?: 'good' | 'bad' | 'neutral' };
```

Rules:

- A published form is immutable. A change creates a new version; studies point at a specific version.
- `key` values are stable identifiers (`[a-z][a-z0-9_]*`, at most 40 characters); labels are free text in the study's
  language (a question label at most 200 characters, an option label at most 80).
- A question is required unless it says `required: false`. A choice has two to nine options (digits answer it); a
  multi at most 17 (one free letter each) and at least one unless it allows free tags; a text at most 10,000 characters,
  2,000 by default. Free tags are tidied as the old Review Desk did: lower case, single spaces, at most 60 characters.
- In a pair, a choice either picks between the items (keys `a` and `b`, perhaps `tie` and `both_bad`) or is about
  something else and uses none of those keys. In a single layout the slot keys are not used.
- A set's form says how many items it shows (`size`, 3 to 8; no other layout has it). In a set a choice either picks one
  of the items (one option per slot, `a` to the set's last, and nothing else) or is about something else and uses no
  slot key. A set has no draw: `tie` and `both_bad` are refused (D-043).
- `rank` and `best_worst` are a set's only (anywhere else there are no items to put in order) and list no options. A
  ranking's answer is every slot of the set once, the best first (`["c", "a", "b"]`); a best-worst's is two slots, the
  best and then the worst (`["c", "b"]`). A best-worst names its two ends in the study's language (`bestLabel`,
  `worstLabel`, each at most 80 characters): the desk and the results call them that.
- `multi_slider` is a set's only too. Its answer is a whole number from 0 to 100 for every slot of the set
  (`{"a": 80, "b": 35, "c": 100}`); a slot left out is `too_few`. An empty object is no answer, in every question, as an
  empty list is.
- A wrong form is reported as problems, each a closed code and the dotted path of the field (`questions.1.options`).
- In a pair, answers are stored against canonical slots `a` and `b`, never against "left" and "right". The presented
  order is stored on the response, so side bias can be measured and the analysis is side-independent. A set does the
  same with its slots (`a` to `h`): the order on screen is the slot letters shuffled (`cab`), drawn per reviewer.

## Simplicity rules

These are requirements, not preferences. A change that breaks one is a bug.

1. **One task is one screen.** Media fits the viewport; the page does not scroll.
2. **One question, one key.** With a single required question, the answer key also submits and the next task opens.
3. **Focus moves by itself.** With several questions, each answer moves focus to the next; the last one submits.
4. **Keys are visible.** Every option shows its key; `?` lists all of them.
5. **The keymap is generated.** It is computed from the form by a pure, tested function. Nobody writes key handlers
   per form. A conflict makes the form invalid.
6. **Cost is shown while building.** The form editor shows keys per task and estimated seconds; more than five
   questions shows a warning.
7. **Same form on a phone.** Large targets; a pair is stacked or shown in turn; swiping left or right chooses. As
   built (`P2-06`): below a tablet's width a pair or a set is shown in turn, one item at the stage's full height with
   the next one showing at its edge, and a swipe moves between them; the answers are tapped. A swipe still answers a
   single item, and a pair whose two items stand side by side on a touch tablet.
8. **Side order is random in a pair** and recorded; so is the order of a set.

As built (`packages/forms/src/desk`, decision D-028): the rules live in a pure function, `deskStep`, and the desk only
renders its state. One question means one key because the last answer submits once nothing required is missing (and
`autoAdvance` is on; off, Enter or `Ctrl`+`Enter` submits). `Ctrl` (or `Cmd`) + `Enter` submits from anywhere, so a
verdict with optional tags and a note is two keys. In a tag field `Enter` adds the tag and `Enter` on an empty field
moves on. `U` takes back the last submitted answer and returns to that task with it. Answers stay locked for the
form's minimum view time on a task's first showing only. On a touch screen a swipe answers the focused choice: in a pair
toward the item on that side, alone right for the first option and left for the second. A pair shown the other way
round stores its answer against the item, never the side. A set is drawn as a grid of its items in the reviewer's
order, each under its number (three in a row; five and more in two rows): the digit, or a tap on the option, picks the
item at that place and the answer is stored against that item's slot; a swipe does not answer a set. A ranking and a
best-worst (`P2-03`) are answered the same way, one press after another: each press names the item at that place next,
the best first; what an item was named stands on the item itself and on its target ("1.", or the best's name), and the
line under the targets says what the next press will name. A number already used does nothing (a second press by
mistake must not undo the first); `0`, or "start over", takes all of it back. A ranking's last place is whoever is
left, so a ranking of N takes N - 1 presses; the last press goes on, and sends when it is the last question. A score
per item (`P2-04`) draws a slider per place under the item's number, the reference pinned beside the items; the item
being scored is marked on the stage and in the list, and every item carries its own score on its caption. Untouched, a
slider waits at its middle, dimmed, with no number. Preview mode writes nothing.

On a phone (`P2-06`, tried on every preset at 375 by 812): the answers keep to under half the screen and scroll within
it, following the focus, so the item stays in sight and the page never scrolls; a reference keeps to a quarter of the
stage above the items, the inputs to a short strip. On a touch screen (`pointer: coarse`) every target is at least 44
pixels high, the key caps are left out except a place's number (which names the item at that place), the keyboard's
help is hidden, and undo and send are buttons a thumb can reach. Nothing needs a key: a ranking, a best-worst and a score
per item are tapped and dragged, a text is typed on the screen's keyboard and sent with "Gönder". `/dev/forms` shows every preset
on the desk with sample tasks. Taken up again (`initial`, P1A-09), the desk shows the answers already given, lets the
reviewer take back only their own, and opens on the first task without an answer; `G` goes to the board (`onBoard`), and
the end of a queue offers what comes next (`doneActions`).

## Keyboard

| Context | Keys |
|---|---|
| Single item | `1`-`9` answer; `←` `→` previous, next (`Shift`+`→` the next one not answered) |
| A focused slider | `←` `→` move it by 1, with `Shift` by 10; the first press places it at 50; `Enter` goes on (and sends, on the last question). The tasks are then `J` and `K`'s |
| Pair | `←` A, `→` B, `↓` tie, `↑` both bad (also `1`-`4`) |
| Set | `1`-`8` the item at that place; `←` `→` previous, next task, as with a single item; `X` goes through the items |
| A ranking, a best-worst | `1`-`8` name the item at that place next (a ranking: the best first, down to the last but one; a best-worst: the best, then the worst); `0` starts over |
| A score per item | `1`-`8` go to the item at that place; `←` `→` move its score by 1, with `Shift` by 10, the first press placing it at 50; `Enter` goes to the next place, from the last one to the first item still without a score, and once all have one on (and sends, on the last question); `0` clears the scores |
| Everywhere | `Space` play, `R` restart, `M` mute, `Z` zoom, `U` undo, `?` help, `Esc` close; `J` `K` next, previous (`Shift`+`J` the next one not answered); `0` clears the focused answer; `I` the inputs, `G` the board of groups, `X` the other item of a pair; `,` `.` a frame back, forward; `[` `]` slower, faster |

The keys of the old desks that do not clash are kept (decision D-026); `U` and `D` no longer judge and `A` no longer
switches auto-advance, which is the form's setting.

Keymap generation (`packages/core/src/forms/keymap.ts`), in order:

1. Reserve the keys above. The nine reserved letters are `J K R M Z U I G X`.
2. `choice` and `scale` take digits in option order (a scale: its value). In a pair, a choice between the items also
   takes the arrows: `←` a, `→` b, `↓` tie, `↑` both bad. In a set the digits are places, not slots: the desk turns the
   place into the slot shown there (`itemOf`), so the keymap stays the same for every reviewer. A `rank` and a
   `best_worst` take one digit per place of the set, as many as its `size` (action `pick`). A `multi_slider` takes them
   too, to go to an item (action `item`), and the arrows while it is focused, as a slider does (P2-04).
3. With several questions, digits and arrows apply to the focused question. A focused `slider` takes `←` and `→` in
   every layout; it has no key that is its answer, so it never submits by itself (`P2-01`).
4. A `multi` label gets a letter from its own text (Turkish letters stand for their Latin ones, `ş` for `s`), else from
   its option key, never a reserved or taken one. A label with no such letter makes the form invalid
   (`key_conflict`), so a multi has at most 17 options. A form has at most one multi, so its letters need no focus.
5. `Enter` goes into a `text` question or a multi's free-tag field, or on to the next question. `Ctrl` (or `Cmd`) +
   `Enter` submits from anywhere. While typing only `Esc` and `Ctrl` (or `Cmd`) + `Enter` act.
6. Letters work in either case and on the Turkish layout; `ı` and `İ` are never keys.
7. The board of groups: a letter opens its group (`A` the first, up to the 26th), `↑` `↓` move, `Enter` opens.

## Estimating time

Each preset has a default seconds-per-task used for pricing before real data exists. After a study has 30 responses,
the estimate becomes the measured median. Baselines from the old Review Desk data are recorded by task `P0-11`.

The defaults (`PRESET_SECONDS` in `packages/core/src/forms/estimate.ts`) are assumptions until the baseline arrives:

| Preset | Seconds | Each further criterion |
|---|---|---|
| `binary`, `tags`, `rating` | 15 | |
| `classify` | 12 | |
| `rubric` | 15 | 8 |
| `checklist` | 10 | 4 |
| `comment` | 30 | |
| `real_or_generated` | 15 single, 25 pair | |
| `ab`, `ab_tie` | 30 (the worked example in `money.md`) | |
| `ab_graded` | 35 | |
| `ab_criteria` | 30 | 8 |
| `ref_rating` | 25 | |
| `slider` | 18 | |
| `best_of_n` | 35 for three items, 8 for each item more | |
| `ranking` | 45 for three items, 12 for each item more | |
| `best_worst` | 40 for three items, 8 for each item more | |
| `multi_ref` | 60 for three items, 15 for each item more | |
| `ref_closer` | 35 | |

A companion adds 3 s as optional tags, 8 s as required tags, 5 s as an optional comment and 20 s as a required one. A
task never takes less than its locked view time plus two seconds. The time a clip itself plays is added by the study,
not the form.

Keys per task are the presses of the fastest complete answer, typing not counted: one for each required choice or
scale, the minimum (at least one) for a required multi, two for a required text (into the field and out), and one more
to submit unless the last question is a required choice or scale. The editor warns about more than five questions and
about a form where nothing is required.
