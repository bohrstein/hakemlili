# The command line

`hakemli` (`tools/cli`, `P2-08`) does from a terminal, or from a coding agent, what the console does with data and
studies: datasets, imports, the study spec from check to publish, and results as JSON. It calls the web app's key API
(`/api/v1`) with an organization key (D-044, `architecture/security.md`, "Organization keys"), through the same typed
wrappers the console uses (`@hakemli/db`), so a refusal means the same thing in both. The agent skill that drives it is
`tools/cli/skill/hakemli/SKILL.md`.

The study spec as JSON is this tool's, and agents': the console no longer copies or pastes it, nor shows it on a
study's page (D-050). Read a study's spec with `study <id>`, write one with `study validate` and `study save`; a draft
saved here opens in the console's editor like any other.

## Running it

```bash
export HAKEMLI_API=https://<the address you sign in at>
read -s HAKEMLI_KEY && export HAKEMLI_KEY
tools/cli/bin/hakemli.mjs whoami
```

Inside the repository it also runs as `pnpm --silent --filter @hakemli/cli hakemli <command>`, but from `tools/cli`:
give files by absolute path then. The key is read from the
environment only: never from an argument, so it stays out of the shell's history and the process list. `HAKEMLI_API`
must be HTTPS, except `localhost`. On a laptop against the local stack: `HAKEMLI_API=http://localhost:3030` and a key
made in Settings > API keys of a local organization.

It is not published as a package yet: a customer gets it with the repository's source for now. Publishing it (an npm
package with a built file) waits for the first customer who asks.

## Commands

| Command | Does | Key's role |
|---|---|---|
| `whoami` | The key's organization, role, name, today's calls and limit, the functions it may call | any |
| `connections`, `datasets`, `studies` | The organization's lists | any |
| `dataset <id>` | A dataset with its fields, variants and imports | any |
| `dataset create --connection <id> --name <name>` | A new dataset on a connection | editor |
| `fields confirm <dataset> <fields.json>` | Confirm or correct fields: `[{ key, type, visibility, label }]` | editor |
| `import <dataset> <manifest.jsonl> [--label <label>]` | Runs an import of a file on this machine, step by step as the browser does (`source: upload`); a step that fails closes the import | editor |
| `study <id>` | One study with its form and spec | any |
| `study validate <spec.json>` | Core's check here (every problem at once), then the database's dry run | any |
| `study save <spec.json> [--id <study>]` | A new draft, or changes to one | editor |
| `study publish <id>`, `study status <id> published\|paused\|closed` | The lifecycle | editor |
| `results <study> [--by field:<key>\|variant\|import]` | Every question's measures with core's numbers and intervals, and agreement | any |
| `blind <manifest> --to <folder> [--base <folder>] [--map <map>] [--out <folder>]` | Plans neutral copies for a blind study (below). Needs no key | none |

Output is JSON on stdout. A refusal or a mistake is `{ "error": code, "message": sentence }` on stderr, never with the
key in it. Exit codes: 0 done; 1 refused, or a check failed (a spec's problems, an import's refused lines: the answer
on stdout says which); 2 a mistake in the command or the settings; 3 Hakemli unreachable or an answer this version
cannot read. A "too often" answer of the API (300 calls a minute per address) is waited out and retried up to four
times; a spent day (`over_budget`) is not.

What a key spends: most commands one or two calls (the organization comes from `whoami`), an import two per thousand
lines plus three, `results` one per measure of each question plus one. A step takes at most a thousand lines, so a
key's default 1,000 calls a day imports up to about half a million; make a key with a higher limit for more.

## Results and personal data

`results` gives what a frozen report may hold (`isShareableView`): no answer list (`list`) and no breakdown or filter by
reviewer. So no reviewer's address and no free-text answer reaches a terminal, a log or an agent's context. A measure
the database will not answer for the view (a pair broken down by variant) comes back as `{ "error": "invalid" }` and
the others still come.

## Blind copies

A signed link shows the file's bucket and path (`product/content-model.md`, "Blind integrity"). `hakemli blind`
renames, in a new manifest, every output file of an item that has a variant: the new name is the first 32 hex
characters of an HMAC-SHA256 of the file's full address under a random salt, in the `--to` folder, with the extension
kept. Inputs, texts and lines without a variant stay as written; so does a line it cannot rename (a relative path
without `--base`, a file in another cloud than `--to`) or one the importer would refuse, and each is reported by line.

It writes three new files into `--out` (the current folder by default) and overwrites none:

- `manifest.blind.jsonl`, to import;
- `copy-blind.sh`, `aws s3 cp` or `gcloud storage cp` commands that the customer runs with their own credentials. We
  never hold them and never copy customer files;
- `blind-map.json` (owner-readable only): the salt, and each new name with its old address and variant. It is the
  key to the blind and stays with the customer. `--map` with it gives the same names again, for a later batch.

The `--to` folder must lie under one of the organization's connections, so the import resolves the new addresses.

## Code

| File | Owns |
|---|---|
| `src/main.ts` | Settings, one command, printing, exit codes |
| `src/config.ts` | `HAKEMLI_API` and `HAKEMLI_KEY` |
| `src/http.ts` | The API as an `RpcClient`; refusals with the database's state; the retry on "too often" |
| `src/commands.ts` | The commands and their arguments |
| `src/results.ts` | A study's results as JSON |
| `src/blind.ts` | The neutral-copy plan |

`tools/cli` may import `@hakemli/db` and `@hakemli/core`; no UI and no cloud SDK (`engineering/conventions.md`).
