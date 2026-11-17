/**
 * Neutral names for a blind study (docs/product/content-model.md, "Blind integrity"). A signed link shows the bucket
 * and the path of a file; a path like `runs/model-a/p-0412.mp4`, or one folder per model, tells a reviewer which model
 * made it. `planBlind` reads a manifest and gives every output file of an item with a variant a name that says nothing:
 * the first 32 hex characters of an HMAC of its address, under a folder the customer picks, with its extension kept.
 *
 * Nothing is copied here and nothing reaches us: the plan is a manifest pointing at the new names, a shell script of
 * copy commands the customer runs with their own cloud tools and credentials, and a map from new names back to the old
 * ones and their variants, which stays with the customer (it is the key to the blind). The same salt gives the same
 * names, so a plan can be made again for new lines without moving what was copied.
 */
import { createHmac, randomBytes } from 'node:crypto';
import { parseManifestLine, parseStoragePath, type LineProblem } from '@hakemli/core';

export type BlindCopy = { from: string; to: string };
export type BlindMap = { salt: string; files: (BlindCopy & { variant: string })[] };
export type BlindProblem = { line: number; code: LineProblem['code'] | 'no_base' | 'other_cloud' };
export type BlindPlan = { manifest: string; copies: BlindCopy[]; script: string; map: BlindMap; items: number; problems: BlindProblem[] };

/** A folder address: `s3://bucket/folder/` or `gs://bucket/folder/`, the folder possibly empty. Null otherwise. */
export function parseFolder(address: string): { scheme: 's3' | 'gs'; bucket: string; folder: string } | null {
  const match = /^(s3|gs):\/\/([^/]+)\/?(.*)$/.exec(address);
  if (!match) return null;
  const [, scheme, bucket = '', rest = ''] = match;
  const folder = rest === '' || rest.endsWith('/') ? rest : `${rest}/`;
  // The folder must make valid keys: check it with a name inside it.
  if (!parseStoragePath(`${scheme}://${bucket}/${folder}x`)) return null;
  return { scheme: scheme as 's3' | 'gs', bucket, folder };
}

const EXTENSION = /\.([A-Za-z0-9]{1,10})$/;

/** The neutral name of one file: the same address and salt give the same name. */
export function neutralName(address: string, salt: string): string {
  const name = createHmac('sha256', salt).update(address).digest('hex').slice(0, 32);
  // Letters and digits only after the last dot: a dot in a folder name never reaches the end.
  const extension = EXTENSION.exec(address)?.[1]?.toLowerCase();
  return extension ? `${name}.${extension}` : name;
}

/** A salt for a new plan: 32 random bytes in hex. */
export const newSalt = () => randomBytes(32).toString('hex');

/** Single-quoted for a POSIX shell: nothing inside is expanded. */
export const shellQuote = (value: string) => `'${value.replaceAll("'", `'\\''`)}'`;

function copyCommand({ from, to }: BlindCopy): string {
  return from.startsWith('gs://') ? `gcloud storage cp ${shellQuote(from)} ${shellQuote(to)}` : `aws s3 cp ${shellQuote(from)} ${shellQuote(to)} --only-show-errors`;
}

/**
 * The plan for a manifest. `to` is the folder the neutral copies go to (it must lie under one of the organization's
 * connections for the import to find them); `base` is the folder relative paths are read under (the dataset's
 * connection), needed only when the manifest has any. Lines without a variant, inputs and texts are kept as they are; a
 * line the importer would refuse is kept too and reported, so the importer reports it again in its own words.
 */
export function planBlind(text: string, { to, base, salt }: { to: string; base?: string; salt: string }): BlindPlan | { error: 'bad_to' | 'bad_base' } {
  const target = parseFolder(to);
  if (!target) return { error: 'bad_to' };
  const from = base === undefined ? null : parseFolder(base);
  if (base !== undefined && !from) return { error: 'bad_base' };

  const lines = text.split('\n');
  if (lines.at(-1) === '') lines.pop();
  const out: string[] = [];
  const copies = new Map<string, BlindCopy & { variant: string }>();
  const problems: BlindProblem[] = [];
  let items = 0;

  lines.forEach((raw, index) => {
    const line = index + 1;
    // A trailing \r (a file written on Windows) is whitespace to JSON: the line is read as it is.
    if (raw.trim() === '') {
      out.push(raw);
      return;
    }
    const parsed = parseManifestLine(raw, line);
    if ('problem' in parsed) {
      problems.push({ line, code: parsed.problem.code });
      out.push(raw);
      return;
    }
    items += 1;
    const variant = parsed.item.variant;
    if (!variant) {
      out.push(raw);
      return;
    }
    // The line as written, with only the output paths changed.
    const written = JSON.parse(raw) as { output?: { path?: unknown }[] };
    // A line is renamed whole or not at all: its copies are kept only when every output got its name.
    const renamed: (BlindCopy & { variant: string })[] = [];
    let failed: BlindProblem['code'] | null = null;
    for (const part of written.output ?? []) {
      if (typeof part.path !== 'string') continue;
      const location = parseStoragePath(part.path);
      // The importer's own check refused a line with such a path above.
      if (!location) continue;
      let address: string;
      if (location.kind === 'relative') {
        if (!from) {
          failed = 'no_base';
          break;
        }
        address = `${from.scheme}://${from.bucket}/${from.folder}${location.key}`;
      } else {
        address = part.path;
      }
      if (!address.startsWith(`${target.scheme}://`)) {
        failed = 'other_cloud';
        break;
      }
      const neutral = `${target.scheme}://${target.bucket}/${target.folder}${neutralName(address, salt)}`;
      renamed.push({ from: address, to: neutral, variant });
      part.path = neutral;
    }
    if (failed) {
      problems.push({ line, code: failed });
      out.push(raw);
      return;
    }
    for (const copy of renamed) copies.set(copy.from, copy);
    out.push(JSON.stringify(written));
  });

  const list = [...copies.values()];
  const script = ['#!/bin/sh', '# Copies each file to its neutral name, in your own bucket, with your own credentials.', 'set -eu', ...list.map(copyCommand), ''].join('\n');
  return {
    manifest: out.length > 0 ? `${out.join('\n')}\n` : '',
    copies: list.map(({ from: source, to: neutral }) => ({ from: source, to: neutral })),
    script,
    map: { salt, files: list },
    items,
    problems,
  };
}
