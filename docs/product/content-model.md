# Content model

Everything judged is an **item**. An item has output parts (what is judged), input parts (what produced it) and fields
(free information used for filtering and insights). Text, image, audio and video can each be an output or an input, alone
or combined.

## The item

| Piece | Rule |
|---|---|
| `id` | Customer's stable identifier, unique inside the dataset. Re-importing the same `id` updates the item |
| `case` | Optional. Items sharing a `case` were made from the same input by different variants. Pairing uses it |
| `variant` | Optional label for the model or setting. Data, never code. Hidden from reviewers in blind studies |
| `output` | 0..n parts. Zero is allowed: a refused or failed attempt is an item whose output is a text part with the failure message |
| `inputs` | 0..n parts, ordered, each with a `role` |
| `fields` | Flat JSON object of scalars or lists of scalars |

A part is either a file in the bucket (`path`) or inline text (`text`), never both.

## Manifest

A manifest is JSON Lines: one item per line. It sits in the customer's bucket or is produced by a converter. This is the
only import format in Phase 0; prefix scanning builds the same structure from a naming convention.

```json
{
  "id": "p-0412-a",
  "case": "p-0412",
  "variant": "model-a",
  "output": [{ "type": "video", "path": "runs/a/p-0412.mp4" }],
  "inputs": [
    { "role": "prompt", "type": "text", "text": "A woman explains the product in a kitchen..." },
    { "role": "first_frame", "type": "image", "path": "refs/p-0412.jpg" }
  ],
  "fields": { "family": "ugc", "duration_s": 8, "language": "tr", "difficulty": "L3" }
}
```

Schema (the zod schema in `packages/core/src/manifest/schema.ts` is the source of truth; the database checks the same
rules again, in `0004_datasets.sql`):

```ts
type ManifestItem = {
  id: string;                 // 1..200 chars
  case?: string;
  variant?: string;
  output?: ManifestPart[];    // default []
  inputs?: (ManifestPart & { role: string })[];   // default []
  fields?: Record<string, Scalar | Scalar[]>;     // default {}
};
type ManifestPart =
  | { type: 'image' | 'audio' | 'video'; path: string; mime?: string }
  | { type: 'text'; text: string; format?: 'plain' | 'markdown' | 'code' }
  | { type: 'text'; path: string; format?: 'plain' | 'markdown' | 'code' };
type Scalar = string | number | boolean | null;
```

Rules the importer enforces:

- `path` is relative to the dataset connection's prefix: no `..` or `.` segment, no empty segment, no leading `/`, no
  scheme, no backslash, no control character, no `?` or `#`, no percent-encoded dot or slash, at most 1,024 characters
  with the prefix. Spaces and non-ASCII letters are allowed (`isValidStorageKey` in `core`).
