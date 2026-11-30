# Datasets, slices and studies

Data is imported once. Any number of slices and studies are built on it. A study points at items; it never copies them.
That is why the same item can be judged with three different forms and the results read side by side.

```
dataset --(filter / sample)--> slice --(form + audience)--> study --> tasks --> responses --> answers
```

## Slice

A slice is a subset of one dataset, defined declaratively and then frozen.

```ts
type SliceDefinition = {
  where?: Record<string, Scalar | Scalar[]>;   // field equals, or is one of
  imports?: string[];                           // import labels ("parti")
  variants?: string[];
  sample?: { size: number; seed: string; perVariant?: boolean };   // seeded; perVariant draws equally from each variant
  ids?: string[];                               // explicit list; overrides the rest
};
```

- A slice has a live preview while it is a draft: how many items, the first ten, and how many listed ids do not exist.
- Freezing writes the item list (`slice_items`), each item with its place. After that the definition is history; the
  list is the truth. A frozen slice is never edited, only removed; items imported later never join it; an item in it
  cannot be deleted. An empty selection cannot be frozen.
- The same seed over the same items always yields the same sample.

What a definition selects (as built, `core/src/slices` and `private.slice_select`, D-029):

- **`where`:** every key must match, and within a key one of the values is enough. A list field matches when any of its
  elements does. `null` matches an item that lacks the field or has it null. Types are strict: `"5"` is not `5`.
- **`imports`:** the label of the import that last wrote the item. **`variants`:** the item's variant; an item with
  none never matches.
- **`ids`:** those items and nothing else; the other keys are ignored. Ids not in the dataset are counted in the
  preview, not refused.
