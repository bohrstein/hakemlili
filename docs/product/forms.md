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
| `slider` | Gives 0-100 | `←` `→` by 1, with `Shift` by 10; `Enter` goes on; a number field and `−` `+` buttons (`P2-15`) | 2 (built, `P2-01`) |
| `rank` | Orders a set's items, the best first | Press item numbers in order; the last one places itself; `Enter` or "Tamam" confirms; a named item is dragged or moved with `←` `→` to reorder | 2 (built, `P2-03`, `P2-16`) |
| `best_worst` | Picks best and worst of a set | First number pressed is best, second is worst; `Enter` or "Tamam" confirms | 2 (built, `P2-03`, `P2-16`) |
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

**Offered in the console (D-050).** The study editor offers seven of them: `binary` (İyi / Kötü), `rating` (Puan ver,
five points), `ab`, `ab_tie`, `ref_closer` (named "Önce / Sonra" in the interface), `best_of_n` and `ranking`
(`OFFERED_PRESETS` in `presets.ts`). The others are hidden from the picker, not removed: core, the database, the desk,
results, the command line and every study that already names one keep working, and a draft whose form is one of them
still shows it. Removing them for good waits on the user's approval.

A preset is a `FormDefinition` with defaults. The company edits question text, options and criteria; it cannot change
the layout or the answer type of the preset's own questions. After them it may add at most one tags question
(`multi`) and one comment question (`text`), optional unless it says otherwise: the old Review Desk form is `binary`
plus free tags plus an optional comment (decision D-025). Only the fourteen Phase 1a presets and Phase 2's built ones (`slider`, `best_of_n`, `ranking`, `best_worst`, `multi_ref`, D-042) exist in code
(`packages/core/src/forms/presets.ts`), each with default labels in Turkish and English.

What each preset fixes:

| Preset | Layout | Own questions | Fixed |
|---|---|---|---|
| `binary` | single | one choice | exactly two options |
| `classify` | single | one choice | two to nine options (default: "Bu çıktı hangi sınıfa giriyor?" with Kullanılabilir, Düzeltilmeli, Kullanılamaz; keys `usable`, `fix`, `unusable`) |
| `tags` | single | one multi | |
| `rating`, `ref_rating` | single | one scale | 1-5 or 1-7; `ref_rating` needs a reference role |
| `rubric` | single | one to eight scales | 1-5 or 1-7 |
| `checklist` | single | one to eight choices | exactly two options each |
| `comment` | single | one text | |
| `real_or_generated` | single or pair | one choice | `real`, `generated` (single) or `a`, `b` (pair) |
| `ab`, `ref_closer` | pair | one choice | `a`, `b`; `ref_closer` needs a reference role |
| `ab_tie` | pair | one choice | `a`, `b`, `tie`, `both_bad` |
| `ab_graded` | pair | one scale | 1-7; stored about the items: in a pair shown the other way round the value is mirrored (`min + max - value`, D-049), so 1 always means the item the question calls A much better |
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
2. **One question, one key.** With a single required choice or scale, the answer key also submits and the next task opens. A ranking and a best-worst are the exception (D-049): their last press names the item and `Enter` (or "Tamam") sends.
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
left, so a ranking of N takes N - 1 presses. The last press does not send (D-049, `P2-16`): the focus stays, a "Tamam"
button with an `Enter` key cap appears, and `Enter` or "Tamam" sends when the ranking is the last question and everything
required is answered, else goes on to the next question as any `Enter` does; `Enter` (or `Ctrl+Enter`) on a required
ranking or best-worst not whole yet shows its `missing` alert (as a refused submit does) and keeps the focus there. The targets stay in a row that wraps. A ranking's named targets stand first in
the order given (the best on the left), each showing its place ("1.") and the number of the item at that screen place
(never a variant), the others after them, muted. A named target is dragged sideways to another place among the named ones
(pointer events with capture, so mouse and touch; `touch-action: pan-y`; a line in the marker colour shows where it
lands) or moved one place with `←` `→` while it has the focus; both send the event `move` and never send the answer, and
the marks on the stage follow the new order. A best-worst keeps its two named ends and is not reordered, but is
confirmed the same way. A score
per item (`P2-04`) draws a slider per place under the item's number, the reference pinned beside the items; the item
being scored is marked on the stage and in the list, and every item carries its own score on its caption. Untouched, a
slider waits at its middle, dimmed, with an empty number field. Each slider has a number field and `−` `+` buttons (`P2-15`): typing a value sets it, clamped to the ends. Preview mode writes nothing.