- `path` may instead be a full address, `s3://<bucket>/<key>` or `gs://<bucket>/<key>` (a Google Cloud Storage
  connection's, D-041), whose key follows the same rules. The console writes each connection's folder in this form. It must lie under the folder of one of the
  organization's connections of that cloud and bucket; the deepest such folder is the file's connection (D-040). So one
  dataset may hold files from several buckets and clouds. An address no connection covers is refused on its line
  (`no_source`): add a connection for that bucket and folder, then import again (`parseStoragePath` in `core`,
  `private.part_source` in the database).
- Inline `text` is at most 20,000 characters; longer text must be a file.
- A line that fails validation is rejected with its line number; the import continues and reports the count.
- Unknown top-level keys are an error, so typos do not silently become nothing.
- A line is at most 512 KB and a manifest at most 256 MB. The same `id` twice in one import is reported on the later
  line (`duplicate_id`).
- A rejected line is reported by its number and a closed code (`json`, `unknown_key`, `bad_path`, `no_source`, ...), never by a
  library's message, so the console says it in the reader's language. The first 1,000 problems are kept.

### How a manifest gets in

Either way the import runs in steps of at most a thousand lines, each written whole by the database, and can be
stopped between steps (decision D-024).

- **From the bucket.** The console names the manifest's path under the connection's folder; our server reads it with
  our credentials, one step per request. Nothing is copied.
- **From the person's computer.** The browser reads the file a slice at a time and runs the steps itself; the file
  never reaches our server or our storage. The tab must stay open until the import ends; a closed tab leaves an import
  that the next one closes after 15 minutes.

## Fields

- **The schema is inferred**, not written. When the import that first brings a key finishes, the key gets a type
  (`text`, `number`, `boolean`, `category`, `list`, `date`) from all its values in that import: all lists → `list`, all
  booleans → `boolean`, all numbers → `number`, all ISO dates (`YYYY-MM-DD`, with or without a time) → `date`, strings
  with at most 50 distinct values of at most 60 characters → `category`, anything else → `text`. The company confirms
  or corrects it once. Later imports must match or the mismatch is reported (`type_mismatch`); the item is still
  imported with its value.
- **Visibility.** Each field is `hidden` (default) or `shown` to reviewers. `variant` is always hidden in blind studies.
- **Dimensions.** A field with at most 50 distinct values is offered as a breakdown in insights. Numeric fields are
  binned (duration: 0-5 s, 5-10 s).
- **Fields can be added later** without re-importing items, for example automatic metric scores keyed by item `id`.

## Blind integrity

A signed link shows the bucket name and the file path. If the path contains the variant label, a blind study is broken.

- The importer checks every path against the dataset's variant labels (three characters or more) and warns: the
  count is kept with the import and shown in its history.
- The fix stays on the customer's side: they copy files to neutral names in their own bucket and point the manifest
  there. `hakemli blind` plans it (`../engineering/cli.md`, "Blind copies"): a renamed manifest, the copy commands
  they run with their own credentials, and the map back, which they keep. We do not copy customer files into our
  storage.
- The bucket shows as well. When the variants a study compares come from different connections, the study check warns
  (`mixed_sources`): a reviewer could tell the sides apart from a link's address (D-040). The fix is the same: put the
  compared files side by side in one bucket and folder.
- The importer also reminds that a visible model watermark or logo breaks a blind study. Recording the answer arrives
  with blind studies (Phase 1a).

## Rendering by modality

| Modality | Single | Pair |
|---|---|---|
| Text | Plain, markdown or code | Two columns, synchronized scroll, diff highlight |
| Image | Fit to screen, magnifier | Side by side, the magnifier marks the same spot on both |
| Audio | Player with waveform | Played in turn; one key switches between A and B |
| Video | Player, loop | Side by side, synchronized playback; stacked or sequential on a phone |

- Supported formats are what browsers play: mp4 (H.264), webm, mp3, wav, m4a, jpg, png, webp, gif, plain text, markdown.
  We do not convert. An unsupported format will be a warning of the study's validation (`validate(spec)`, `P1A-07`).
- As built (`packages/forms/src/media`, decision D-027): a video loops with the browser's own controls; an image fits
  its box and a magnifier (`Z` or the stage's toggle; a lens following the pointer, the wheel for zoom, `Shift`+wheel for size; a click on an item chooses it, D-048; `P2-11`) shows it enlarged; a sound shows its
  waveform, drawn from the decoded file, and a click seeks; markdown is rendered without raw HTML and without images.
  In a pair, videos play in step (the second follows the first within 0.12 s) with the sound of one side, which `X`
  switches; the magnifier marks the same spot on both images; texts scroll together by share of their length and highlight, in neutral grey,
  the words only one side has (plain and code; markdown is shown rendered, without a highlight); sounds are heard in
  turn and `X` hands over at the same moment. A pinned reference sits beside the items, the inputs the form shows sit
  in a column by role and open whole with `I`. The page never scrolls at 1280x800; a long text scrolls inside its box.
- The customer's bucket must allow our origins by CORS, serve a correct `Content-Type`, and support range requests.
  Text, waveforms and diffs need the browser to read the bytes. See `../architecture/bucket-access.md`.
- The desk prefetches the next task's media while the reviewer works on the current one.

## Mapping from the existing Review Desk data

The old `videos` row becomes an item: `id` stays, `job_id` becomes `case`, the video file is the output, the prompt and
each element of `inputs` become input parts, and the descriptive columns (`family`, `mode`, `style`, `duration_s`, ...)
become fields. The variant gets a neutral label. Full mapping: `../engineering/porting.md`.