- **Order:** without a sample, by id. With one, by `md5(seed + ":" + case)` (the item's own id when it has no case),
  then by id; the first `size` are taken. Items of one case stay together, so every variant draws the same cases.
  `perVariant` takes the first `size` of each variant, items with no variant counting as one more.
- Ids compare by their UTF-8 bytes (`COLLATE "C"` in SQL), whatever the database's collation. SQL and the TypeScript
  reference are tested to pick the same items in the same order, and to accept and refuse the same definitions.
- Limits (`SLICE_LIMITS`): 20 `where` keys of up to 100 values, strings up to 2,000 characters, 50 imports, 50
  variants, 10,000 ids of up to 200 characters, a sample of up to 100,000 with a seed of up to 100 characters.

In the console a slice is a tab of the dataset's page: field values and variants to pick as chips, with their counts,
a seeded sample (the seed defaults to today's date), a box for pasted ids, and the live count beside them.

## Study

### Spec

A study is one document. The console, and later the CLI, the API and coding agents, all produce this document and pass
the same validation.

```yaml
name: UGC comparison, November
dataset: ugc-videos
slice:
  where: { batch: b2 }
  sample: { size: 200, seed: nov-1 }
form:
  preset: ab_tie
  questions:
    - { key: better, label: "Which one is the better ad?" }
pairing:
  compare: [model-a, model-b]
audience: { kind: internal }
responses_per_task: 3
response_mode: independent
grouping: { size: 100, seed: nov-1, balance_by: [family] }
```

| Key | Meaning |
|---|---|
| `name` | 1 to 120 characters, no space at either end. The study's slug is folded from it when the draft is first saved |
| `language` | `tr` (default) or `en`: the labels a form takes from its preset when it does not write its own |
| `dataset`, `slice` | Which items. `dataset` is the dataset's slug. `slice` may be a definition (frozen at publish) or the name of a frozen slice |
| `form` | A preset key with overrides, or a full form definition |
| `pairing` | For `pair` and `set` layouts: which variants meet. A pair: `compare: [x, y]`, or `all_pairs: true`. A set: `compare` with as many variants as the form shows (3 to 8), each once; a set whose items are each scored (`multi_ref`) may add `hidden_reference`, one of the compared variants that is the reference itself |
| `audience` | `{ kind: internal }`, or `{ kind: panel, panel: <slug> }`, one of the organization's panels (built, `P1B-03`, D-046): a panel study is a queue of independent answers, with no `grouping` and no `shared` mode; or `{ kind: link }`, whoever holds one of the study's public links, with or without an account (built, `P1B-12`): also a queue, freezing its estimate, paying nothing |
| `responses_per_task` | How many different reviewers answer each task (independent mode) |
| `response_mode` | `independent` or `shared`, see below |
| `grouping` | Optional. Deal tasks into fixed groups a reviewer takes whole: `{ size, seed?, balance_by? }` |
| `seed` | Optional. The seed of the task order, and of the deal unless `grouping.seed` is given. None is the empty seed: still one fixed order |
| `budget_cap` | Phase 1b. Upper bound of spend for a paid audience |

`validate(spec)` spends nothing and returns: item count, task count, estimated minutes, price when paid, and warnings
(missing case partners, hidden-field leaks, unsupported formats, blind-path hits).

As built (`core/src/studies`, `0006_studies.sql`, D-030): `validateSpec` in core checks the spec and resolves its form
in the study's language, and says every problem at once by key (`form.questions.0.type`). The database's dry run
(`console_study_validate`) takes the spec and the resolved form and answers what needs the data: items, tasks, groups,
what was left out (items without a case, items of a variant that is not compared, cases missing a partner, ambiguous
cases, tasks without the pinned input), the hidden fields the form shows, the fields the dataset does not have, how
many items have a file path that names a variant, and the compared variants when their files lie in different
connections (`mixed_sources`, D-040: a link's address shows the bucket). A dataset or slice that is not there is a problem, not a refusal.
`studyMinutes` turns the task count into reviewer time. Unsupported formats are not flagged yet (`P1A-07` left them as a
follow-up: it needs a count over the slice's files in the database); prices for Phase 1b.

### In the console

As built (`P1A-07`, D-032; layered by D-050): a new study is three layers that open and close, one under the other,
"Ad ve veri" (name, dataset, slice), "Form" and "Kimler cevaplayacak" (team, panel or link). Only the first is open
when the page opens; each ends with "Devam", which closes it and opens the next, and a closed layer's header says how
many problems it holds. Last, before publishing, the desk preview and the summary (estimated time first and largest,
then items, tasks, audience, problems, warnings, publish and save; a panel study's reward is saved with it but not
shown yet). No standing hint under the preview.

- **One document.** The page edits the spec itself; what is saved is that document. The page no longer copies or pastes
  it (D-050): that is the command line's and agents' way in (`hakemli`, `docs/engineering/cli.md`), and a spec they
  save opens here as any draft. `specText` and `readSpecText` stay in core for them. A spec pasted into a new study
  makes the same study: tried by publishing a copy and comparing the two task lists in the database.
- **The form** is chosen from the offered presets (`OFFERED_PRESETS`, D-050; `docs/product/forms.md`). Its questions,
  options, criteria, the tags companion, the shown fields, the minimum view time and the form's language are folded
  under "Detaylar". The form is edited whole and written into the spec as the preset and what differs from it in the
  study's language (`formOverrides`), which proves that the overrides resolve to the same form and otherwise writes the
  full definition. A form nobody changed is `{ preset }`. Labels nobody wrote follow the study's language. No free
  comment is added from the editor any more; a form that has one keeps it. A scale offers five points only, seven for a
  form that already has it.
- **How answers are collected** (mode, answers per task, groups, seed) is not set on the page (D-050): a new study is
  one independent answer per task with no groups, and a spec that names them (the command line, a draft) keeps them;
  the summary still shows groups when there are some.
- **Suggestion from the data.** When a dataset is chosen and nobody has chosen a form, the editor asks how many cases the
  two variants with the most items share, and how many have every one of the three with the most items (dry runs of an
  A/B pairing and of a ranking set over the whole dataset), and takes `suggestForm` (D-050): three that share cases make
  a `ranking` of them; otherwise two that share cases make `ab_tie` comparing them (`ref_closer` when the items carry a
  `reference` input); otherwise `rating`. The line reads "Öneri: ..." and the suggested tile keeps a "suggested" note.
- **A set.** Choosing a set form compares the three variants with the most items (`suggestedSet`); the pairing lists
  them in order, each a choice among the variants not yet named, with "add a variant" (up to eight, or as many as the
  dataset has) and "remove" (down to three). Adding or removing one resizes the form with it, so the two never differ.
- **Starting point.** The first dataset with items, all of its items (a definition frozen at publish), the study's
  language as the interface's, one independent answer per task from the internal team, and today's date as the seed.
  The name follows the dataset and form until someone writes one.
- **Checks.** Core's `validateSpec` runs on every change and its problems are shown at their field and listed in the
  summary; a moment after the last change the dry run gives items, tasks, groups and minutes, and what it left out
  becomes warnings with the form's own. Saving and publishing are refused while a problem stands; publishing asks once,
  with the counts.
- **Duplicate** opens a new study with the source's spec and the name "(copy)": a published study's slice definition is
  read again from the current items, which is how a study is rerun on new data.

### Task generation

- **single:** one task per item of the slice.
- **pair:** for each case in the slice that has both variants of a compared pair, one task with slots `a` and `b`.
  Cases missing a partner are reported, not silently dropped.
- **set:** for each case in the slice that has every compared variant, one task with the variants in the slots of
  their places in `compare`. A case missing one of them is reported as missing a partner.
- **reference:** the item must have an input with the pinned role; otherwise the task is not generated and is reported.
- Task order is seeded. The same spec generates the same tasks.

As built (`planTasks`, and `private.study_plan` in SQL; a test publishes studies and compares them task by task):

- **pair, `compare: [x, y]`:** x's item in slot a, y's in slot b. **`all_pairs`:** every two variants of a case meet,
  the smaller variant (byte order) in slot a.
- **set, `compare: [v1 .. vN]`:** v1's item in slot a, v2's in slot b, and so on to slot h (D-043; one planner for all
  three layouts, `private.study_tasks`). The spec is refused when `compare` does not name as many variants as the
  form's `size`, names one twice, or is `all_pairs`.
- **A hidden reference (`P2-04`, MUSHRA):** `pairing: { compare: [original, m1, m2], hidden_reference: original }`. The
  dataset carries the reference as a variant of its own (the original recording, the source text) besides the input
  role the form pins; the hidden reference is one more item of the set, in the slot of its place, shown in a drawn order
  like the others and never named on the desk. The spec is refused when the hidden reference is not one of `compare`,
  or when the form's items are not each scored (`multi_slider`); a set of scores without one is a study too. The editor
  offers it as a choice among the compared variants, and drops it when its variant is removed.
- **Left out, and counted:** an item without a case; an item whose variant is not compared, or has none; a case with
  two items of a variant that would meet (ambiguous, checked first); a case left with fewer than two variants, in a set
  with fewer than all the compared ones (missing a partner). With a pinned reference, every item of a task must have an input of that role.
- **Order:** by `md5(seed:key)`, then the key, the key being the slot items' ids joined by a line break, all in byte
  order; `seq` counts from 1.

### Response mode

| Mode | Behaviour | Comes from |
|---|---|---|
| `independent` | Each reviewer answers each task once and never sees others' answers. `responses_per_task` reviewers per task | Review Desk groups |
| `shared` | One live decision per task. Any member can change it and it becomes theirs; history is kept. Others' decisions are visible | UGC picks |

As built (`0007_desk.sql`, D-031): a task reaches a reviewer as an assignment, with a side order the database chose at
random (`ab` or `ba`) and keeps. In shared mode a decision can be changed by whoever holds the task's group; every
decision and every withdrawal stays in `response_history`, and undo takes back only one's own decision, bringing back the
one before. The time on task is measured by the database. Pause stops new assignments, and close stops answers.

### Groups

Grouping deals tasks into fixed packs so a reviewer can take a pack and finish it.

- Deterministic: sort by a seeded hash, deal round-robin after ordering by the `balance_by` fields, then order inside
  the group by another seeded hash. This is the Review Desk algorithm generalized (`dealGroups`).
- As built (`planGroups`, and `private.study_deal` in SQL): every task is dealt, into `ceil(tasks / size)` groups that
  differ in size by one at most. The hash is md5's first 32 bits and ties go by byte order, so the database deals the
  same way. Balance values are those of the item in slot a: a text as it is, a number or true/false as its text,
  anything else (a list, nothing) as empty.
- A reviewer claims a free group (`for update skip locked`), or continues their unfinished one.
- A group is finished when every task in it has the reviewer's response.
- In `shared` mode a group has one owner at a time; in `independent` mode several reviewers can hold the same group.
- The board (`/d/[study]`, P1A-09) draws a group as a strip of cells, one per task: the answer to the form's first
  question by its tone (good, bad, in between, or plain decided), the reviewer's own in independent mode and the live
  decision in shared mode. A colleague appears by address and count, never by answer.
- As built (`desk_claim`, `desk_release`): taking a group issues all its tasks to the reviewer. Shared mode: one holder
  per group and one group per holder. Independent mode: at most `responses_per_task` holders, counted while the group is
  locked; giving a group back takes back only the tasks not yet answered. A study without groups is a queue: tasks are
  issued in order as the reviewer asks, each to at most `responses_per_task` people, and a task issued but unanswered
  for 30 minutes is free again.

### Lifecycle

```
draft --publish--> published --pause--> paused --resume--> published --close--> closed
```

| Transition | Effect |
|---|---|
| publish | Freezes the slice and the form version, generates tasks and groups, opens the audience |
| pause | No new assignments; submitted responses stay |
| close | No new responses; results are final; a paid study releases its remaining hold |

As built (`console_study_publish`, `console_study_set_status`): a paused study may be closed without resuming; asking
for the state a study is already in changes nothing. Publishing a spec whose slice is a definition freezes it as a slice
named after the study's slug. A study with no task cannot be published. From publishing on, the database refuses any
change to what decides the study's items and form (its slice, form, spec, pairing, grouping, seed and the rest), any
task or group added, and any task changed; a slice, form or item a study uses cannot be removed from under it.

A published study never changes its items or its form. To change either, duplicate the study: the copy is a draft with
the same spec. "Duplicate with a new import" is the one-step way to rerun on new data.

## Two different batches

The old tools used "batch" for two things. They have separate names here:

- **import** (Turkish UI: *parti*): which load the item arrived in. A property of data.
- **group** (Turkish UI: *grup*): the pack of tasks a reviewer takes. A property of a study.

## Results across studies

Studies on the same dataset join on item and on variant. A variant's win rate in an A/B study and its mean in a rating
study appear in one table (Phase 2 view; the data model supports it from Phase 1a).