The inputs and the fields (`P2-09`) stand in one full-width strip above the stage, at every width: the inputs in a box
of about six lines (four on a phone) that scrolls inside, with a fade while there is more, so a long prompt is never cut
and the page never scrolls; an image input is a thumbnail, and a click on it, "Dosyayı aç" or `I` opens the full view;
the fields are small chips under it. While answers are locked each answer target shows the seconds left in place of its
key cap and a polite live region says once when they open; the flash on a key pressed during the lock stays. After a
submission the header says what was chosen (the option's label as shown, "A seçildi", never a variant) with undo, `U` or
a button on touch, for about two seconds or until the next answer. The playback-rate badge sits in the stage's corner,
and a button clicked with the pointer gives up focus so `Space` does not press it again.

A click on an item answers (`P2-10`, D-048): in a pair with one choice between the items and in a set with a choice of
one, each card is a target (with several such choices, `ab_criteria`, the cards choose nothing: see "Criteria rows"). A bar at its foot shows the key (`←` `→` in a pair, the digit in a set) and "Bunu seç", or the
seconds left while locked; hovering outlines the card. An image's whole card is the target on a wide desk; a video, an
audio and a text answer only through the bar, so their controls, seeking and text selection keep their clicks; on a
phone (items in turn) and on touch only the bar is a target, at least 44 px, a real button named by the item's place
("Bunu seç: A", never a variant). The click is the item's key: it is turned into the item shown at that place, holds to
the view lock (the flash), and with one required question sends and goes on; undo takes it back. In a ranking or a
best-worst it names that item next as its digit does, in a score per item it moves to that item. The question it
answers is the focused one when it is about the items, else the first that is. A click no longer zooms an image: the
magnifier does (below).

**Where A and B are chosen** (`P2-14`). For a choice whose options are the item places (a pair's A and B, a set's numbers)
the foot bar is the one place to choose: the bars are `role="radio"` with `aria-checked`, inside one `role="radiogroup"`
on the container of the cards, labelled by the question (the cards' figures are `role="none"`, so the radios stay owned by
the group). The chosen card is outlined in the marker and its bar says "Seçildi". The answer panel no longer repeats those
options: it keeps the question's label and, for a pair, `tie` and `both_bad` as smaller secondary buttons (`aria-pressed`,
centred, keys `↓` `↑`); a set's panel has the label only. `←` `→` and the digits are unchanged.

