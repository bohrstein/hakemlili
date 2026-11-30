---
name: hakemli
description: Load evaluation data into Hakemli and run human evaluation studies from the command line with an organization key. Use when the user wants to import a manifest of model outputs, set up, check or publish a Hakemli study, rename files for a blind study, or read a study's results as JSON.
---

# Hakemli from an agent

Hakemli runs human evaluation studies on a company's own data: model outputs sit in the company's bucket, a manifest
lists them, people answer tasks on the desk, and results come back with intervals. This skill drives the `hakemli`
command line. Every command prints JSON on stdout; a refusal prints `{ "error", "message" }` on stderr.

## Before anything

- The command needs two settings in the user's shell: `HAKEMLI_API` (the address they sign in at) and `HAKEMLI_KEY`
  (an organization key an owner or admin makes in Settings > API keys).
- Never ask the user to paste the key into the chat, never print it, and never write it to a file. If it is missing,
  ask the user to run, in their own terminal: `read -s HAKEMLI_KEY && export HAKEMLI_KEY`.
- Check the settings with `hakemli whoami`: it names the organization, the key's role (`editor` writes, `viewer` only
  reads), the calls left today, and the functions the key may call. Every command spends calls: most one or two, an
  import two per thousand lines, `results` one per measure of each question.
- From the Hakemli repository the command is `tools/cli/bin/hakemli.mjs`.

## Exit codes

| Code | Meaning | What to do |
|---|---|---|
| 0 | Done | Read stdout |
| 1 | Refused, or a check failed (a spec's problems, an import's refused lines) | Read the JSON: it says what and where. Fix and run again; do not retry unchanged |
| 2 | A mistake in the command or the settings | Fix the command; for a setting, tell the user which one |
| 3 | Hakemli could not be reached or answered something unreadable | Wait and try once more, then tell the user |

Refusal codes: `signed_out` (not a live key), `forbidden` (the role or organization does not reach it), `invalid`,
`not_found`, `in_use` (an import is running, or the study is past that step), `over_budget` (today's calls are spent).

## The usual flow

1. `hakemli connections`: the buckets the organization reads from. Datasets live on one of them.
2. `hakemli dataset create --connection <id> --name "<name>"` (or pick one from `hakemli datasets`).
3. If a blind study compares models whose file paths name the model (or put each model in its own folder), make
   neutral copies first, see "Blind studies" below.
4. `hakemli import <dataset-id> <manifest.jsonl> --label "<what this batch is>"`. The manifest is JSON Lines, one item
   per line (`docs/product/content-model.md`, "Manifest"):
   `{"id": "p-0412-a", "case": "p-0412", "variant": "model-a", "output": [{"type": "video", "path": "runs/p-0412.mp4"}], "fields": {"family": "ugc"}}`.
   Exit 1 with `problems` means some lines were refused by number and code; the others are in.
5. `hakemli dataset <dataset-id>`: the fields Hakemli inferred, the variants and item counts. Fields are hidden from
   reviewers until confirmed as shown: `hakemli fields confirm <dataset-id> fields.json` with
   `[{"key": "family", "type": "category", "visibility": "shown", "label": "Family"}]`. Never show a field that gives
   the variant away.
6. Write the study spec as JSON (`docs/product/studies.md`, "Spec"), for example a blind pairwise comparison:
   `{"name": "UGC comparison", "dataset": "<dataset-slug>", "slice": {}, "form": {"preset": "ab_tie"}, "pairing": {"compare": ["model-a", "model-b"]}, "responses_per_task": 3}`.
   Presets include `binary`, `classify`, `rating`, `rubric`, `comment`, `ab`, `ab_tie`, `ab_graded`, `ab_criteria`,
   `ref_rating`, `ref_closer`, `slider`, `best_of_n`, `ranking`, `best_worst`, `multi_ref`.
7. `hakemli study validate spec.json` until it says `ok: true`. Read its warnings and report them to the user:
   `blindPaths` (files whose path names a variant), `mixedSources` (compared variants in different buckets),
   `hiddenFields` shown by the form, cases left out in `report`.
8. `hakemli study save spec.json` gives a draft id; change it with `--id <study-id>`. The console has no JSON copy or
   paste (D-050): a spec reaches it only this way, and the user then opens the draft in the console to look at it.
   The console offers fewer presets than the list above (`binary`, `rating`, `ab`, `ab_tie`, `ref_closer`,
   `best_of_n`, `ranking`); a draft on another one still opens and works there.
9. **Ask the user before** `hakemli study publish <study-id>`: publishing freezes the items and the form and makes
   the tasks people will spend time on. It cannot be undone; `hakemli study status <id> paused|closed` only pauses or
   ends it.
10. `hakemli results <study-id> [--by field:<key>|variant|import]`: per question and measure, the numbers and their
    intervals (`low`, `high`), `n`, and reviewer agreement. A pair or a set cannot be broken down by `variant`; that
    measure says `{"error": "invalid"}` and the rest still come.

## Blind studies

A signed link shows a file's bucket and path. `hakemli blind` plans neutral copies inside the customer's own bucket;
it needs no key and sends nothing anywhere:

```
hakemli blind manifest.jsonl --to s3://<bucket>/<folder>/blind/ --base s3://<bucket>/<connection-prefix>/ --out <folder>
```

It writes three files and overwrites none: `manifest.blind.jsonl` (the outputs renamed), `copy-blind.sh` (the copy
commands, for the user to run with their own cloud credentials), and `blind-map.json` (which new name was which file
and variant). Then import `manifest.blind.jsonl`. The `--to` folder must lie under one of the organization's
connections. Pass `--map <old blind-map.json>` to get the same names again.

- `blind-map.json` is the key to the blind: keep it out of chats, tickets, repositories and shared folders, and do not
  read it aloud. Tell the user where it is.
- Do not run `copy-blind.sh` yourself unless the user asks; it uses their credentials.

## What this skill never does

- Ask for or handle the key's value, or any cloud credential.
- Break results down by reviewer, or read individual answers or reviewers' addresses: the command line gives what a
  frozen report may hold, by design.
- Publish, pause or close a study without the user saying so.