**Criteria rows** (2026-11-26). When a pair form has more than one question that chooses between the items
(`ab_criteria`: `visual`, `prompt`, `natural`, each with `a`, `b`, `tie`), every such question is answered in its own row
in the answer panel: A on the left, "Eşit" in the middle, B on the right (both bad, if the question has it, after them),
in the choice look of `P2-14` with the keys as the keymap gives them (`←` `↓` `→`, or the digits). The cards then choose
nothing: no foot bars, no click target (the cards keep their "A" and "B" captions), so no question is answered on the
cards while the others sit in the panel. The rule is `cardsChoose` and `criteriaRows` in `state.ts`: with exactly one
such question (`ab`, `ab_tie`, `ref_closer`, `real_or_generated` in a pair, a set's best) the foot bars are the radios as
above. A row's A is the left place: in a flipped pair it is stored against item `b`, as every answer is.

**One look for the answers** (`P2-14`). A choice's buttons take their content's width (9 to 14 rem), are 48 px high, sit
centred in a wrapping row, the label left and a muted key cap at the right end (the countdown replaces it while locked);
`good` and `bad` options carry a small triangle (up, down) as well as their colour. A scale is one joined bar (shared
borders, rounded ends, at most 28 rem, centred) with its end words under the ends. The graded pair (a scale in a `pair`
layout) is seven rounded squares from 40 px at the ends to 24 px in the middle, "A" at the left and "B" at the right,
"Eşit" under the middle one, key digits under the squares (not on touch), each target 44 px. With more than two questions
(rubric, checklist, `ab_criteria`) they flow in a centred wrap of two columns from a wide desk, so an odd last question
sits centred; one column when narrow.

**The lock bar** (`P2-13`). While answers are locked (`minViewMs`) a thin bar at the top of the answer panel fills from empty to
full at an even pace over exactly that time: a CSS animation (`lock-fill`, in `theme.css`) restarted for each task, not
driven by the React clock. A task seen before has no lock and no bar. With reduced motion the animation is dropped and
the bar stays full while the lock lasts; the seconds on the answer targets carry the countdown.

**Magnifier** (`P2-11`). When an image is on the stage (an item or the pinned reference) a small "Büyüteç" toggle sits
in the stage's corner (a real button with `aria-pressed`, given up after a pointer click); `Z` does the same. With it
on, hovering any image shows a lens that follows the pointer (panel at the pointer's side, flipped near the window's
edges, never taking pointer events) and a thin rectangle marks the sampled region on the hovered image and, at the same
relative spot, on every other image on the stage so the same place can be compared. The lens corner names its source by
place (A, B, the set's number, the reference's word), never a variant; it samples the same image source again (no fetch,
no proxy) and takes the picture's letterboxing into account. The wheel over an image changes the zoom (1.5 to 8 times),
`Shift`+wheel the lens size (160 to 480 px); elsewhere the wheel scrolls as always, and a hint under the lens says so.
A click on an image still chooses it. The magnifier is on by default, until a reviewer switches it off (`P2-13`), except
while the before/after wipe is showing, where it is off by default; that is a setting of its own (`magnifierWipe`,
remembered apart, toggled by the button and `Z` while the wipe shows). Only images are magnified: a video has no in-place zoom any more. On touch
(`pointer: coarse`) the magnifier and its toggle are off, and an expand button in each image card's corner opens it full
screen (the inputs viewer's dialog, `Esc` closes) where the browser's pinch zoom works; it is never a vote. The
magnifier's state, zoom and lens size are remembered in this browser (`localStorage`, key `hakemli.desk.display`,
guarded, defaults when missing or damaged; nothing goes to the server, D-048).

**Before/after** (`P2-12`). When a task has an image reference and the items are images (an edit: `ref_rating`,
`ref_closer`), an "Önce/Sonra" toggle (`aria-pressed`, on by default, remembered with the other display settings as
`beforeAfter`; absent when not applicable) turns each item's card into a wipe: the reference on the left of a vertical
divider, the item on the right, both fitted the same way (`object-contain` in one box, so they letterbox alike), with
small "Önce" and "Sonra" captions at the top corners. The divider starts at 50 % and the dividers of all cards move
together (reset on a new task). Only the handle drags (pointer capture; on touch `touch-action: pan-y` keeps vertical
page gestures); it is a focusable `role="slider"` named "Önce ve sonra karşılaştırması" with `aria-valuenow` 0 to 100,
and while it has the focus `←` `→` move it by 2, with `Shift` by 10, `Home` `End` go to the ends, and they answer
nothing and move no task. Moving it never answers, never restarts the view lock, and a click or drag on it never
chooses the item (a click elsewhere on the image still does). While the wipe is on, the reference has no card of its own:
its thumbnail joins the inputs strip. The magnifier works over the wipe and samples the picture under the pointer (the
reference left of the divider, the item right of it). On touch each wipe card keeps its expand button.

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
| A focused slider | `←` `→` move it by 1, with `Shift` by 10; the first press places it at 50; `Enter` goes on (and sends, on the last question). The tasks are then `J` and `K`'s. Its number field (`P2-15`) is a typing context: digits are typed, `Enter` goes on, `Esc` leaves the field; the `−` `+` buttons move it by 1, with `Shift` by 10 |
| A focused before/after handle | `←` `→` move the divider by 2, with `Shift` by 10; they answer nothing and move no task; every other key works as ever |
| Pair | `←` A, `→` B, `↓` tie, `↑` both bad (also `1`-`4`) |
| Set | `1`-`8` the item at that place; `←` `→` previous, next task, as with a single item; `X` goes through the items |
| A ranking, a best-worst | `1`-`8` name the item at that place next (a ranking: the best first, down to the last but one; a best-worst: the best, then the worst); `0` starts over; `Enter` confirms once whole (sends, or goes on to the next question). A named ranking target that has the focus (Tab) moves with `←` `→`; they answer nothing and move no task |
| A score per item | `1`-`8` go to the item at that place; `←` `→` move its score by 1, with `Shift` by 10, the first press placing it at 50; `Enter` goes to the next place, from the last one to the first item still without a score, and once all have one on (and sends, on the last question); `0` clears the scores |
| Everywhere | `Space` play, `R` restart, `M` mute, `Z` magnifier on, off, `U` undo, `?` help, `Esc` close; `J` `K` next, previous (`Shift`+`J` the next one not answered); `0` clears the focused answer; `I` the inputs, `G` the board of groups, `X` the other item of a pair; `,` `.` a frame back, forward; `[` `]` slower, faster |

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
   every layout; it has no key that is its answer, so it never submits by itself (`P2-01`). A focused before/after
   handle (`context.handle`, set by the desk when the focus is on `[data-wipe-handle]`) takes them as well, for itself:
   `keyToAction` returns nothing for `←` `→` then, and every other key works (`P2-12`). So does a ranking's focused named
   target (`[data-rank-target]`, the same flag, `P2-16`): the target moves itself with them.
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
scale, the minimum (at least one) for a required multi, two for a required text (into the field and out), the items to
name plus the confirming `Enter` for a required ranking (N - 1 + 1) or best-worst (2 + 1; D-049), and one more to submit
unless the last question is a required choice, scale, ranking or best-worst (whose `Enter` sends). The editor warns about more than five questions and
about a form where nothing is required.
